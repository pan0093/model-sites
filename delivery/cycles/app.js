'use strict';
const $=id=>document.getElementById(id);
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n||0).toLocaleString('zh-CN'), tag=(label,style='')=>'<span class="badge '+style+'">'+h(label)+'</span>';
const color=l=>({'冲突':'red','疑点':'amber','已解释':'green','条件可达':'green','关闭':'amber','暂停建议':'red'}[l]||'');
const params=new URLSearchParams(location.search),stamp=params.get('v');
const scope=params.has('branch')?'&'+new URLSearchParams({branch:params.get('branch'),stage:params.get('stage')||''}):'';
const endpoint=name=>'data/'+name+'?v='+encodeURIComponent(stamp)+scope;
if(window.parent!==window)document.body.classList.add('embedded');

const read=async name=>{const r=await fetch(endpoint(name+'.json'));if(!r.ok)throw Error('读取失败 '+name);return r.json()};
let sum,nodes,issues,links,index,groups,mode='issues',pick='',query='',page=0,row=null,sel='',trail=[],direction=0,seq=0;
const memory=new Map();
const cache=new Map(),pageSize=40;
const fetchOp=async id=>{if(!cache.has('all'))cache.set('all',read('ops'));return (await cache.get('all'))[id]};
const chip=(k,q)=>'<button class="chip" data-jump="'+h(k)+'" title="'+h(k)+'">'+h(index.get(k)?.name||k)+(q===undefined?'':' × '+(q??'待核'))+'</button>';
const names=ids=>ids.map(k=>index.get(k)?.name||k).join('、');
const empty=msg=>'<div class="zero">'+h(msg)+'</div>';
function prepare(){
  index=new Map(nodes.map(r=>[r.id,r]));
  for(const n of nodes)n.term=[n.name,n.id,n.kind,n.ref,n.inspection?.label,...(n.inspection?.notes||[]),...(n.modules||[])].join(' ').toLowerCase();
  const bucket=new Map();
  for(const r of issues){
    const key=r.level+'='+r.title+'='+(r.level==='冲突'?r.why.split('。')[0]:r.ref||r.ids[0]);
    if(!bucket.has(key))bucket.set(key,{...r,ids:[],block:[],children:[]});
    const t=bucket.get(key);t.children.push(r);t.ids=[...new Set(t.ids.concat(r.ids))];t.block=[...new Set(t.block.concat(r.block))];
  }
  groups=[...bucket.values()].sort((a,b)=>['冲突','疑点','缺证'].indexOf(a.level)-['冲突','疑点','缺证'].indexOf(b.level));
  groups.forEach(g=>g.term=[g.title,g.why,g.ref,...g.ids.map(k=>index.get(k)?.term)].join(' ').toLowerCase());
  $('meta').textContent=sum.meta.branch+' / '+sum.meta.stage+'　配置至 CL '+sum.meta.excel;
  $('status').textContent='静态比对 · 本地代码与所选配置尚未核实为同一构建，未做实机验证';
  if(sum.delta){
    const d=sum.delta;
    $('nav').insertAdjacentHTML('afterend','<details id="delta"><summary>与上次核查相比　新增 '+d.added.length+'　已消除 '+d.cleared.length+'　原因改变 '+d.revised.length+'</summary>'+
      [['新增',d.added],['已消除',d.cleared],['原因改变',d.revised]].map(([label,rows])=>rows.map(x=>'<div class="proof">'+label+' · '+h(x.title)+'　'+h(names(x.ids))+'　'+h(x.why)+'</div>').join('')).join('')+'</details>');
  }
}
function stats(){
  $('stats').innerHTML=[['资源与状态',sum.resources,'all',''],['明确冲突',sum.risks['冲突'],'issues','冲突'],['关系疑点',sum.risks['疑点'],'issues','疑点'],['证据缺口',sum.risks['缺证'],'issues','缺证'],['已查未定位',sum.counts['已查未定位'],'all','已查未定位']].map(([l,n,m,p])=>'<button class="stat '+(m===mode&&p===pick?'on':'')+'" data-mode="'+m+'" data-pick="'+p+'"><span>'+l+'</span><b>'+fmt(n)+'</b></button>').join('');
  for(const b of document.querySelectorAll('[data-tab]'))b.classList.toggle('on',b.dataset.tab===mode);
}
function list(){
  stats();
  const queryArray=query.toLowerCase().trim().split(/\s+/);
  const src=mode==='issues'?groups:nodes;
  const arr=src.filter(r=>(!pick||(pick.startsWith('系统 · ')?r.modules?.includes(pick.slice(5)):[r.level,r.kind,r.coverage,r.inspection?.label].includes(pick)))&&queryArray.every(s=>r.term.includes(s)));
  if(query.trim()&&mode==='all'){
    const weight=v=>v.id===query.trim()||v.name===query.trim()?0:v.name.startsWith(query.trim())?1:2;
    arr.sort((a,b)=>weight(a)-weight(b));
  }
  const total=Math.max(1,Math.ceil(arr.length/pageSize));page=Math.min(page,total-1);
  const slice=arr.slice(page*pageSize,(page+1)*pageSize);
  if(!slice.includes(row)){row=slice[0];trail=[];direction=0;sel=row?.block?.[0]||row?.ids?.[0]||row?.id||'';}
  $('list').innerHTML=slice.map((r,i)=>{
    const level=r.level||r.coverage,label=r.level?names(r.ids):r.name;
    return '<button class="row '+(r===row?'on':'')+'" data-row="'+i+'"><strong>'+h(label)+'</strong>'+tag(level,color(level))+'<small>'+h(r.title||r.kind+' · '+r.id)+'</small></button>'
  }).join('')||empty('当前范围没有匹配结果');
  $('list').onclick=event=>{const b=event.target.closest('[data-row]');if(!b)return;row=slice[+b.dataset.row];sel=row.block?.[0]||row.ids?.[0]||row.id;direction=0;trail=[];list()};
  $('page').innerHTML='<small>共 '+fmt(arr.length)+(mode==='issues'?' 组':' 项')+'</small><span class="spacer"></span><button id="prev" '+(!page?'disabled':'')+'>上页</button>'+(page+1)+' / '+total+'<button id="next" '+(page+1===total?'disabled':'')+'>下页</button>';
  for(const [id,n] of [['prev',-1],['next',1]])$(id).onclick=()=>{page+=n;list();$('list').scrollTop=0};
  show();
}
function view(m,p='',q='',restore=false){
  if(row&&mode!=='coverage')memory.set(mode,{row,sel,page,pick,query,trail:trail.slice(),direction,scroll:$('list').scrollTop});
  mode=m;pick=p;query=q;page=0;row=null;trail=[];sel='';seq++;
  const saved=restore&&memory.get(mode);
  if(saved)({row,sel,page,pick,query,trail,direction}=saved);
  $('coverage').hidden=mode!=='coverage';$('desk').hidden=mode==='coverage';stats();
  if(mode==='coverage'){coverage();return}
  $('q').value=query;
  const opts=mode==='issues'?['冲突','疑点','缺证']:['已查未定位','仅有用途','历史 107','入口待核','未接入','部分核查','已解释',...Object.keys(sum.byType),...Object.keys(sum.modules).sort((a,b)=>a.localeCompare(b,'zh')).map(k=>'系统 · '+k)];
  $('filter').innerHTML='<option value="">全部'+(mode==='issues'?'级别':'分类')+'</option>'+opts.map(v=>'<option>'+h(v)+'</option>').join('');
  $('filter').value=pick;list();$('list').scrollTop=saved?.scroll||0;
}
const field=(name,parts)=>parts?.length?'<div class="step"><span>'+name+'</span>'+parts.map(([k,n])=>chip(k,n)).join('')+'</div>':'';
function card(op){
  const main=sum.code.rules[op.code];
  const proof=op.code==='assist'?{...main,files:[...(sum.code.rules.fish?.files||[]),...(main?.files||[])]}:main;
  const body='<div>'+h(op.ref)+'</div>'+(proof?.files||[]).map(f=>'<div>'+h(f.file)+' · 第 '+h(f.lines.join('、'))+' 行<br>'+h((f.symbols||[]).join('　'))+'</div>').join('');
  return '<article class="path"><div class="head">'+tag(op.module)+'<strong>'+h(op.label)+'</strong><span class="spacer"></span>'+tag(op.state,color(op.state))+'</div>'+
    field('前置',op.hold)+field('消耗',op.cost)+field('目标状态',op.gain?.filter(([k])=>op.assign?.includes(k)))+
    field(op.state==='待核'?'候选产出':op.state==='关闭'?'配置产出':'产出',op.gain?.filter(([k])=>!op.assign?.includes(k)))+
    [op.condition,op.chance,op.recipient,op.limit!=null?'上限 '+op.limit:''].filter(Boolean).map(t=>'<p>'+h(t)+'</p>').join('')+
    '<details><summary>查看配置与代码依据</summary>'+body+(proof?.missing?.length?'<div>缺少 '+h(proof.missing.join('、'))+'</div>':'')+'</details></article>'
}
function affected(id){
  let seen=new Set([id]),queue=[id],uses=new Set();
  // 仅从已载入的索引按需查下游，重复的边只展示一次。
  return (async()=>{while(queue.length){
    const next=queue.shift();
    for(const ix of (links[next]?.[1]||[])){
      if(uses.has(ix))continue;
      const op=await fetchOp(ix);
      if(op.state==='关闭')continue;
      uses.add(ix);
      for(const [k] of op.gain||[]){
        if(seen.has(k)||/^(Currency|HobbyExp|Affection|MusicianFans|Energy|Counter|CitizenExp|HomeExp):/.test(k))continue;
        seen.add(k);queue.push(k);
      }
    }
  }return [...uses]})();
}
async function route(k,visited=new Set()){
  if(visited.has(k)||visited.size>=5)return [];
  visited.add(k);
  const parents=links[k]?.[0]||[];
  if(parents.length>24)return [];
  for(const ix of parents){
    const op=await fetchOp(ix);
    if(op.state!=='条件可达'||!['种植','分解'].includes(op.module)||op.cost?.length!==1)continue;
    const prev=op.cost[0][0],qty=op.gain.find(p=>p[0]===k)?.[1];
    const name=op.code==='convert'?'分解':prev.startsWith('Mutation:')?'合作达标':k.startsWith('Mutation:')?op.chance.split('，')[0]:'普通成熟';
    const earlier=await route(prev,visited);
    return [...(earlier.length?earlier:[chip(prev)]),'<span>→ '+h(name)+' →</span>',chip(k,qty>1?qty:undefined)];
  }
  return [];
}
async function show(){
  const stamp=++seq,box=$('detail');box.scrollTop=0;
  if(!row||!index.has(sel)){box.innerHTML=empty('请从左侧选择一项。无匹配项时也可查看覆盖情况。');return}
  const r=index.get(sel), [inputs,uses]=links[sel]||[[],[]];
  const relevant=issues.filter(x=>x.ids.includes(sel));const blocked=sum.blocked.includes(sel);
  const reviewed=sum.verdicts?.[sel]?.previous&&!sum.verdicts[sel].stale;
  const warning=x=>{
    const key=x.level==='冲突'&&r.expectation?x.why.split('。').slice(1).join('。')||x.why:x.why;
    const reason=x.level==='冲突'?(reviewed?'已逐项记录处理结论，原冲突证据保留。':'需复核 '+key+'。核对入口和结算对象后再由策划确认。'):key;
    const showIds=x.level!=='冲突'&&x.ids.length>1;
    return '<div class="alert badgebox '+(color(x.level)||'tagbg')+'"><strong>'+h(x.level)+' · '+h(x.title)+'</strong><p>'+h(reason)+'</p>'+
      (showIds?'<div class="chips">'+x.ids.filter(k=>k!==sel).map(k=>chip(k)).join('')+'</div>':'')+'</div>'
  };
  const back=trail.length?'<button id="back" class="link">← 返回上一步</button>':'';
  const review=sum.verdicts?.[sel];
  const flags=review?tag(review.stale?'依据已变，需重新确认':review.decision,blocked?'red':'green'):relevant.some(r=>r.level==='疑点')?tag('只提醒，不拦截','amber'):'';
  const prior=review?.previous;
  box.innerHTML='<div class="head">'+back+'<h2>'+h(r.name)+'</h2>'+tag(r.kind)+'<span class="spacer"></span>'+flags+'</div>'+
    '<p class="hint">'+h(r.id)+'　'+h(r.ref||'待定位来源')+'</p>'+
    (r.expectation?'<p>预期　'+h(r.expectation)+'</p>':'')+
    (r.prior?'<p>核查记录　'+h(r.prior)+'　·　'+h(r.priorReason)+(blocked?'　·　原建议「'+h(r.priorAction)+' '+h((r.priorIds||[]).join('、'))+'」暂停，保留原值':'')+'</p>':'')+
    (review?'<div class="resolution"><span class="hint">仅针对当前对象和本次证据</span><button class="button primary" id="openResolve">'+(prior?'重新确认':'处理冲突')+'</button>'+
      (prior?'<details><summary>查看上次确认</summary>'+h([prior.by,prior.time,prior.verdict,prior.reason].join(' · '))+'</details>':'')+'</div>':'')+
    '<div id="route"></div>'+
    (row.children&&!trail.length&&row.children.length>1&&!blocked?'<div class="chips">同组资源 '+row.ids.map(k=>chip(k)).join('')+'</div>':'')+
    relevant.sort((a,b)=>Number(b.level==='冲突')-Number(a.level==='冲突')||Number(row.children?.includes(b)||false)-Number(row.children?.includes(a)||false)).slice(0,3).map(warning).join('')+
    (relevant.length>3?'<details><summary>另有 '+(relevant.length-3)+' 条关联问题</summary>'+relevant.slice(3).map(warning).join('')+'</details>':'')+
    '<div class="modes">'+['来源 '+inputs.length,'用途 '+uses.length,'下游影响','核查依据'].map((m,i)=>'<button data-dir="'+i+'" class="'+(i===direction?'on':'')+'">'+m+'</button>').join('')+'</div><div id="paths">正在查找路径…</div>';
  if(blocked||r.kind==='植株状态'||r.kind==='种植')route(sel).then(parts=>{
    if(stamp===seq&&parts.length)$('route').innerHTML='<div class="flow">'+parts.join('')+'</div>'
  }).catch(()=>{if(stamp===seq)$('route').textContent='路径尚未完整读取'});
  const trace=r.inspection;
  const evidence=trace?'<div class="box"><strong>'+h(trace.label)+'</strong>　'+h(r.ref)+'<p class="hint">同类型资产引用 '+fmt(trace.assetRefs)+' 处，引用本身不代表到账。</p>'+
    trace.notes.map(t=>'<div class="proof">'+h(t)+'</div>').join('')+
    '<details><summary>逐项核对代码位置</summary>'+trace.rules.map(id=>{
      const rule=sum.code.rules[id];
      return (rule?.files||[]).map(f=>'<div class="proof">'+h(f.file)+' · 第 '+h(f.lines.join('、'))+' 行<br>'+h(f.symbols.join('　'))+'</div>').join('')+
        (rule?.ok?'':'<p class="hint">依据不完整 · '+h(id)+'</p>');
    }).join('')+'</details></div>':'';
  if(direction===3){
    $('paths').innerHTML='<p>'+h(r.result)+' · '+h(r.coverage)+'</p>'+evidence+[...new Set([...(r.gaps||[]),...(r.references||[]),...(r.legacy||[]),...(r.clues||[])])].map(v=>'<div class="proof">'+h(v)+'</div>').join('')+'<p class="hint">既有来源、场景引用和未确认线索只供复核。详见各路径的表行与代码位置。</p>';return
  }
  try{
    let ids=direction===2?await affected(sel):direction===1?uses:inputs;
    if(direction===0&&inputs.length<30){
      const rank={'条件可达':0,'待核':1,'关闭':2};
      ids=(await Promise.all(inputs.map(fetchOp))).sort((a,b)=>rank[a.state]-rank[b.state]).map(op=>op.i);
    }
    if(stamp!==seq)return;
    const el=$('paths');el.innerHTML='<div class="hint">'+(direction===2?'关联 '+ids.length+' 条操作分支。跳过关闭路径，到达货币、精力、经验等通用账户后停止扩展。存在替代来源时不一定受阻。':'点击资源名继续追查，数量待核不代表零。')+'</div>';
    if(direction===2&&inputs.length&&inputs.length<=30){
      const paths=(await Promise.all(inputs.map(fetchOp))).filter(o=>o.state==='条件可达');
      if(stamp!==seq)return;
      const alternatives=[...new Set(paths.map(op=>op.module+(op.limit?'（上限 '+op.limit+'）':'')))];
      const note=new Set(paths.map(x=>x.module)).size>1?'存在其他候选途径，需复核当时的开放条件和可得数量。':'尚未定位不同系统的替代来源。';
      el.insertAdjacentHTML('beforeend','<div class="box">有条件的来源　'+h(alternatives.join('、')||'暂无')+'<p class="hint">'+note+'</p></div>');
    }
    if(!ids.length){el.insertAdjacentHTML('beforeend',(direction===0?evidence:'')+empty(direction===0?'尚未定位首次来源，不能据此判定停投。':'未收录此方向的路径，请结合覆盖情况核实。'));return}
    let offset=0;
    async function more(){
      const rows=await Promise.all(ids.slice(offset,offset+18).map(fetchOp));if(stamp!==seq)return;
      el.querySelector('.load')?.remove();el.insertAdjacentHTML('beforeend',rows.map(card).join(''));offset+=rows.length;
      if(offset<ids.length){const b=document.createElement('button');b.className='button load';b.textContent='继续查看 · 余 '+(ids.length-offset)+' 条';b.onclick=()=>more().catch(fail);el.appendChild(b)}
    }
    await more();
  }catch{if(stamp===seq)$('paths').innerHTML=empty('路径读取失败，不能据此认定无来源。')}
}
function coverage(){
  function table(data,names){
    return '<table><thead><tr><th>类别</th>'+names.map(f=>'<th>'+h(({total:'总数',linked:'代码位置已关联'})[f]||f)+'</th>').join('')+'</tr></thead><tbody>'+
      Object.entries(data).sort((a,b)=>b[1].total-a[1].total).map(([k,r])=>'<tr><td>'+h(k)+'</td>'+names.map(f=>'<td>'+fmt(r[f])+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
  }
  $('coverage').innerHTML='<h2>部分核查 · 仍有待验证路径</h2><p class="hint">'+fmt(sum.meta.tabs)+' 个配置页签 · '+fmt(sum.code.files)+' 份本地代码文件 · '+fmt(sum.candidates)+' 处候选调用 · '+fmt(sum.unparsed)+' 个待解释字段</p>'+
    '<h3>资源与状态 / '+fmt(sum.resources)+'</h3><p class="hint">已解释表示当前索引中有可说明的来源且没有待核来源。已查未定位表示已核对配置和代码，未发现可登记的产出或用途。仅有用途的对象计入部分核查。未接入表示尚未核查或依据不完整。统计包含中间状态与奖励容器。不能据此推断实机可达。</p>'+
    '<p class="box">'+h(sum.meta.client)+'　基线 CL '+h(sum.meta.baseCL)+'　已选 '+h(sum.meta.applied)+' 项变更<br>配置快照记录的本地差异　'+h((sum.meta.localDiff||[]).join('、')||'无')+'<br>本版未匹配的人工记录（保留原值）　'+h((sum.meta.unmatched||[]).join('、')||'无')+'</p>'+
    table(sum.byType,['total','已解释','部分核查','已查未定位','未接入'])+'<h3>操作分支 / '+fmt(sum.operations)+'</h3><p class="hint">已关联表示已核对代码符号位置。占比为已关联的条件路径数除以扣除关闭项后的总数，含待核分支。候选调用和未解析字段另列，不能推定已验证实机到账。</p>'+
    table(sum.modules,['total','条件可达','待核','关闭','linked','有条件且已关联','未解释'])+'<p class="hint">核查指纹 '+h(sum.meta.revision)+'</p>';
  const rows=$('coverage').querySelectorAll('table:last-of-type tr');
  rows.forEach((tr,i)=>{
    if(!i){tr.insertAdjacentHTML('beforeend','<th>条件路径占比</th>');return}
    const t=sum.modules[tr.cells[0].textContent],n=t.total-(t['关闭']||0);
    tr.insertAdjacentHTML('beforeend','<td>'+(n?((t['有条件且已关联']||0)*100/n).toFixed(1)+'%':'暂无依据')+'</td>');
  });
}
function fail(err){$('status').textContent='该版本已变或索引读取失败，请刷新资源核查页。';console.error(err)}
let selectedReview;
$('cancel').onclick=()=>$('resolve').close();
$('resolution').onsubmit=async event=>{
  event.preventDefault();
  $('commit').disabled=true;
  try{
    const headers={'Content-Type':'application/json'};
    if(scope)Object.assign(headers,{'X-RD-Branch':params.get('branch'),'X-RD-Stage':params.get('stage')});
    const r=await window.viewerRequest('cycles/confirm',{method:'POST',headers,
      body:JSON.stringify({...selectedReview,reason:$('reasonText').value,by:$('reviewer').value,verdict:$('verdict').value})});
    const result=await r.json();
    if(!r.ok||!result.ok)throw Error(result.error||'未保存');
    $('resolve').close();
    if(parent!==window)parent.postMessage({type:'cycles:confirmed',id:result.id},location.origin);
    else location.href='../?tab=cycles&cycleId='+encodeURIComponent(result.id)+scope;
  }catch(e){$('problem').textContent=e.message}
  finally{$('commit').disabled=false}
};
$('q').oninput=()=>{query=$('q').value;row=null;page=0;list();$('list').scrollTop=0};
$('filter').onchange=()=>view(mode,$('filter').value,query);
document.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b||!sum)return;
  if(b.closest('#list')&&matchMedia('(max-width:780px)').matches)$('detail').scrollIntoView();
  if(b.id==='openResolve'&&sum.verdicts?.[sel]){
    selectedReview={revision:sum.site.revision,stamp,id:sel,evidence:sum.verdicts[sel].evidence};
    $('resolution').reset();$('problem').textContent='';
    $('scope').textContent=index.get(sel).name+' · '+sel+' · '+sum.meta.branch+' / '+sum.meta.stage;
    $('resolve').showModal();return;
  }
  if(b.dataset.tab)view(b.dataset.tab,'','',true);
  if(b.dataset.mode)view(b.dataset.mode,b.dataset.pick);
  if(b.dataset.dir!==undefined){direction=+b.dataset.dir;show()}
  if(b.dataset.jump&&index.has(b.dataset.jump)&&b.dataset.jump!==sel){trail.push([sel,direction]);sel=b.dataset.jump;direction=0;show()}
  if(b.id==='back'&&trail.length){[sel,direction]=trail.pop();show()}
});
Promise.all(['summary','nodes','issues','links'].map(read)).then(data=>{
  [sum,nodes,issues,links]=data;prepare();
  const target=params.get('id');
  if(target&&index.has(target))view('all','',target);else view('issues');
}).catch(fail);
