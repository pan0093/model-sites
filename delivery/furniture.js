'use strict';
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text=v=>esc(Array.isArray(v)?v.join('、')||'—':v??'—');
const job=r=>r.id.startsWith('job-'),pageSize=40;
let report,tab='needs',page=0,focus,selection=new Set(),list,actions=[],enabled=false,busy=false;
try{document.documentElement.dataset.theme=JSON.parse(localStorage.getItem('partopia:resource-delivery:ui')||'{}').theme||'cool'}catch{}
function msg(s='',bad=false){$('#feedback').textContent=s;$('#feedback').classList.toggle('bad',bad)}
async function api(op,data){
  const resp=await window.viewerRequest('furniture'+(op?'/'+op:''),data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
  const v=await resp.json();if(!resp.ok||v.error)throw Error(v.error||'任务失败');return v;
}
function pill(r){
  const cls=({'无风险':'ok','有风险':'bad','待核':'warn'})[r.status]||'';
  return `<span class="pill ${cls}">${text(r.status)}</span>`;
}
function table(cols,rows){return `<table><thead><tr>${cols.map(x=>'<th>'+esc(x)+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</tbody></table>`}
function show(title,body,footer=''){
  $('#title').textContent=title;$('#content').innerHTML=body;$('#actions').innerHTML=footer;
  if(!$('#modal').open)$('#modal').showModal();
}
function render(){
  if(!report)return;
  const needs=report.rows.filter(r=>!job(r)),jobs=report.rows.filter(job),count=k=>needs.filter(r=>r.status===k).length;
  $('#version').textContent='已提交 CL '+report.cl;
  $('#metrics').innerHTML=[
    [needs.length,'条家具需求','候选 '+count('候选')+' · 跳过 '+count('跳过')],
    [count('有风险'),'条有风险','待核 '+count('待核')+' · 无风险 '+count('无风险')],
    [jobs.filter(r=>r.status==='无风险').length+' / '+jobs.length,'组可买齐','仅家具店 '+report.totals[0]+' · 加日补 '+report.totals[1]],
    [report.boxes.map(x=>x.cap).join(' / '),'件','种植箱累计上限 · 初始 / 家园 3 / 5 / 8 级']
  ].map(([n,label,h])=>`<div><b>${esc(n)}</b>${esc(label)}<small>${esc(h)}</small></div>`).join('');
  $('#kind').innerHTML='<option value="">全部系统</option>'+[...new Set(needs.map(r=>r.kind))].map(k=>`<option>${esc(k)}</option>`).join('');
  $('#hint').textContent='轮次按已满足 / 需求量显示 · 不限购按新版规则核查 · '+(enabled?'本人提交后自动同步':'飞书尚未启用自动同步');
  filter();
}
function filter(reset=true){
  if(!report)return;
  if(reset)page=0;
  const val=$('#status').value,kw=$('#query').value.toLowerCase().trim(),k=$('#kind').value;
  const rows=report.rows.filter(r=>job(r)===(tab==='jobs')&&(!k||r.kind===k)&&(!val||(val==='规划差异'?r.mismatch:r.status===val))&&
    (!kw||JSON.stringify(r).toLowerCase().includes(kw)));
  const pages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.max(0,Math.min(page,pages-1));
  const visible=rows.slice(page*pageSize,(page+1)*pageSize);
  if(!visible.some(r=>r.id===focus))focus=visible[0]?.id;
  $('#count').textContent=rows.length+' 条';$('#page').textContent=(page+1)+' / '+pages;
  $('#prev').disabled=page===0;$('#next').disabled=page===pages-1;
  $('#kind').hidden=tab==='jobs';
  function qty(r,g){
    const turn=r.rounds.find(x=>x.group===g);
    return turn?`<span class="${turn.met<turn.total?'bad':''}">${turn.met} / ${turn.total}</span>`:'—';
  }
  $('#needs tbody').innerHTML=visible.map(r=>`<tr data-id="${esc(r.id)}" class="${r.id===focus?'focus':''}" tabindex="0">
    <td>${r.status==='有风险'?`<input type="checkbox" aria-label="选择${esc(r.name)}" ${selection.has(r.id)?'checked':''}>`:''}</td>
    <td><strong>${text(r.name)}</strong><span class="sub">${text(r.kind)} ${job(r)?esc(r.id.slice(4)):r.mismatch?'· 规划差异':''}</span></td>
    <td>${pill(r)}</td><td>${qty(r,1001)}</td><td>${qty(r,1002)}</td>
    <td title="${text(r.routes)}">${text(r.routes)}</td><td title="${esc(r.reason)}">${esc(r.reason)}</td></tr>`).join('')||
    '<tr><td colspan="7">没有符合条件的记录</td></tr>';
  $('#generate').textContent='生成清单（'+selection.size+'）';$('#generate').disabled=!selection.size;
  detail(visible.find(r=>r.id===focus));
}
function detail(r){
  const panel=$('#detail');panel.scrollTop=0;
  if(!r){panel.textContent='选中需求查看货位和轮次';return}
  const field=(k,v)=>`<p><span>${esc(k)}</span>${text(v)}</p>`;
  const sources=r.sources||[];
  panel.innerHTML=`<h2>${esc(r.name)} ${pill(r)}</h2><small>${esc(r.id)}</small><p>${esc(r.reason)}</p>
    ${field('条件',Object.entries(r.req).map(([k,n])=>k+' × '+n))}
    ${job(r)?'':field('用途',r.use)+field('选品',r.choices)+field('指定途径',r.required)+field('数值规划',r.planned)+field('表内现状',r.current)+field('原说明',r.note)+field('关联组合',r.linked)}
    ${field('实查渠道',r.routes)}${field('奖励另计',r.rewards)}
    ${sources.length?'<details><summary>商品与货位 · '+sources.length+'</summary>'+table(['货位','商品 ID','补货'],sources.map(s=>[esc(s.slot),text(s.products),s.daily?'每日':'常驻']))+'</details>':''}
    ${r.rounds.map(t=>`<h3>${esc(t.label)}轮 · 满足 ${t.met} / ${t.total}</h3>
    ${Object.keys(t.gap).length?'<p class="bad">'+text(Object.entries(t.gap).map(([k,v])=>k+' 缺 '+v))+'</p>':''}
    ${table(['条件 / 渠道','货位','上限','依据'],t.proof.map(([k,x,route,n,ok,s])=>[esc(route)+'<small class="sub">'+esc(k)+'</small>',esc(x),ok?esc(n):'—',esc(s)]))}`).join('')}`;
}
function invalidate(){list=null;$('#preview').hidden=true;$('#reopen').hidden=true}
function preview(v,intent){
  if(!report)return;
  list={...v,intent};
  const diff=v.updates.flatMap(u=>Object.entries(u.after).map(([k,x])=>[esc(u.sheet+' '+u.id)+'<small class="sub">'+esc(u.name)+'</small>',esc(k),text(u.before[k]),text(x)]));
  $('#preview').hidden=false;
  $('#preview').innerHTML=`<header><strong>调整清单 · ${v.updates.length} 项 · 关联 ${v.impacted.length} 条</strong><button class="btn" id="hide">收起</button>
    <button class="btn btn-primary" id="apply" ${v.pending.length||!diff.length?'disabled':''}>确认配表并导表</button></header>
    ${v.pending.map(p=>'<p class="bad">'+esc(p)+'</p>').join('')}
    ${table(['位置','字段','当前','调整后'],diff)}
    ${table(['受影响需求','调整前','调整后','依据'],v.impacted.map(r=>[esc(r.name),esc(r.before),esc(r.after),esc(r.reason)]))}`;
  $('#hide').onclick=()=>{$('#preview').hidden=true;$('#reopen').hidden=false};$('#reopen').hidden=true;
  $('#apply').onclick=()=>{
    show('确认本次供给调整',`<p>weekly · CBT1，共 ${v.updates.length} 项。复核通过后写入配置并执行 IG 导表，生成待审 CL。请自行提交 P4。</p>`+table(['位置','字段','当前','调整后'],diff),
         '<span>提交前不会更新飞书</span><button class="btn btn-primary" id="go">确认执行</button>');
    $('#go').onclick=()=>execute('apply',{intent,revision:report.token,token:v.token,confirm:'apply'});
  };
}
function differences(v){
  const s=v.edits;
  const delta=(k,a,b)=>k==='投放途径（现状）'?[...b.filter(x=>!a.includes(x)).map(x=>'＋'+x),...a.filter(x=>!b.includes(x)).map(x=>'－'+x)].map(esc).join(' '):text(a)+' → '+text(b);
  const live=v.enabled;
  const fields=s.map((e,i)=>[`<input type="checkbox" class="pick" data-n="${i}" aria-label="选择${esc(e.proof.name)}">`,esc(e.proof.name)+'<small class="sub">'+esc(e.proof.kind||'')+' '+esc(e.id)+'</small>',
    Object.keys(e.patch).map(k=>`<div title="原值 ${text(e.original[k])}">${esc(k)} · <b>${delta(k,e.original[k],e.patch[k])}</b></div>`).join('')+'<small>'+esc(e.proof.why||'')+'</small>']);
  show('飞书差异 · '+s.length+' 条 · CL '+v.cl,`<p>仅更新勾选的记录。未确认的差异保留原值，后续涉及时列为待核。${live?'已启用本人 weekly 提交后同步。':'首次确认后仅跟踪本人 weekly 的新提交。'}</p>
    <input id="match" type="search" placeholder="筛选名称、字段或改动"><label><input id="all" type="checkbox"> 选择筛选结果</label>${table(['选','需求','字段 · 原值 → 建议值'],fields)}`,
    '<span id="picked">已选 0 条</span><button class="btn btn-primary" id="sync">确认更新并启用同步</button>');
  if(live)$('#sync').textContent='确认更新已选记录';
  const picks=()=>[...document.querySelectorAll('.pick:checked')].map(c=>s[+c.dataset.n].id);
  const changed=()=>{$('#picked').textContent='已选 '+picks().length+' 条';$('#sync').disabled=!!(s.length||live)&&!picks().length};
  $('#match').oninput=e=>{
    $('#all').checked=false;
    document.querySelectorAll('#content tbody tr').forEach(row=>row.hidden=!row.textContent.includes(e.target.value.trim()));
  };
  $('#all').onchange=e=>{document.querySelectorAll('#content tbody tr:not([hidden]) .pick').forEach(c=>c.checked=e.target.checked);changed()};
  document.querySelectorAll('.pick').forEach(c=>c.onchange=changed);changed();
  $('#sync').onclick=()=>execute('sync',{token:v.token,ids:picks(),confirm:'sync'});
}
function manual(){
  show('按货位调整已有商品',`<p>批量添加关联调整。保留空白字段的原值。商品编号按候选顺序填写，先预览再确认。</p>
    <label>货位 ID 或新增时的模板货位<input type="number" min="1" id="slot"></label>
    <label>商品 ID · 多件用分号分隔<input id="goods" placeholder="例如 8324;8325;8342"></label>
    <label>限购次数<input type="number" min="1" id="limit"></label>
    <select id="rule"><option value="">保留抽取方式</option><option value="FirstMatch">依次轮换</option><option value="RandomEqual">等概率抽取</option></select>
    <label><input type="checkbox" id="add"> 按模板新增固定货位</label>
    <label><input type="checkbox" id="daily"> 将该商店改为每日补货</label>
    <label>样板间换色时附已确认的配色 JSON<input id="palette" type="file" accept=".json"></label>
    <div id="staged"></div>`,
    '<button class="btn" id="queue">加入本次调整</button><button class="btn btn-primary" id="check">预览整批</button>');
  function redraw(){
    $('#staged').innerHTML=actions.map((a,i)=>`<p>${a.new?'新增 · 模板':'货位'} ${a.slot} · 商品 ${text(a.goods)} · 上限 ${text(a.limit)} ${a.daily?'每日补货':''} <button class="btn" data-del="${i}">移除</button></p>`).join('');
    $('#check').disabled=!actions.length;
  }
  $('#staged').onclick=e=>{if(e.target.hasAttribute('data-del')){actions.splice(+e.target.dataset.del,1);redraw()}};
  $('#queue').onclick=()=>{
    const a={slot:+$('#slot').value};
    if(!a.slot)return $('#slot').focus();
    if($('#goods').value)a.goods=$('#goods').value.trim().split(/[;,；，\s]+/).map(Number);
    if($('#limit').value)a.limit=+$('#limit').value;
    if($('#rule').value)a.rule=$('#rule').value;
    if($('#daily').checked)a.daily=true;
    if($('#add').checked)a.new=true;
    actions.push(a);invalidate();redraw();
    for(const id of ['slot','goods','limit','rule'])$('#'+id).value='';
    $('#add').checked=$('#daily').checked=false;
  };
  $('#check').onclick=async()=>{
    try{
      const file=$('#palette').files[0];
      const extra=file?{palette:JSON.parse(await file.text())}:{};
      generate(actions,extra);
    }catch{$('#staged').insertAdjacentHTML('beforeend','<p class="bad">请检查配色文件格式</p>')}
  };redraw();
}

function task(v){
  const t=v.task;
  $('#task').hidden=!t;
  if(!t)return;
  $('#task').innerHTML=`<details><summary>家具配置 · ${esc(t.phase)} ${t.change?' · 待审 CL '+esc(t.change):''} ${t.submitHold?' · 提交受阻':''}</summary>
  <small>${esc(t.id)}</small>${t.history.map(z=>'<div>'+esc(z.message)+'</div>').join('')}</details>`;
  if(t.running&&!v.busy){
    $('#task').insertAdjacentHTML('beforeend','<button class="btn" id="resume">按原任务恢复</button>');
    $('#resume').onclick=()=>execute('resume',{id:t.id,confirm:'resume'});
  }
}
async function execute(op,data={}){
  if(busy)return;
  busy=true;
  if($('#modal').open)$('#modal').close();
  msg(({audit:'正在读取已提交的 weekly 配置与家具视图…',diff:'正在对比飞书三列…',sync:'正在核对原值并回读…',preview:'正在计算调整后供给和对其他需求的影响…'})[op]||'正在复核配置并执行导表…');
  const poll=setInterval(()=>api('status').then(task).catch(()=>{}),2200);
  try{
    const v=await api(op,data);msg();
    if(op==='audit'){report=v;selection.clear();actions=[];invalidate();render()}
    else if(op==='diff')differences(v);
    else if(op==='sync'){
      enabled=true;render();msg('已更新并回读 '+v.edits.filter(e=>e.result==='已回读').length+' 条。本人提交后自动同步已启用。');
      show('飞书回执 · CL '+v.cl,table(['需求','字段','实际变更'],v.edits.flatMap(e=>Object.entries(e.written||{}).map(([k,[a,b]])=>[esc(e.proof.name),esc(k),text(a)+' → '+text(b)]))));
    }else if(op==='preview')preview(v,data.intent);
    else{selection.clear();actions=[];invalidate();filter();msg('已导表并回读，待审 CL '+v.change+'。核查页使用已提交配置。')}
  }catch(e){msg(e.message,true)}
  finally{clearInterval(poll);busy=false;api('status').then(task).catch(()=>{})}
}
function generate(custom=[],extra={}){
  execute('preview',{revision:report.token,intent:{ids:[...selection],actions:structuredClone(custom),...extra}});
}
$('#reopen').onclick=()=>{$('#preview').hidden=false;$('#reopen').hidden=true};
$('#refresh').onclick=()=>execute('audit');
$('#diff').onclick=()=>execute('diff');
$('#manual').onclick=()=>report?manual():msg('请先检查最新提交');
$('#generate').onclick=()=>generate();
$('#prev').onclick=()=>{page--;filter(false)};
$('#next').onclick=()=>{page++;filter(false)};
$('#close').onclick=()=>$('#modal').close();
$('#rules').onclick=()=>show('家具专项核查规则',`<h3>怎样算买得齐</h3>
<p>按同一轮能保证买到的数量核对。限定风格只查对应轮次。同一份库存只能用于一个条件。随机货位的全部候选都符合要求，才计入保证量。奖励单独展示。</p>
<h3>不限购与分级限购</h3><p>黑色大音箱、投影仪、幕布、桌游桌、桌游凳和牌堆按新版不限购核查。旧版 99、999 不代表其他商品不限购。种植箱累计限购，次日不重置。未接入玩家购买记录，页面不推算个人余量。</p>
<h3>样板间陈列</h3><p>逐间核对冰箱、饮水机、马桶、沐浴家具、电视、床、电视柜、茶几各一件，沙发两件。终端库存不能替代陈列。</p>
<h3>清单与同步</h3><p>有风险的需求可加入清单，待核先保留原值。清单确认后走公共配表和 IG 导表，不自动提交。飞书仅维护投放途径（现状）、投放风险、风险说明。人工改动会保留。</p>`);
$('#tabs').onclick=e=>{
  if(!e.target.dataset.tab)return;
  tab=e.target.dataset.tab;$('#kind').value='';
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  filter();
};
for(const id of ['kind','query','status'])$('#'+id).oninput=()=>filter();
function choose(e){
  const tr=e.target.closest('tr[data-id]');if(!tr)return;
  focus=tr.dataset.id;
  if(e.target.type==='checkbox'){
    if(e.target.checked)selection.add(focus);else selection.delete(focus);
    invalidate();
  }
  filter(false);
}
$('#needs').onclick=choose;
$('#needs').onkeydown=e=>{if(e.key==='Enter')choose(e)};
api('').then(v=>{
  enabled=v.enabled;task(v);
  if(!v.report){msg('首次使用，请点击「检查最新提交」');return}
  report=v.report;render();
  if(v.list&&v.list.revision===report.token&&!v.task?.running&&v.task?.phase!=='已导表并回读，等待人工提交'){
    actions=v.list.intent.actions||[];selection=new Set(v.list.intent.ids);
    preview(v.list.preview,v.list.intent);filter();
  }
  window.mountNumericalColumns?.({prefix:'partopia:resource-delivery:furniture:',selector:'table[data-working-table]',scope:t=>[t.id],localButtons:true});
}).catch(e=>msg(e.message,true));

