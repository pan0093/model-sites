/* 资源投放管理 · 核查与看板 */
(function () {
  'use strict';

  var PREFIX = 'partopia:resource-delivery:';

  var K_UI = PREFIX + 'ui';
  const waitingStatus='已配置缺投放';
  var STATUS = ['已投放', '未投放', waitingStatus, '待核查'];

  let DATA=[],byId={},reviews={},board,model,picker,configUI,busy=false;
  const offset={check:0,board:0}, size=60;
  const time=v=>v?new Date(v).toLocaleString('zh-CN',{hour12:false}):'未同步';
  /* ---------- 存储 ---------- */
  function load(k, d) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
  }
  function save(k, v) {
    try {
      var raw=JSON.stringify(v);
      localStorage.setItem(k, raw);
      if (localStorage.getItem(k)!==raw) throw new Error('readback');
      return true;
    } catch (e) { toast('保存失败，请检查浏览器存储'); return false; }
  }

  var ui = load(K_UI, { tab:'check', sub:'detail', theme:'cool', manage:false });
  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function arr(a) { return Array.isArray(a) ? a : []; }
  const deliveryOf=r=>!r.assetType&&r.delivery?.fingerprint&&
    ['actualIds','configuredIds','plannedIds','plannedTags','differences','pending','routes'].every(k=>Array.isArray(r.delivery[k]))?r.delivery:null;
  function comparison(r){
    const d=deliveryOf(r);
    if(!d)return [r.assetType?'不适用':'需全量刷新'];
    const labels=[];
    if(d.differences.length)labels.push('有差异');
    if(d.pending.length||r.status==='待核查'||r.status===waitingStatus||r.reviewWarning||r.blockers.length)labels.push('待核');
    return labels.length?labels:['一致'];
  }
  function reasons(r,d){
    return [...new Set([...d.pending,...d.differences,r.reviewWarning,...r.blockers,
      [waitingStatus,'待核查'].includes(r.status)?r.reason:''].filter(Boolean))];
  }
  function routeLine(route){
    return [route.id,route.text,arr(route.tags).join('、')||'未映射标签',route.state].filter(Boolean).join(' · ');
  }
  const idLine=ids=>ids?.length?'<small class="delivery-ids">'+esc(ids.join(' · '))+'</small>':'';
  function deliveryCells(r){
    const d=deliveryOf(r);
    if(!d)return '<td class="dash">'+(r.assetType?'—':esc(r.plan||'—'))+'</td><td class="dash">'+comparison(r)[0]+'</td>';
    const title=esc(reasons(r,d).join('\n')||'查看途径映射与发放依据');
    const pills=comparison(r).map(v=>'<span class="pill '+({'有差异':'p-brand','待核':'p-warn','一致':'p-ok'}[v])+'">'+v+'</span>').join('');
    return '<td class="delivery-plan">'+(d.plannedTags.length?waysHtml(d.plannedTags):'<span class="dash">无标签</span>')+
      idLine(d.plannedIds)+'</td><td><button type="button" class="delivery-compare" title="'+title+
      '" data-act="toggle" data-id="'+esc(r.id)+'" aria-expanded="'+!!state.open[r.id]+'">'+pills+'</button></td>';
  }
  function deliveryDetail(r){
    const d=deliveryOf(r);
    if(!d)return '';
    const lines=[['实际途径',d.actualIds.join('、')||'无已确认编号'],['CollectWays',d.configuredIds.join('、')||'未配置'],
      ['管理表规划',d.plannedTags.join('、')||'无标签',d.plannedIds.length?'对应编号 '+d.plannedIds.join('、'):''],
      ['核查结果',...reasons(r,d)]];
    if(lines[3].length===1)lines[3].push('一致');
    if(r.textRule?.notes?.length)lines.push(['获取文案规则',...r.textRule.notes]);
    return '<section class="delivery-detail">'+lines.map(([title,...values])=>'<div><h4>'+title+'</h4>'+
      values.filter(Boolean).map(v=>'<p>'+esc(v)+'</p>').join('')+'</div>').join('')+
      (d.routes.length?'<div class="delivery-routes"><h4>整合表映射 · 途径 ID / 文案 / 投放标签 / 状态</h4>'+
        d.routes.map(route=>'<p>'+esc(routeLine(route))+'</p>').join('')+'</div>':'')+'</section>';
  }
  const recordOnly=(r,way)=>arr(r.recordOnlyWays).includes(way);
  function suggestedTag(proposal,missing=false){
    const title=proposal.source+' · '+(proposal.id?'拟新增 '+proposal.id:'编号待核')+' · 共 '+proposal.count+' 件';
    return '<span class="way new-text'+(missing===true?' way-miss':'')+'" title="'+esc(title)+'">'+(missing===true?'缺 ':'')+esc(proposal.label)+(proposal.confirmed?' · 已确认':' · 新文本')+'</span>';
  }
  function gapTag(r,w){
    const proposal=r.newWays?.find(p=>p.source===w||p.suggested===w);
    return proposal?suggestedTag(proposal,true):'<span class="way way-miss">缺 '+esc(w)+'</span>';
  }
  function diffWays(row, cfg) {
    if(row.assetType)return {miss:[],extra:[]};
    if(row.textDiff)return row.textDiff;
    if(row.currentIds&&row.missing&&row.extra)return {
      miss:row.missing.map(k=>model.dictionary[k]||row.actual[row.actualKeys.indexOf(k)]||row.newWays?.find(p=>p.id===k)?.source||k),
      extra:row.extra.map(k=>row.ways[row.currentIds.indexOf(k)]||k)
    };
    var a = arr(row.actual||row.ways).filter(w=>!recordOnly(row,w)), c = arr(cfg);
    return {
      miss: a.filter(function (x) { return c.indexOf(x) < 0; }),
      extra: c.filter(function (x) { return a.indexOf(x) < 0; })
    };
  }
  function calcState(d) {
    return d.extra.length ? '待修正' : (d.miss.length ? '待补充' : '已完成');
  }
  function waysHtml(list, cls) {
    if (!arr(list).length) { return '<span class="dash">—</span>'; }
    return '<span class="ways">' + list.map(function (w) {
      return '<span class="way' + (cls ? ' ' + cls : '') + '">' + esc(w) + '</span>';
    }).join('') + '</span>';
  }
  const shown = r=>r.displayWays||r.actual||r.ways;
  const matched = r=>arr(r.companion).filter(x=>!x.state||x.state==='已确认');
  const snapshot = r=>matched(r).map(({kind,who,condition,pack,quantity})=>({kind,who,condition,pack,quantity}));
  const affection='萌友好感度奖励';
  // 旧快照仅有核实状态。新快照另存等级奖励开放状态，不改变已确认的实际来源。
  const rewardStatus=x=>x.availability||x.state;
  const sourceText = x=>[x.kind,rewardStatus(x),x.who,x.condition,'×'+x.quantity,x.pack?'礼包 '+x.pack:''].filter(Boolean).join(' · ');
  const companionText = r=>arr(r.companion).map(sourceText).join(' | ');
  const relevant = x=>x.kind===$('#companionKind').value && (!state.companionState||rewardStatus(x)===state.companionState);
  function companionMenu(){
    const el=$('#companionKind'), value=el.value;
    const kinds=model.summary.companionKinds||{};
    el.hidden=!Object.keys(kinds).length;
    el.innerHTML='<option value="">萌友途径 · 全部</option>'+Object.entries(kinds).map(([kind,n])=>{
      const label=Object.hasOwn(n,'已开放')?Object.values(n).reduce((a,b)=>a+b,0):
        n['已确认']||(n['待核查']?'待核 '+n['待核查']:'未开放 '+n['未开放']);
      return '<option value="'+esc(kind)+'">'+esc(kind)+' · '+label+'</option>';
    }).join('');
    if(kinds[value])el.value=value;
    if(!el.value||!Object.hasOwn(kinds[el.value],state.companionState))state.companionState='';
  }
  function companionPanel(){
    const kind=$('#companionKind').value, counts=model.summary.companionKinds?.[kind];
    $('#companionPanel').hidden=!counts;
    if(!counts)return;
    const all=Object.values(counts).reduce((a,b)=>a+b,0);
    $('#companionCounts').innerHTML='<strong>'+esc(kind)+'</strong>'+Object.entries({'全部':all,...counts}).map(([s,n])=>{
      const key=s==='全部'?'':s;
      return '<button type="button" class="btn btn-xs" data-reward-state="'+key+'" aria-pressed="'+(state.companionState===key)+'">'+s+' '+n+'</button>';
    }).join('');
    if(kind===affection&&Object.hasOwn(counts,'已开放')){
      const tip=document.createElement('small');
      tip.textContent='含动作，同一资源只计一次，优先计入已开放。未开放的奖励不配 131。';
      $('#companionCounts').append(tip);
    }else if(kind===affection&&model.levelDisplayPending){
      const tip=document.createElement('small');
      tip.textContent='当前显示旧版统计。请在原配表任务结束后刷新核查，查看开放状态。';
      $('#companionCounts').append(tip);
    }
    const events=kind==='萌友事件赠礼'?arr(model.summary.companionEvents):[];
    $('#companionEvents').innerHTML=events.length?'<span>'+esc(events[0].who)+'</span><div>'+
      events.map(x=>'<p><b>'+esc(x.name+' · '+x.id)+'</b>　'+esc(x.reward)+'<br>'+esc(x.condition)+'</p>').join('')+'</div>':'';
  }
  function sourceLines(entries){
    return entries.map(x=>'<div class="rewardLine"><b>'+esc(x.who)+'</b><span>'+esc(x.condition)+'</span><strong>×'+
      esc(x.quantity)+'</strong><small>'+esc(x.pack?'礼包 '+x.pack:'')+'</small></div>').join('');
  }
  function companionDetail(r){
    if(!r.companion)return '';
    const kind=$('#companionKind').value;
    const priority=(values,first)=>values.sort((a,b)=>Number(b===first)-Number(a===first));
    const parts=[];
    for (const status of priority(['已开放','已确认','待核查','等级未开放','萌友未开放','未开放'],r.companionStates?.[kind])){
      const group=r.companion.filter(x=>rewardStatus(x)===status);
      if(!group.length)continue;
      const body=priority([...new Set(group.map(x=>x.kind))],kind).map(k=>'<h4>'+esc(k)+'</h4>'+
        sourceLines(group.filter(x=>x.kind===k))).join('');
      const open=r.companionStates?.[kind]===status||status!=='未开放'||group.length===r.companion.length;
      const tone=status==='已确认'||status==='已开放'?'p-ok':status==='待核查'?'p-warn':'p-mute';
      parts.push('<details class="rewardGroup" '+(open?'open':'')+'><summary><span class="pill '+
        tone+'">'+esc(status)+'</span> '+
        group.length+' 条</summary>'+body+'</details>');
    }
    return '<section class="rewardDetail">'+parts.join('')+'</section>';
  }
  function actualCell(r,isBoard=false){
    const confirmed=matched(r);
    const kind=$('#companionKind').value;
    const tags=shown(r).map(w=>{
      const sources=confirmed.filter(x=>x.kind===w);
      if(!isBoard&&w==='创角时选择'&&isBalance(r))return '<span class="way" title="创角时选择 · 按穿搭补发">创角补发</span>';
      if(!sources.length)return '<span class="way">'+esc(w)+'</span>';
      const names=[...new Set(sources.map(x=>x.who.split('（')[0]))].join('、');
      const title=esc(sources.map(sourceText).join('\n'));
      const label=esc((!isBoard&&kind===affection&&w===affection&&sources.some(x=>x.availability==='已开放')?'已开放':w)+' · '+names);
      if(isBoard)return '<details class="rewardBoard"><summary class="way" title="'+title+'">'+label+'</summary>'+sourceLines(sources)+'</details>';
      return '<button type="button" class="way rewardLink" data-act="toggle" data-id="'+esc(r.id)+'" title="'+title+'">'+label+'</button>';
    });
    if(!isBoard){
      const other=arr(r.companion).filter(x=>x.state!=='已确认' && (kind?relevant(x)&&rewardStatus(x)===r.companionStates?.[kind]:
        x.state==='待核查'||(x.availability&&x.availability===r.companionStates?.[affection])));
      for(const label of new Set(other.map(x=>x.availability?x.availability+' · '+x.who:x.kind+' · '+x.state))){
        tags.push('<button type="button" class="rewardHint" data-act="toggle" data-id="'+esc(r.id)+'" title="'+esc(other.map(sourceText).join('\n'))+'">'+esc(label)+'</button>');
      }
    }
    return tags.length?'<div class="ways">'+tags.join('')+'</div>':waysHtml([]);
  }
  function statusPill(s) {
    var m = { '已投放': 'p-ok', '未投放': 'p-bad', [waitingStatus]:'p-await', '待核查': 'p-warn' };
    return '<span class="pill ' + (m[s] || 'p-mute') + '">' + esc(s) + '</span>';
  }
  function statePill(s) {
    var m = { '已完成': 'p-ok', '待补充': 'p-warn', '待修正': 'p-bad' };
    return '<span class="pill ' + (m[s] || 'p-mute') + '">' + esc(s) + '</span>';
  }
  function $(s) { return document.querySelector(s); }
  function $all(s) { return Array.prototype.slice.call(document.querySelectorAll(s)); }
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  /* ---------- 视图状态 ---------- */
  var state = {
    companionState:'', status: 'all', gap: 'all', kw: '', onlyReviewed: false,
    sel: {}, open: {}, sub: ui.sub || 'detail', boardState: 'all', boardKw: '', drill: null
  };
  var drawerTargets = [];

  /* ================= 页签一：资源核查 ================= */
  const inTrace=(key,r)=>!!model.summary.coverage?.groups?.[key]?.includes(r.id);
  const isBalance=r=>inTrace('creation',r);
  function traceReason(r){
    if(!noEntry(r)||!hasGrant(r))return '';
    if(r.excluded.some(x=>x.includes('常规招募未开放')))return '关联萌友未开放';
    if(r.hints.some(x=>x.includes('邮件模板')))return '未找到发信触发条件';
    if(r.hints.some(x=>x.includes('奖励包入口待核')))return '未找到奖励包入口';
    return '发放引用待核';
  }
  const noEntry=r=>r.reason==='未查到实际投放入口'||r.reason==='未查到资产发放入口';
  const hasGrant=r=>arr(r.references).some(x=>x.kind==='发放');
  function refText(r){
    const refs=arr(r.references), links=model.summary.coverage?.links;
    const lines=refs.map(x=>x.kind+' · '+x.at+(x.count>1?' 等 '+x.count+' 处':''));
    const related=new Set(refs.flatMap(x=>arr(links?.[x.field])));
    if(related.size)lines.push('','关联服务端调用',...related);
    return lines.join('\n');
  }
  const traceGroups={
    hidden:['固定隐藏的动作',r=>!!r.hiddenAsset],
    review:['审核预警',r=>!!r.reviewWarning],
    upstream:['一级来源未投放',r=>r.deliveryExclusion==='upstream'],
    inventory:['不进玩家背包',r=>r.deliveryExclusion==='inventory'],
    missing:['无实际入口',noEntry],
    creation:['创角补发',isBalance],
    gather:['场景采集',r=>inTrace('gather',r)],
    production:['生产加工',r=>inTrace('production',r)],
    candidate:['无入口 · 有发放引用',r=>noEntry(r)&&hasGrant(r)],
    indirect:['无入口 · 其他引用',r=>noEntry(r)&&r.references?.length&&!hasGrant(r)],
    none:['无入口 · 无引用',r=>noEntry(r)&&!r.references?.length],
    ...Object.fromEntries(['发放','消耗','展示','条件','其他引用'].map(k=>[k,[k==='其他引用'?k:k+'引用',r=>arr(r.references).some(x=>x.kind===k)]]))
  };
  let traceIds=null, traceChoices=[];
  function traceMatches(r){
    const mode=$('#traceFilter').value;
    return mode==='specific'?traceIds?.has(r.id):!mode||traceGroups[mode][1](r);
  }
  function traceMenu(){
    const el=$('#traceFilter'), selected=el.value, c=model.summary.coverage;
    traceIds=null;traceChoices=[];el.hidden=!c;
    el.replaceChildren(new Option('引用反查：全部',''));
    if(!c)return;
    for(const [key,[label,predicate]] of Object.entries(traceGroups)){
      el.add(new Option(label+' · '+DATA.filter(predicate).length,key));
    }
    if(Object.hasOwn(traceGroups,selected))el.value=selected;
  }
  function coveragePanel(c){
    if(!c)return '';
    const groups=new Map();
    for(const entry of [...arr(c.changes),...c.warnings]){
      if(!groups.has(entry.kind))groups.set(entry.kind,[]);
      groups.get(entry.kind).push(entry);
    }
    const order=['扫描异常','新增发放字段','新增发奖调用','发奖逻辑变动','新增或变化的线索','未覆盖字段','直接发奖待核','发奖字段待核','间接发奖待核','奖励包缺有效入口','未关联物品的字段'];
    const priority=k=>order.includes(k)?order.indexOf(k):order.length;
    const entries=[...groups].sort(([a],[b])=>priority(a)-priority(b)).map(([kind,lines])=>{
      const changed=kind==='扫描异常'||lines.some(x=>c.changes?.includes(x));
      return '<details class="trace-group" '+(changed?'open':'')+'><summary>'+esc(kind)+' · '+lines.length+'</summary>'+
        lines.map(x=>{
          const ids=arr(x.ids), label=x.key.includes('#')&&x.key.includes('.go#')&&x.at?x.at:x.key;
          const button=ids.length?'<button class="btn btn-xs" type="button" data-trace="'+(traceChoices.push(x)-1)+'">'+ids.length+' 件</button>':'';
          return '<div>'+button+esc(label)+(x.count>1?' ×'+x.count:'')+(x.at&&x.at!==label?'<small>'+esc(x.at)+'</small>':'')+'</div>';
        }).join('')+'</details>';
    }).join('');
    return '<div class="trace-summary"><strong>途径扫描</strong>　'+c.tables+' 张表 · '+c.files+' 个本地服务端文件 · '+Object.keys(c.calls).length+' 处发奖调用'+
      '<div>'+Object.entries(c.byKind).map(([k,n])=>esc(k)+' '+n).join('　')+'</div>'+
      '<button type="button" class="btn btn-xs" data-trace="missing">无实际入口 '+DATA.filter(noEntry).length+'</button> '+
      '<button type="button" class="btn btn-xs" data-trace="candidate">含发放引用 '+DATA.filter(traceGroups.candidate[1]).length+'</button></div>'+entries;
  }
  function showTrace(key){
    const select=$('#traceFilter'), entry=traceChoices[key];
    $('#resetFilters').click();
    if(entry){
      traceIds=new Set(entry.ids);
      select.querySelector('option[value="specific"]')?.remove();
      select.add(new Option(entry.key+' · '+traceIds.size,'specific'));
      select.value='specific';
    }else select.value=key;
    $('#issuePanel').open=false;offset.check=0;renderCheck();
  }
  /* 两页共享途径字典和检索别名，筛选值始终使用各自表格的展示名称。 */
  const routeCodes=new Map();
  function indexRoutes(){
    routeCodes.clear();
    const add=(label,id)=>{
      if(!label||!/^\d+$/.test(id)||String(id)==='999')return;
      if(!routeCodes.has(label))routeCodes.set(label,new Set());
      routeCodes.get(label).add(String(id));
    };
    for(const [id,label] of Object.entries(model.dictionary))add(label,id);
    for(const [label,id] of Object.entries(model.summary.companionRouteIds||{}))add(label,id);
    for(const r of DATA){
      r.actual.forEach((label,i)=>add(label,r.actualKeys[i]));
      r.ways.forEach((label,i)=>add(label,r.currentIds[i]));
    }
    add('创角补发','241');
  }
  const routeAlias=label=>routeCodes.get(label)?.has('155')?'城市商店':'';
  const codes=label=>[routeAlias(label),...(routeCodes.get(label)||[])].filter(Boolean).join(' · ');
  const productHtml=row=>row.cityProducts?.length?
    '<small class="df-product">城市商店 · '+esc(row.cityProducts.join('、'))+'</small>':'';
  const checkWays=r=>shown(r).map(w=>w==='创角时选择'&&isBalance(r)?'创角补发':w);
  const orEmpty=(items,empty)=>items?.length?items:[empty];
  const configWays=(r,ways)=>r.assetType?['不适用']:orEmpty(ways,'未配置');
  const hold=r=>r.status==='待核查'||r.status===waitingStatus;
  const usageValues=r=>!r.assetType?['不适用']:r.usage?r.usage.split(' · '):['未设置额外条件'];
  function difference(r,key){
    if(r.assetType)return ['不适用'];
    if(hold(r))return ['保留原值'];
    if(r.repeated.length)return ['重复编号'];
    return orEmpty(diffWays(r,r.ways)[key],key==='miss'?'无缺少':'无多余');
  }
  function reasonValues(r){
    const reasons=[r.reviewWarning,...r.blockers].filter(Boolean);
    return reasons.length?reasons:[traceReason(r)||r.reason||'无原因'];
  }
  function reviewValues(r){
    const rv=reviews[r.id];
    if(!rv)return ['未记录'];
    if(r.textRule?.displayOnly)return ['历史记录'];
    const values=[rv.verdict||'已记录'];
    if(r.reviewWarning)values.push('预警');
    else if(r.status==='待核查'&&rv.verdict!=='待核查')values.push('待核');
    if(rv.note)values.push('有备注');
    return values;
  }
  const routeField=(key,label,read,more=false)=>({key,label,read,more,route:true,multi:true});
  const checkSearch=window.mountResourceSearch($('#kw'));
  const boardSearch=window.mountResourceSearch($('#boardKw'));
  const rerenderCheck=()=>{offset.check=0;renderCheck()};
  const rerenderBoard=()=>{offset.board=0;renderBoard()};
  function checkTags(){
    const tags=[];
    const tag=(title,remove)=>tags.push([title,()=>{remove();rerenderCheck()}]);
    if(state.kw.trim())tag(checkSearch.label()+' · '+state.kw,()=>{state.kw=$('#kw').value=''});
    if(state.status!=='all')tag('投放状态 · '+state.status,()=>{state.status='all'});
    if(state.gap!=='all')tag('配置差异 · '+$('#gapFilter').selectedOptions[0].textContent,()=>{state.gap=$('#gapFilter').value='all'});
    if(state.onlyReviewed)tag('已人工核查',()=>{state.onlyReviewed=$('#onlyReviewed').checked=false});
    const kind=$('#companionKind'),trace=$('#traceFilter');
    if(kind.value)tag('萌友 · '+kind.value,()=>{state.companionState=kind.value=''});
    if(kind.value&&state.companionState)tag('萌友状态 · '+state.companionState,()=>{state.companionState=''});
    if(trace.value)tag('引用反查 · '+trace.selectedOptions[0].textContent,()=>{trace.value=''});
    return tags;
  }
  function boardTags(){
    const tags=[];
    const tag=(title,remove)=>tags.push([title,()=>{remove();rerenderBoard()}]);
    if(state.boardKw.trim())tag(boardSearch.label()+' · '+state.boardKw,()=>{state.boardKw=$('#boardKw').value=''});
    if(state.boardState!=='all')tag('配置状态 · '+state.boardState,()=>{state.boardState=$('#boardState').value='all'});
    if(state.drill)tag('定位 · '+state.drill.value,()=>{state.drill=null});
    return tags;
  }
  const checkFilters=window.mountDeliveryFilters({
    root:$('[data-page="check"]'),rows:filtered,change:rerenderCheck,tags:checkTags,codes,routeAlias,
    fields:[
      {key:'type',label:'类型',read:r=>[r.type]},
      routeField('actual','实际途径',r=>orEmpty(checkWays(r),'无实际途径')),
      routeField('ways','当前配置途径',r=>configWays(r,r.ways)),
      {key:'delivery',label:'三方核查',read:comparison,multi:true},
      {key:'action',label:'建议',read:r=>[r.action]},
      {key:'sheet',label:'分表',read:r=>[r.sheet]},
      {key:'reason',label:'原因',read:reasonValues,more:true},
      {key:'review',label:'人工记录',read:reviewValues,more:true},
      routeField('manualWays','人工指定途径',r=>orEmpty(reviews[r.id]?.ways,'未指定'),true),
      routeField('miss','缺少',r=>difference(r,'miss'),true),
      routeField('extra','多余/错配',r=>difference(r,'extra'),true),
      {key:'plan',label:'投放计划',read:r=>[r.plan||'无计划'],more:true},
      {key:'plannedTags',label:'管理表标签',read:r=>orEmpty(deliveryOf(r)?.plannedTags,r.assetType?'不适用':deliveryOf(r)?'无标签':'需全量刷新'),multi:true,more:true},
      {key:'usage',label:'使用条件',read:usageValues,more:true,multi:true}
    ]
  });
  const boardFilters=window.mountDeliveryFilters({
    root:$('[data-page="board"]'),rows:boardFiltered,change:rerenderBoard,tags:boardTags,codes,routeAlias,
    fields:[
      {key:'type',label:'类型',read:x=>[x.r.type]},
      routeField('actual','投放途径',x=>orEmpty(shown(x.it),'无投放途径')),
      routeField('ways','同步时配置',x=>configWays(x.it,x.r.ways)),
      routeField('miss','缺少',x=>x.it.assetType?['不适用']:orEmpty(x.miss,'无缺少'),true),
      routeField('extra','多余/错配',x=>x.it.assetType?['不适用']:orEmpty(x.extra,'无多余'),true),
      {key:'plan',label:'同步时计划',read:x=>[x.r.plan||'无计划'],more:true},
      {key:'usage',label:'使用条件',read:x=>usageValues(x.it),more:true,multi:true}
    ]
  });
  function gapMatches(r){
    switch(state.gap){
      case 'all':return true;
      case 'newText':return !!r.newWays?.length;
      case 'asset':return !!r.assetType;
      case 'hold':return !r.assetType&&hold(r);
      case 'repeat':return !r.assetType&&!hold(r)&&!!r.repeated.length;
    }
    if(r.assetType||hold(r))return false;
    return ['待清空','待补充','待修正'].includes(r.state)===(state.gap==='gap');
  }
  function filtered(skip) {
    var kw = state.kw.trim().toLowerCase();
    const kind=$('#companionKind').value;
    const results=DATA.filter(function (r) {
      if(!traceMatches(r))return false;
      if (kind && (!r.companionStates?.[kind] || (state.companionState&&r.companionStates[kind]!==state.companionState)))return false;
      if (state.status !== 'all' && r.status !== state.status) { return false; }
      if (state.onlyReviewed && !reviews[r.id]) { return false; }
      if(!gapMatches(r)||!checkFilters.matches(r,skip))return false;
      return !kw||checkSearch.matches(r,kw,()=>[
        r.id,r.name,r.type,r.reason,r.plan,r.sheet,r.usage,r.assetNote,r.reviewWarning,
        ...arr(r.delivery?.plannedTags),...arr(r.delivery?.plannedIds),...arr(r.delivery?.differences),...arr(r.delivery?.pending),...arr(r.delivery?.routes).map(routeLine),
        r.assetType?r.evidence.map(p=>p.path).join(' '):'',companionText(r),refText(r),traceReason(r),
        isBalance(r)?'创角补发':'',...r.currentIds,...r.actualKeys.filter((key,j)=>!recordOnly(r,r.actual[j])),
        ...arr(r.textRule?.notes),...arr(r.textRule?.ids),
        ...r.blockers,...arr(reviews[r.id]?.ways),reviews[r.id]?.note,...arr(r.newWays).map(p=>p.label),
        ...r.actual,...r.ways,...shown(r).map(routeAlias),...arr(r.cityProducts)
      ].join(' '));
    });
    return exactFirst(results,kw,r=>r);
  }
  function exactFirst(results,kw,getRow){
    if(!/^\d+$/.test(kw))return results;
    const matches=r=>getRow(r).assetId===kw||getRow(r).id===kw;
    return results.sort((a,b)=>Number(matches(b))-Number(matches(a)));
  }

  function renderStats() {
    var counts = { all: DATA.length, gap: 0, reviewed: 0 };
    STATUS.forEach(function (s) { counts[s] = 0; });
    DATA.forEach(function (r) {
      counts[r.status] = (counts[r.status] || 0) + 1;
      if (['待清空','待补充','待修正'].includes(r.state)) { counts.gap++; }
      if (reviews[r.id]) { counts.reviewed++; }
    });
    var defs = [
      { k: 'all', label: '资源总数', on: state.status === 'all' && state.gap === 'all' && !state.onlyReviewed },
      { k: '已投放', label: '已投放', on: state.status === '已投放' },
      { k: '未投放', label: '未投放', on: state.status === '未投放' },
      { k: waitingStatus, label: waitingStatus, on: state.status === waitingStatus },
      { k: '待核查', label: '待核查', on: state.status === '待核查' },
      { k: 'gap', label: '配置有差异', on: state.gap === 'gap' },
      { k: 'reviewed', label: '已人工核查', on: state.onlyReviewed }
    ];
    $('#statRow').innerHTML = defs.map(function (d) {
      return '<button type="button" class="stat' + (d.on ? ' on' : '') + '" data-k="' + d.k + '">' +
        '<span class="n">' + (counts[d.k] || 0) + '</span><span class="k">' + d.label + '</span></button>';
    }).join('');
  }

  function reviewCell(r) {
    var rv = reviews[r.id];
    if (!rv) { return '<span class="dash">未记录</span>'; }
    if(r.textRule?.displayOnly)return '<div class="mark"><span class="pill p-mute">历史记录</span> <em>107 已合并</em><br><em>'+esc(time(rv.at))+'</em></div>';
    if(r.status===waitingStatus)return '<div class="mark assigned">'+esc(arr(rv.ways).join('、'))+'</div>';
    const conflict=r.status==='待核查'&&rv.verdict!=='待核查';
    var cls = { '投放': 'p-ok', '不投放': 'p-bad', '待核查': 'p-warn' }[rv.verdict] || 'p-mute';
    return '<div class="mark"><span class="pill ' + cls + '">' + esc(rv.verdict) + '</span>' +
      (r.reviewWarning?' <span class="pill p-warn" title="'+esc(r.reviewWarning)+'">预警</span>':conflict?' <span class="p-warn">待核</span>':'') +
      (rv.ways?.length?' <em>'+esc(rv.ways.join('、'))+'</em>':'') +
      '<br><em>' + esc(time(rv.at)) + '</em></div>';
  }

  function renderCheck() {
    $('#statusFilter').value=state.status;
    checkFilters.paint();
    companionPanel();
    var results=filtered(),rows=paged(results,'check');
    configUI?.update(results.filter(r=>!r.assetType).length);
    var html = rows.map(function (r) {
      var d = diffWays(r, r.ways);
      var gap = d.miss.length || d.extra.length
        ? '<div class="ways">' + d.miss.map(w=>gapTag(r,w)).join('') +
          d.extra.map(function (w) { return '<span class="way way-extra">' + esc(w) + '</span>'; }).join('') + '</div>'
        : '<span class="pill p-ok">一致</span>';
      if(r.repeated.length)gap='<span class="pill p-warn">重复编号</span>';
      if (r.status==='待核查'||r.status===waitingStatus) gap='<span class="dash">保留原值</span>'+arr(r.newWays).map(suggestedTag).join('');
      if(r.assetType)gap='<span class="dash" title="这类资产没有 CollectWays 字段">不适用</span>';
      if(r.cycle?.hold)gap='<span class="dash">保留原值</span>';
      const cycleLink=r.cycle?'<button type="button" class="cycleRisk" data-level="'+esc(r.cycle.level)+'" data-cycle="'+esc(r.cycle.id)+'" title="'+esc(r.cycle.title)+'">'+esc(r.cycle.label)+' ↗</button>':'';
      var tr = '<tr data-row="' + esc(r.id) + '"' + (state.sel[r.id] ? ' class="sel"' : '') + '>' +
        '<td class="col-chk"><input type="checkbox" aria-label="选择' + esc(r.name) + '" data-sel="' + esc(r.id) + '"' + (state.sel[r.id] ? ' checked' : '') + '></td>' +
        '<td class="col-id only-manage">' + esc(r.id) + '</td>' +
        '<td class="nm">' + esc(r.name) + productHtml(r) + '<small class="itemKey">' + esc(r.id) + '</small>'+cycleLink+'</td>' +
        '<td>' + esc(r.type) + (r.usage?'<br><small class="dash" title="'+esc(r.usage)+'">'+esc(r.usage.split(' · ')[0])+(r.usage.includes(' · ')?' · 有条件':'')+'</small>':'') + '</td>' +
        '<td>' + actualCell(r) + idLine(deliveryOf(r)?.actualIds) + '</td>' +
        '<td>' + (r.assetType?'<span class="dash">不适用</span>':waysHtml(r.ways)+idLine(deliveryOf(r)?.configuredIds)) + '</td>' +
        deliveryCells(r) +
        '<td>' + (r.cycle?.hold?'<span class="pill p-warn" title="原核查记录保留，当前存在尚未消除的冲突">原核查 · '+esc(r.status)+'</span>':statusPill(r.status)) + '</td>' +
        '<td>'+gap+'</td><td><span class="action">'+esc(r.action)+'</span></td>' +
        '<td class="rsn reason-col">' + (r.reviewWarning?'<span class="p-warn">'+esc(r.reviewWarning)+'</span>'+esc(r.blockers.length?' · '+r.blockers.join('、'):''):esc(r.blockers.join('、')||traceReason(r)||r.reason)) + '</td>' +
        '<td>' + reviewCell(r) + '</td>' +
        '<td class="col-act">' +
          '<button type="button" class="btn btn-xs" data-act="open" data-id="' + esc(r.id) + '">核查</button> ' +
          '<button type="button" class="btn btn-xs" data-act="toggle" data-id="' + esc(r.id) + '">' + (state.open[r.id] ? '收起' : '明细') + '</button>' +
        '</td></tr>';
      if (state.open[r.id]) {
        var rv = reviews[r.id], synced=board.items.find(it=>it.id===r.id);
        const origin=r.assetType?r.sheet+'.Config 第 '+r.row+' 行':r.sheet+' 第 '+r.row+' 行 · CollectWays '+(r.currentIds.join(';')||'空');
        tr += '<tr class="detailrow"><td colspan="14"><div class="detail">' + deliveryDetail(r) + companionDetail(r) +
          '<details class="proof" '+(r.companion?'':'open')+'><summary>证据 · '+esc(r.id)+' · '+esc(origin)+'</summary><p>' + esc([origin,r.reason,...(r.inventory?['默认存放 · '+r.inventory.name+' · DefaultInventory '+(r.inventory.id||'空')]:[]),...(r.upstreamIds?.length?['一级来源 ID · '+r.upstreamIds.join('、')]:[]),...r.evidence.map(x=>x.path),...r.hints.map(x=>'线索 · '+x),...r.excluded.map(x=>'排除 · '+x)].join('\n')) + '</p></details>' +
          (r.references?'<details class="proof trace-proof"><summary>引用反查 · '+r.references.length+' 个字段</summary><p>'+esc(refText(r)||'无引用')+'</p></details>':'')+
          (r.assetType?'<div><h4>使用条件</h4><p>'+esc(r.usage||'未设置额外条件')+'</p>'+(r.usageRule?'<details><summary>原始条件</summary><p>'+esc(r.usageRule)+'</p></details>':'')+'</div><div><h4>配置备注</h4><p>'+esc(r.assetNote||'—')+'</p></div>':
          '<div><h4>建议配置</h4><p>'+esc(r.recommendedIds===null?'保留原值':(r.recommendedIds.map(i=>(model.dictionary[i]||r.newWays?.find(p=>p.id===i)?.label||r.actual[r.actualKeys.indexOf(i)]||'')+' '+i).join('、')||'留空'))+'</p>'+arr(r.newWays).map(suggestedTag).join('')+'</div>'+
          '<div><h4>投放计划</h4><p>' + esc(r.plan) + '</p></div>') +
          '<div><h4>上次同步实际途径</h4><p>' + (synced ? esc(shown(synced).join('、'))+' · '+esc(synced.state) : '无记录') + '</p></div>' +
          '<div><h4>人工记录</h4><p>' + (rv ? esc(rv.author)+' · '+esc(rv.verdict) +
            (rv.ways && rv.ways.length ? '｜指定途径：' + esc(rv.ways.join('、')) : '') +
            (rv.note ? '｜备注：' + esc(rv.note) : '') + '｜' + esc(time(rv.at)) : '暂无') + '</p></div>' +
          '</div></td></tr>';
      }
      return tr;
    }).join('');
    $('#checkBody').innerHTML = html;
    $('#checkEmpty').hidden = rows.length > 0;
    $('#rowCount').textContent = '匹配 ' + results.length + ' / ' + DATA.length + ' 项';
    var ids = results.map(function (r) { return r.id; });
    var selNum = ids.filter(function (id) { return state.sel[id]; }).length;
    $('#selAll').checked = ids.length > 0 && selNum === ids.length;
    $('#selAll').indeterminate = selNum>0 && selNum<ids.length;
    var total = Object.keys(state.sel).filter(function (k) { return state.sel[k]; }).length;
    $('#selCount').textContent = total;
    $('#outsideFilter').hidden=total<=selNum;
    $('#outsideFilter').textContent='含筛选范围外 '+(total-selNum)+' 项';
    $('#bulkBar').classList.toggle('on', total > 0);
    $('#bulkActual').hidden=!total||!selectedIds().some(id=>pendingReview(byId[id]));
    renderStats();
    const detached=Object.keys(reviews).filter(id=>!byId[id]).length;
    $('#tabMeta').textContent = '核查 ' + DATA.length + ' 项 · 人工记录 ' +
      Object.keys(reviews).length + ' 条'+(detached?'（'+detached+' 条未匹配）':'')+' · 看板 ' + board.items.length + ' 项';
  }

  /* ================= 页签二：投放看板 ================= */
  function boardRows() {
    return board.items.map(function (it) {
      var r = byId[it.id] || { id:it.id, name: it.id, type: '未知', ways: [], plan: '' };
      r=Object.assign({},r,{name:it.name||r.name,type:it.type||r.type,plan:it.plan??r.plan,ways:it.config||r.ways});
      var d = diffWays(it, it.configSources||r.ways);
      return { it: it, r: r, miss: d.miss, extra: d.extra, state: it.state || calcState(d) };
    });
  }
  function boardFiltered(skip,all=boardRows()) {
    var kw = state.boardKw.trim().toLowerCase();
    const results=all.filter(function (x) {
      if (state.boardState !== 'all' && x.state !== state.boardState) { return false; }
      if (state.drill) {
        if (state.drill.kind === 'type' && x.r.type !== state.drill.value) { return false; }
        if (state.drill.kind === 'way' && shown(x.it).indexOf(state.drill.value) < 0) { return false; }
      }
      if(!boardFilters.matches(x,skip))return false;
      return !kw||boardSearch.matches(x.r,kw,()=>[
        x.it.id,x.r.name,x.r.type,x.it.usage,companionText(x.it),x.r.plan,
        ...arr(x.it.ways),...arr(x.r.ways),...shown(x.it),...shown(x.it).map(routeAlias),...arr(x.it.cityProducts)
      ].join(' '));
    });
    return exactFirst(results,kw,x=>x.it);
  }

  function renderBoard() {
    boardFilters.paint();
    var all=boardRows(),rows=boardFiltered(undefined,all);
    configUI?.updateBoard(rows.filter(x=>!x.it.assetType).length);
    var cnt = { '已完成': 0, '待补充': 0, '待修正': 0 };
    all.forEach(function (x) { cnt[x.state] = (cnt[x.state] || 0) + 1; });
    var defs = [
      { k: 'all', label: '已同步资源', n: all.length },
      { k: '已完成', label: '已完成', n: cnt['已完成'] },
      { k: '待补充', label: '待补充', n: cnt['待补充'] },
      { k: '待修正', label: '待修正', n: cnt['待修正'] }
    ];
    if(cnt['仅记录'])defs.push({k:'仅记录',label:'仅记录',n:cnt['仅记录']});
    $('#boardStat').innerHTML = defs.map(function (d) {
      var on = d.k === 'all' ? state.boardState === 'all' : state.boardState === d.k;
      return '<button type="button" class="stat' + (on ? ' on' : '') + '" data-bk="' + d.k + '">' +
        '<span class="n">' + d.n + '</span><span class="k">' + d.label + '</span></button>';
    }).join('');

    $('#pageBoard').hidden=state.sub!=='detail';
    $('#boardBody').innerHTML = paged(rows,'board').map(function (x) {
      return '<tr>' +
        '<td class="col-id only-manage">' + esc(x.it.id) + '</td>' +
        '<td class="nm">' + esc(x.r.name) + productHtml(x.it) + '<small class="itemKey">' + esc(x.it.id) + '</small></td>' +
        '<td>' + esc(x.r.type) + '</td>' +
        '<td>' + actualCell(x.it,true) + (x.it.usage?'<details class="proof"><summary>使用条件</summary>'+esc(x.it.usage)+'</details>':'') + '</td>' +
        '<td>' + (x.it.assetType?'<span class="dash">不适用</span>':waysHtml(x.r.ways)) + '</td>' +
        '<td>' + (x.miss.length ? waysHtml(x.miss, 'way-miss') : '<span class="dash">—</span>') + '</td>' +
        '<td>' + (x.extra.length ? waysHtml(x.extra, 'way-extra') : '<span class="dash">—</span>') + '</td>' +
        '<td>' + statePill(x.state) + '</td>' +
        '<td class="rsn">' + esc(x.r.plan) + '</td></tr>';
    }).join('');
    $('#boardEmpty').hidden = rows.length > 0;

    // 按类型
    var tmap = {};
    rows.forEach(function (x) {
      var t = tmap[x.r.type] || (tmap[x.r.type] = { n: 0, '已完成': 0, '待补充': 0, '待修正': 0, '仅记录':0, ways: {} });
      t.n++; t[x.state]++;
      shown(x.it).forEach(function (w) { t.ways[w] = 1; });
    });
    $('#typeBody').innerHTML = Object.keys(tmap).map(function (k) {
      var t = tmap[k];
      return '<tr><td class="nm">' + esc(k) + (t['仅记录']?' <small class="dash">仅记录 '+t['仅记录']+'</small>':'') + '</td><td>' + t.n + '</td><td>' + t['已完成'] + '</td>' +
        '<td>' + t['待补充'] + '</td><td>' + t['待修正'] + '</td><td>' + Object.keys(t.ways).length + '</td>' +
        '<td class="col-act"><button type="button" class="link" data-drill="type" data-v="' + esc(k) + '">查看明细</button></td></tr>';
    }).join('');

    // 按途径
    var wmap = {};
    rows.forEach(function (x) {
      shown(x.it).forEach(function (w) {
        var o = wmap[w] || (wmap[w] = { n: 0, cfg: 0, only: 0, types: {} });
        o.n++; o.types[x.r.type] = 1;
        if(recordOnly(x.it,w))return;
        const routeId=model.summary.companionRouteIds?.[w]||'131';
        const broad=arr(x.it.companion).some(c=>c.kind===w)?(model.dictionary[routeId]||w):w;
        if (arr(x.it.configSources||x.r.ways).indexOf(broad) >= 0) { o.cfg++; } else { o.only++; }
      });
    });
    $('#wayBody').innerHTML = Object.keys(wmap).map(function (w) {
      var o = wmap[w];
      const coverage=!(o.cfg+o.only)?'<td>—</td><td>—</td>':
        '<td>'+o.cfg+'</td><td>'+(o.only?'<span class="pill p-warn">'+o.only+'</span>':0)+'</td>';
      const recorded=o.n-o.cfg-o.only;
      const detail=recorded?'<span class="dash">仅记录 '+recorded+'　</span>':'';
      return '<tr><td class="nm">' + esc(w) + '</td><td>' + o.n + '</td>' + coverage +
        '<td>' + esc(Object.keys(o.types).join('、')) + '</td>' +
        '<td class="col-act">'+detail+'<button type="button" class="link" data-drill="way" data-v="' + esc(w) + '">查看明细</button></td></tr>';
    }).join('');

    $('#boardCount').textContent = '当前 ' + rows.length + ' / ' + all.length + ' 件 · ' + Object.keys(wmap).length + ' 条途径' + (state.drill ? ' · ' + state.drill.value : '');
    $('#boardClear').hidden = !state.drill;
    $('#syncMeta').textContent = board.at?'最近同步 '+time(board.at):'尚未同步';
    showSyncDiff();
    $('#boardEmpty').hidden=rows.length>0;
    $('#boardEmpty').textContent=all.length?'暂无匹配资源':'尚未同步';
    $('#syncLog').innerHTML = arr(board.log).slice(-8).reverse().map(function (l) {
      return '<li>' + esc(l) + '</li>';
    }).join('');
  }

  function syncTargets() {
    return DATA.filter(function (r) { return r.eligible && r.status === '已投放' && arr(r.actual).length; });
  }
  function planSync() {
    var cur = {};
    board.items.forEach(function (it) { cur[it.id] = it; });
    var add = [], chg = [], rm = [], keep = {};
    syncTargets().forEach(function (r) {
      keep[r.id] = 1;
      var old = cur[r.id];
      if (!old) { add.push(r); }
      else if (old.usage!==r.usage || JSON.stringify(old.cityProducts)!==JSON.stringify(r.cityProducts) || JSON.stringify(snapshot(old))!==JSON.stringify(snapshot(r)) || old.name!==r.name || old.type!==r.type || old.plan!==r.plan || old.ways.join('|') !== r.actual.join('|') || old.state!==r.state || (old.config||[]).join('|')!==r.ways.join('|')) { chg.push({ r: r, old: old.ways, before:old }); }
    });
    board.items.forEach(function (it) {
      if (!keep[it.id]) { rm.push(it); }
    });
    return { add: add, chg: chg, rm: rm, total: Object.keys(keep).length };
  }
  function showSyncDiff() {
    var p = planSync();
    var box = function (title, items) {
      return '<div class="diffbox"><h5>' + title + '（' + items.length + '）</h5>' +
        (items.length ? '<ul>' + items.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ul>' : '<ul><li>无</li></ul>') + '</div>';
    };
    $('#syncDiff').innerHTML = '<div class="diffgrid">' +
      box('新增', p.add.map(function (r) { return esc(r.name)+' · '+esc(r.id)+' · '+esc(shown(r).join('、')); })) +
      box('变更', p.chg.map(function (c) { var ways=shown(c.before).join('、')!==shown(c.r).join('、');
        if(!ways&&JSON.stringify(c.before.cityProducts)!==JSON.stringify(c.r.cityProducts))return esc(c.r.name)+' · '+esc(c.r.id)+' · 城市商店商品名变更';
        if(!ways&&(c.before.usage!==c.r.usage||JSON.stringify(snapshot(c.before))!==JSON.stringify(snapshot(c.r))))return esc(c.r.name)+' · '+esc(c.r.id)+' · 萌友或条件变更';
        if(!ways&&c.before.plan!==c.r.plan&&JSON.stringify(c.before.config||[])===JSON.stringify(c.r.ways))
          return esc(c.r.name)+' · '+esc(c.r.id)+' · 投放计划 '+esc(c.before.plan||'空')+' → '+esc(c.r.plan||'空');
        var a=ways?shown(c.before):(c.before.config||[]), b=ways?shown(c.r):c.r.ways;
        return esc(c.r.name)+' · '+esc(c.r.id)+(ways?' · 途径 ':' · 配置 ')+esc(a.join('、')||'空')+' → '+esc(b.join('、')||'空'); })) +
      box('移出', p.rm.map(function (it) { return esc((byId[it.id] || {}).name || it.id) + ' · '+esc(it.id)+' · ' + esc(byId[it.id]?.status||'已移出'); })) + '</div>';
    const pending=p.add.length+p.chg.length+p.rm.length;
    $('#diffSummary').textContent=pending?'待同步　新增 '+p.add.length+'　变更 '+p.chg.length+'　移出 '+p.rm.length:'已是最新';
    $('#changes').hidden=!pending;
    $('#syncBtn').disabled=!pending||!!model.historical||model.archiveOnly||busy;
  }
  async function doSync() {
    const p=planSync();
    try {await mutate('sync',{});$('#changes').open=false;state.drill=null;renderBoard();
      toast('已同步　新增 '+p.add.length+' · 变更 '+p.chg.length+' · 移出 '+p.rm.length);
    } catch(e){warn(e.message)}
  }
  /* ================= 人工核查抽屉 ================= */
  let autoVerdict=false,notesChanged=false;
  const wayPicker=window.mountWayPicker({onChoose:()=>{
    if(autoVerdict&&currentVerdict()==='待核查')setVerdict('投放');
  }});
  $('#dwNote').addEventListener('input',()=>{notesChanged=true});
  let actualRevision=null;
  const pendingReview = r=>r&&(r.status==='待核查'||r.action==='待核查'||r.canApplyActual);
  const stoppedReview = id=>reviews[id]?.verdict==='不投放';
  const chosenActual = ()=>$all('#dwActualList input:checked').map(el=>el.value);
  function updateActualCount(){
    if(!actualRevision)return;
    const n=chosenActual().length;
    $('#dwActualCount').textContent='应用 '+n+' 件 · 跳过 '+(drawerTargets.length-n)+' 件';
    $('#dwSave').disabled=busy||!n;
    $('#dwSave').textContent='确认应用（'+n+'）';
  }
  function showActual(){
    actualRevision=model.revision;
    $('#dwRegular').hidden=true;
    $('#dwActualPreview').hidden=false;
    $('#dwRevoke').hidden=true;
    $('#drawerTitle').textContent='批量应用实际途径';
    $('#rebase').textContent='重新预览';
    const eligible=[],skipped=[];
    for(const id of drawerTargets){
      const r=byId[id],old=reviews[id];
      if(!r.canApplyActual){
        const why=!pendingReview(r)?'非待核查':!r.actual.length?'无实际途径':'请刷新核查页';
        skipped.push('<div>'+esc(r.name)+' · '+esc(id)+' · '+why+'</div>');
        continue;
      }
      const stopped=stoppedReview(id);
      const previous=old?[old.verdict,...arr(old.ways)].join(' · '):'';
      const actual=shown(r).join('、');
      eligible.push('<label class="actual-row"><input type="checkbox" value="'+esc(id)+'" '+(stopped?'':'checked')+'>'+
        '<span><b>'+esc(r.name)+'</b> <small>'+esc(id)+'</small>'+
        (previous?'<span class="'+(stopped?'actual-stop':'')+'">人工 · '+esc(previous)+(stopped?' → 投放':'')+'</span>':'')+
        '<span>当前 · '+esc(r.ways.join('、')||'空')+'</span>'+
        '<strong>实际 · '+esc(actual)+'</strong>'+
        (r.textRule?.notes?.length?'<span>'+esc(r.textRule.notes.join(' · '))+'</span>':
          r.recordOnlyWays?.length?'<span>仅记录 · '+esc(r.recordOnlyWays.join('、'))+'</span>':'')+
        (stopped?'<span>'+esc(r.reason)+'</span>':'')+'</span></label>');
    }
    $('#dwActualList').innerHTML=eligible.join('');
    $('#dwActualSkip').innerHTML=skipped.length?'<details '+(eligible.length?'':'open')+'><summary>不可应用 · '+skipped.length+' 件</summary>'+skipped.join('')+'</details>':'';
    updateActualCount();
    $('#drawer .drawer-b').scrollTop=0;
  }
  $('#dwActualList').addEventListener('change',updateActualCount);
  $('#dwUseActual').onclick=showActual;
  function openDrawer(ids, verdict, actual=false) {
    drawerTargets = ids.filter(function (id) { return byId[id]; });
    if (!drawerTargets.length) { return; }
    actualRevision=null;
    $('#dwRegular').hidden=false;
    $('#dwActualPreview').hidden=true;
    $('#dwRevoke').hidden=false;
    $('#dwSave').textContent='保存人工记录';
    $('#dwSave').disabled=busy;
    $('#rebase').textContent='重读并保留草稿';
    $('#dwUseActual').hidden=!drawerTargets.some(id=>pendingReview(byId[id]));
    var single = drawerTargets.length === 1 ? byId[drawerTargets[0]] : null;
    $('#drawerTitle').textContent = single ? '人工核查 · ' + single.name : '批量人工核查（' + drawerTargets.length + ' 项）';
    $('#drawerTarget').innerHTML = drawerTargets.map(function (id) {
      var r = byId[id];
      return '<div>' + esc(r.name) + '　<span class="dash">' + esc(r.type) + '</span>　' +
        esc(r.status) + '　实际：' + esc(shown(r).join('、') || '—') + '</div>';
    }).join('');
    var rv = single ? reviews[single.id] : null;
    autoVerdict=!verdict&&!rv;
    setVerdict(verdict || (rv && rv.verdict) || '待核查');
    const previous=drawerTargets.map(id=>arr(reviews[id]?.ways));
    const shared=previous.every(ws=>JSON.stringify(ws)===JSON.stringify(previous[0]));
    const initial=single?(rv?arr(rv.ways):shown(single)):shared?previous[0]:[];
    wayPicker.reset(model.reviewWays,initial,drawerTargets.flatMap(id=>[
      ...arr(reviews[id]?.ways),...shown(byId[id]),...arr(byId[id].ways)
    ]),!shared);
    notesChanged=false;
    $('#dwNote').value=rv?.note||'';
    $('#dwNote').placeholder=single?'核查依据、后续动作':'留空保留各项备注';
    $('#rebase').hidden=true;
    $('#drawer .drawer-b').scrollTop=0;
    $('#drawer').hidden = false; $('#mask').hidden = false;
    $('#dwError').hidden=true;
    if(actual)showActual();
    $('#drawerClose').focus({preventScroll:true});
  }
  function setVerdict(v) {
    $('#wayPicker').hidden=v==='不投放';
    $all('#dwVerdict button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === v); });
  }
  function currentVerdict() {
    var on = $('#dwVerdict button.on');
    return on ? on.dataset.v : '待核查';
  }
  function closeDrawer() { actualRevision=null; $('#drawer').hidden = true; $('#mask').hidden = true; drawerTargets = []; }

  function saveReview(){
    if(actualRevision){
      const ids=chosenActual();
      if(ids.length)return writeReview(ids,{mode:'actual',confirmedStops:ids.filter(stoppedReview)},actualRevision);
      return;
    }
    const ways=currentVerdict()==='不投放'?[]:wayPicker.read();
    if(!ways)return;
    const verdict=currentVerdict(),note=$('#dwNote').value.trim();
    const keepNotes=drawerTargets.length>1&&(!notesChanged||!note);
    const keepWays=verdict!=='不投放'&&wayPicker.keepPrevious();
    return writeReview(drawerTargets.slice(),{verdict,ways,note,keepNotes,keepWays});
  }
  function revokeReview(ids){return writeReview(ids,null)}
  async function writeReview(ids,record,revision=model.revision){
    const isActual=record?.mode==='actual',skipped=drawerTargets.length-ids.length;
    try{
      await mutate('review',{ids,record},revision);
      const waiting=ids.filter(id=>byId[id]?.status===waitingStatus).length;
      state.sel={};closeDrawer();renderCheck();
      if(isActual){
        const held=ids.filter(id=>pendingReview(byId[id])).length;
        toast('已应用实际途径 '+ids.length+' 件 · 跳过 '+skipped+' 件'+(held?' · 仍待核查 '+held+' 件':''));
        return;
      }
      toast((record?'已保存 ':'已撤回 ')+ids.length+' 条人工记录'+(waiting?' · '+waitingStatus+' '+waiting+' 件':''));
    }catch(e){
      if($('#drawer').hidden)warn(e.message);
      else{$('#dwError').textContent=e.message;$('#dwError').hidden=false;$('#rebase').hidden=false}
    }
  }
  function selectedIds() {
    return Object.keys(state.sel).filter(function (k) { return state.sel[k]; });
  }

  /* ================= 壳层交互 ================= */
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    $all('[data-theme-set]').forEach(function (b) { b.classList.toggle('on', b.dataset.themeSet === t); });
    ui.theme = t; save(K_UI, ui);
  }
  function showCycles(id){
    const frame=$('#cycleFrame'),notice=$('#cycleNotice'),z=model.cycles;
    const problem=z?.error||(!z?.stamp?'此版本尚未核查资源循环，请返回当前版本。':'');
    notice.hidden=!problem;notice.textContent=problem+(z?.previous?' 上次成功时间 '+new Date(z.previous).toLocaleString():'');
    frame.hidden=!!problem;
    if(problem){frame.removeAttribute('src');return}
    if(frame.dataset.stamp!==z.stamp||id||!frame.getAttribute('src')){
      frame.dataset.stamp=z.stamp;
      frame.src='./cycles/index.html?'+targetParams(target)+'&v='+encodeURIComponent(z.stamp)+(id?'&id='+encodeURIComponent(id):'');
    }
  }
  window.addEventListener('message',async ev=>{
    if(ev.origin!==location.origin||ev.source!==$('#cycleFrame').contentWindow||ev.data?.type!=='cycles:confirmed')return;
    try{await refresh();showCycles(ev.data.id)}catch(e){$('#cycleNotice').hidden=false;$('#cycleNotice').textContent=e.message}
  });
  function setTab(t,cycleId) {
    if(t==='cycles'&&(!model?.cycles||historical))t='check';
    $all('.tab').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === t); });
    $all('.page').forEach(function (p) { p.classList.toggle('on', p.dataset.page === t); });
    ui.tab = t; save(K_UI, ui);
    document.title='资源投放管理 · '+(t==='cycles'?'资源循环':t==='board'?'投放看板':'资源核查');
    if(t==='cycles')showCycles(cycleId);
    $all('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===t)));
    window.scrollTo(0,0);
    if (t === 'board') { renderBoard(); }
  }
  function setSub(s) {
    state.sub = s; ui.sub = s; save(K_UI, ui);
    $all('.subtab').forEach(function (b) { b.classList.toggle('on', b.dataset.sub === s); });
    $all('[data-sub-panel]').forEach(function (p) { p.hidden = p.dataset.subPanel !== s; });
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest('button, input[data-sel], #selAll');
    if (!t) { return; }
    var act = t.dataset ? t.dataset.act : '';

    if (t.dataset && t.dataset.themeSet) { setTheme(t.dataset.themeSet); return; }
    if (t.hasAttribute('data-reward-state')){
      state.companionState=t.dataset.rewardState;offset.check=0;renderCheck();return;
    }
    if (t.hasAttribute('data-trace')){showTrace(t.dataset.trace);return;}
    if (t.id==='exportRows'){exportRows();return;}
    if(t.dataset.cycle){setTab('cycles',t.dataset.cycle);return}
    if (t.classList.contains('tab')) { setTab(t.dataset.tab); return; }
    if (t.classList.contains('subtab')) { state.drill=null;setSub(t.dataset.sub);renderBoard();return; }

    if (t.classList.contains('stat') && t.dataset.k) {
      var k = t.dataset.k;
      if (k === 'all') { state.status = 'all'; state.gap = 'all'; state.onlyReviewed = false; }
      else if (k === 'gap') {
        if(state.status===waitingStatus)state.status='all';
        state.gap = state.gap === 'gap' ? 'all' : 'gap';
      }
      else if(k===waitingStatus){
        state.status=state.status===k?'all':k;state.gap='all';
        checkFilters.set('action','');
        $('#companionKind').value=state.companionState='';
      }
      else if (k === 'reviewed') { state.onlyReviewed = !state.onlyReviewed; }
      else { state.status = state.status === k ? 'all' : k; }
      $('#gapFilter').value = state.gap; $('#onlyReviewed').checked = state.onlyReviewed;
      renderCheck(); return;
    }
    if (t.dataset && t.dataset.bk) {
      state.boardState = t.dataset.bk === 'all' ? 'all' : (state.boardState === t.dataset.bk ? 'all' : t.dataset.bk);
      $('#boardState').value = state.boardState; renderBoard(); return;
    }
    if (t.dataset && t.dataset.drill) {
      state.drill = { kind: t.dataset.drill, value: t.dataset.v };
      setSub('detail'); renderBoard(); return;
    }
    if (t.dataset && t.dataset.v && t.parentNode.id === 'dwVerdict') { autoVerdict=false;setVerdict(t.dataset.v);return; }
    if (t.dataset && t.dataset.bulk) { openDrawer(selectedIds(), t.dataset.bulk); return; }
    if (act === 'open') { openDrawer([t.dataset.id]); return; }
    if (act === 'toggle') { state.open[t.dataset.id] = !state.open[t.dataset.id]; renderCheck(); return; }
    if (t.id === 'selAll') {
      var on = t.checked;
      filtered().forEach(function (r) { state.sel[r.id] = on; });
      renderCheck(); return;
    }
    if (t.dataset && t.dataset.sel) { state.sel[t.dataset.sel] = t.checked; renderCheck(); return; }

    switch (t.id) {
      case 'bulkActual': openDrawer(selectedIds(),'投放',true); break;
      case 'selClear': state.sel = {}; renderCheck(); break;
      case 'bulkRevoke': revokeReview(selectedIds()); break;
      case 'drawerClose': closeDrawer(); break;
      case 'dwSave': saveReview(); break;
      case 'dwRevoke': revokeReview(drawerTargets.slice()); break;
      case 'syncBtn': doSync(); break;
      case 'resetFilters':
        checkFilters.reset();checkSearch.reset();
        $('#traceFilter').value='';state.companionState=$('#companionKind').value='';
        state.status=state.gap='all'; state.kw='';state.onlyReviewed=false;
        $('#kw').value='';$('#gapFilter').value='all';$('#onlyReviewed').checked=false;
        rerenderCheck();break;
      case 'resetBoard':
        boardFilters.reset();boardSearch.reset();
        state.boardState=$('#boardState').value='all';
        state.boardKw=$('#boardKw').value='';state.drill=null;
        rerenderBoard();break;
      case 'restoreView': ui.manage=false;ui.stats=ui.reason=true;setTheme('cool');applyView();$('#views').open=false;break;
      case 'boardClear': state.drill = null; renderBoard(); break;
      
      default: break;
    }
  });

  $('#mask').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape'&&!$('#wayRules').open) { closeDrawer(); } });

  $('#companionKind').addEventListener('change',function(){
    const counts=model.summary.companionKinds?.[this.value];
    state.companionState=counts?.['已开放']?'已开放':counts?.['已确认']?'已确认':counts?.['待核查']?'待核查':'';
    offset.check=0;renderCheck();
  });
  $('#kw').addEventListener('input', function () { state.kw = this.value; renderCheck(); });
  $('#statusFilter').replaceChildren(new Option('全部投放状态','all'),...STATUS.map(v=>new Option(v,v)));
  $('#statusFilter').addEventListener('change', function () { state.status = this.value; rerenderCheck(); });
  $('#gapFilter').addEventListener('change', function () { state.gap = this.value; renderCheck(); });
  $('#onlyReviewed').addEventListener('change', function () { state.onlyReviewed = this.checked; renderCheck(); });
  $('#boardState').addEventListener('change', function () { state.boardState = this.value; renderBoard(); });
  $('#boardKw').addEventListener('input', function () { state.boardKw = this.value; renderBoard(); });
  function applyView(){
    $('#manageToggle').checked=!!ui.manage;
    $('#showStats').checked=ui.stats!==false; $('#showReason').checked=ui.reason!==false;
    document.body.dataset.manage=ui.manage?'1':'0';
    document.body.classList.toggle('hide-stats',ui.stats===false);
    document.body.classList.toggle('hide-reason',ui.reason===false);
  }
  $('#views').addEventListener('change',()=>{
    ui.manage=$('#manageToggle').checked;ui.stats=$('#showStats').checked;ui.reason=$('#showReason').checked;
    applyView();save(K_UI,ui);
  });
  document.addEventListener('click',e=>{ if(!e.target.closest('#views'))$('#views').open=false; });

  function exportRows(){
    const lines=[['资源ID','名称','类型','状态','实际途径','当前配置','核查原因','人工结论','指定途径','备注','分表','行号','当前ID','建议ID','建议','依据','萌友与获取条件','新增途径文本','引用反查','原始ID','使用条件','配置备注','三方核查','实际ID','管理表标签','规划ID','三方差异','待核','途径映射']];
    lines[0].push('获取文案规则','萌友等级奖励状态','资源循环','循环依据','循环限制');
    for (const r of filtered()){
      const rv=r.textRule?.displayOnly&&reviews[r.id]?{...reviews[r.id],verdict:'历史记录（107 已合并）'}:reviews[r.id]||{};
      lines.push([r.id,r.name,r.type,r.status,shown(r).join('、'),r.ways.join('、'),r.reason,rv.verdict,rv.ways?.join('、'),rv.note,r.sheet,r.row,r.currentIds.join(';'),r.assetType?'不适用':r.recommendedIds?.join(';')??'保留原值',r.action,r.evidence.map(x=>x.path).join(' | '),companionText(r),arr(r.newWays).map(p=>p.label).join('、'),refText(r),r.assetId||r.id,r.usage,r.assetNote]);
      const d=deliveryOf(r);
      lines.at(-1).push(comparison(r).join('、'),d?.actualIds.join(';'),d?.plannedTags.join('、'),d?.plannedIds.join(';'),
        d?.differences.join(' | '),d?.pending.join(' | '),d?.routes.map(routeLine).join(' | '),arr(r.textRule?.notes).join(' | '),
        r.companionStates?.[affection]||'',r.cycle?.label||'',r.cycle?.title||'',r.cycle?.hold||'');
    }
    const csv=lines.map(row=>row.map(v=>{
      let field=String(v??'').replaceAll('"','""');
      if(/^\s*[=+@-]/.test(field))field="'"+field;
      return '"'+field+'"';
    }).join(',')).join('\r\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
    a.download='资源核查-'+model.branch+'-'+model.stage+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }


  function warn(msg=''){
    $('#notice').textContent=msg;$('#notice').hidden=!msg;
  }
  function paged(rows,key){
    const total=Math.max(1,Math.ceil(rows.length/size));
    offset[key]=Math.min(total-1,Math.max(0,offset[key]));
    const n=offset[key],el=$(key==='check'?'#pageCheck':'#pageBoard');
    el.innerHTML='<button class="btn btn-xs" data-pg="-1" '+(!n?'disabled':'')+'>上一页</button><span>'+(n+1)+' / '+total+'</span><button class="btn btn-xs" data-pg="1" '+(n+1===total?'disabled':'')+'>下一页</button>';
    el.onclick=e=>{
      if(!e.target.dataset.pg)return;
      offset[key]+=Number(e.target.dataset.pg);
      (key==='check'? renderCheck:renderBoard)();
      $(key==='check'?'#table-check':'#table-board-detail').parentElement.scrollTop=0;
    };
    return rows.slice(n*size,(n+1)*size);
  }
  const params=new URLSearchParams(location.search),historical=params.get('id');
  let target;
  function targetParams({branch,stage}){
    return new URLSearchParams(stage?{branch,stage}:{branch});
  }
  const targetName=t=>[t.branch,t.stage].filter(Boolean).join(' · ');
  async function selectBranch(){
    const {current,targets}=await api('targets');
    const branch=params.get('branch')??current.branch;
    const stage=params.has('branch')?params.get('stage'):current.stage;
    target=targets.find(t=>t.branch===branch&&(stage===null||stage===t.stage));
    const select=$('#target');
    select.replaceChildren(...targets.map(t=>new Option(targetName(t)+(t.available?'':' · 暂无存档'),targetParams(t).toString())));
    if(!target)select.prepend(new Option('请选择分支',''));
    const selected=target?targetParams(target).toString():'';
    select.value=selected;
    select.title=target?'检查分支 · '+targetName(target):'检查分支';
    select.disabled=false;
    select.onchange=()=>{
      const next=select.value;
      select.value=selected;
      if(!next||next===selected)return;
      if(busy||!$('#drawer').hidden)return warn('请先完成当前操作或关闭人工核查，再切换分支');
      if(selectedIds().length&&!confirm('切换分支会清除本页勾选，已保存的核查记录不变。继续切换？'))return;
      // 新页面只带分支、阶段和页签，不沿用旧版本、任务号、选中项或未完成的请求。
      const tab=model?$('.page.on')?.dataset.page:params.get('tab');
      location.assign('?'+next+(['check','board','cycles'].includes(tab)?'&tab='+tab:''));
    };
    if(target?.available)return true;
    $('#versions').hidden=true;
    $('#branchEmpty').hidden=false;
    $('#branchEmpty h2').textContent=target?targetName(target)+' 暂无核查存档':'未找到该检查分支或阶段';
    $('#branchEmpty p').textContent=target?
      (target.cl?'相关提交为 CL '+target.cl+'。':'本站有该分支的任务记录。')+'完成全量核查后即可查看结果和投放看板。':
      '请从页首选择本站任务涉及的分支。';
    const back=$('#branchEmpty a');
    back.textContent='返回 '+targetName(current);
    back.hidden=!targets.some(t=>t.available&&t.branch===current.branch&&t.stage===current.stage);
    return false;
  }
  async function api(endpoint,body){
    const opts=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{};
    if(target)opts.headers={...opts.headers,'X-RD-Branch':target.branch,'X-RD-Stage':target.stage};
    const resp=await window.viewerRequest(''+endpoint,opts),z=await resp.json();
    if(!resp.ok)throw Error(z.error||'请求失败');
    return z;
  }
  function mountSyncStatus(){
    const btn=$('#deliverySync'),dialog=$('#syncStatus'),result=$('#syncResult');
    const mergeSource=r=>!r.id&&/^合并来源待核 (\d+)$/.exec(r.reason)?.[1];
    const noChange=r=>r?.state==='已核实'&&['没有需要自动写入的字段','途径未变','无投放配置'].includes(r.message);
    function explainMerge(row,recent){
      const source=mergeSource(row),prior=recent.find(r=>r.cl===source);
      const from=[row.from||prior?.branch,'CL '+source].filter(Boolean).join(' ');
      const to=[row.to,'CL '+row.cl].filter(Boolean).join(' ');
      const why=row.summary||'系统无法判断合并时是否额外改了投放内容。请对照两笔提交的获取途径。';
      const effect=noChange(prior)?'原提交无需更新飞书。这次合并也没有写入飞书。':'这次合并没有写入飞书。原提交单独核对。';
      return '<b class="merge-label">原提交<br>'+esc(from)+'<br>合并后<br>'+esc(to)+'</b>'+
        '<span>'+esc(why)+'<small>'+esc(effect)+'</small></span>';
    }
    function recentText(r,stateText){
      if(r.state==='自动跳过')return r.message.replace(/^来自 ([\w.-]+) CL (\d+)，/,'').replace(/（([0-9、]+)）/,
        (_,ids)=>'（'+ids.split('、').map(id=>byId[id]?.name||id).join('、')+'）');
      if(r.state==='手动清除'||r.message.startsWith('手动清除'))return r.message+(r.writtenCount===0?' · 未改飞书':'');
      if(r.unchangedCount&&!r.writtenCount&&r.state==='已核实')return '原值已一致 · 未改飞书';
      if(r.writtenCount===0&&r.state==='待确认')return '待确认 · 未改飞书';
      const source=/^同一变更(?:自动)?合入，来源 CL (\d+)$/.exec(r.message)?.[1];
      if(r.state==='已核实'&&source)return '与 CL '+source+' 的改动一致，未重复写入飞书';
      if(noChange(r))return r.message==='途径未变'?'获取途径没变，无需更新飞书':
        r.message==='无投放配置'?'未涉及资源投放':'已核对，无需更新飞书';
      const old=/^合并来源待核 (\d+)(?:，待确认 \d+ 项)?$/.exec(r.message);
      if(old)return '合并自 CL '+old[1]+'，当时未能确认改动是否一致';
      return [stateText(r.state),r.message].filter(Boolean).join(' · ');
    }
    function historyLine(r,stateText){
      const source=r.state==='自动跳过'&&/^来自 ([\w.-]+) CL (\d+)/.exec(r.message);
      const label='<b>'+esc([r.branch,r.cl&&'CL '+r.cl].filter(Boolean).join(' · '))+
        (source?'<small>来自 '+esc(source[1]+' '+source[2])+'</small>':'')+'</b>';
      if(!r.writtenCount)return label+'<span>'+esc(recentText(r,stateText))+'</span>';
      const extra=['待确认','手动清除','同步中断'].includes(r.state)?' · '+esc(r.state):'';
      const title='飞书已改 '+r.writtenCount+' 条'+extra;
      if(!r.updates?.length)return label+'<span>'+title+' · 旧记录无字段明细</span>';
      const body=r.updates.map(s=>'<div>'+esc(s)+'</div>').join('');
      return label+(r.updates.length===1?'<span><strong>'+title+'</strong>'+body+'</span>':
        '<details data-log="'+esc(r.cl)+'"><summary>'+title+'</summary>'+body+'</details>');
    }
    let reading=false,clearing=false,revision='',selected=new Set();
    const action=$('#syncClear'),feedback=$('#syncFeedback');
    function count(){
      action.disabled=reading||clearing||!selected.size;
      action.textContent='清除已选（'+selected.size+'）';
    }
    result.onchange=e=>{
      const box=e.target.closest('[data-pending]');
      if(!box)return;
      const i=Number(box.dataset.pending);
      if(box.checked)selected.add(i);else selected.delete(i);
      feedback.textContent='';count();
    };
    action.onclick=async()=>{
      if(reading||clearing||!revision||!selected.size)return;
      clearing=true;count();
      result.querySelectorAll('[data-pending]').forEach(el=>el.disabled=true);
      try{
        const response=await api('delivery-sync/clear',{version:revision,indexes:[...selected]});
        feedback.textContent='已记录并清除 '+response.cleared+' 项，未改飞书';
      }catch(e){feedback.textContent=e.message}
      finally{selected.clear();clearing=false;await readStatus()}
    };
    async function readStatus(){
      if(reading||clearing)return;
      reading=true;count();
      try{
        const {updatedAt,state,message,pending,recent,paused,pendingVersion,cleared=[],clearedCount}=await api('delivery-sync');
        if(pendingVersion!==revision){
          if(selected.size)feedback.textContent='待核已变化，请重新勾选';
          selected.clear();revision=pendingVersion;
        }
        const stateText=key=>({disabled:'未启用',unavailable:'读取失败',baseline:'已建立基线',idle:'暂无新提交',
          running:'检查中',ok:'正常',done:'已完成',success:'已完成',synced:'已同步',skipped:'已跳过',
          pending:'待确认',error:'同步异常',failed:'同步失败',partial:'部分完成'}[key]||key);
        const merges=pending.filter(mergeSource),questions=pending.filter(r=>!mergeSource(r));
        const review=merges.length+' 笔合并待核对';
        const line=paused?'已暂停':state==='error'?'同步异常':questions.length&&merges.length?'待处理 '+pending.length:
          questions.length?'待确认 '+questions.length:merges.length?review:stateText(state);
        btn.textContent='飞书同步 · '+line;
        btn.classList.toggle('p-warn',!!pending.length||['error','failed','partial','unavailable'].includes(state));
        btn.title=[updatedAt&&time(updatedAt),message].filter(Boolean).join(' · ');
        const group=(label,rows,render)=>'<h4>'+label+' · '+rows.length+'</h4>'+
          rows.map(r=>{
            const index=pending.indexOf(r);
            if(!revision)return '<div class="sync-entry">'+render(r)+'</div>';
            return '<label class="sync-entry sync-pending"><input type="checkbox" data-pending="'+index+'" '+
              (selected.has(index)?'checked':'')+'>'+render(r)+'</label>';
          }).join('');
        const history=recent.filter(r=>!merges.some(m=>m.cl===r.cl&&r.message.split('，')[0]===m.reason));
        const heading=state==='pending'?'最近一次检查':stateText(state);
        const expanded=new Set([...result.querySelectorAll('details[open]')].map(el=>el.dataset.log));
        const total=recent.reduce((sum,r)=>sum+(r.writtenCount||0),0);
        const summary=total?'已改飞书 '+total+' 条':state!=='error'&&recent.length&&recent.every(r=>r.writtenCount===0)?'未改飞书':'';
        const fold=history.filter((r,i)=>i>0&&r.writtenCount===0&&r.state==='已核实');
        const lines=rows=>rows.map(r=>'<div class="sync-entry">'+historyLine(r,stateText)+'</div>').join('');
        const latest=history.length?'<h4>最近 '+recent.length+' 笔提交'+(summary?' · '+summary:'')+'</h4>'+
          lines(history.filter(r=>!fold.includes(r)))+(fold.length?'<details data-log="unchanged"><summary>另有 '+
            fold.length+' 笔未改飞书</summary>'+lines(fold)+'</details>':''):'';
        $('#syncActions').hidden=!pending.length||!revision;
        const log=cleared.length?'<details data-log="clear"><summary>手动清除记录 · '+
          (clearedCount>cleared.length?'最近 '+cleared.length+' / '+clearedCount:cleared.length)+'</summary>'+
          cleared.map(q=>'<div class="sync-entry"><b>'+esc('CL '+q.cl+(q.id?' · '+q.id:''))+
            '<small>'+esc(time(q.at))+'</small></b><span>'+esc(mergeSource(q)?'合并自 CL '+mergeSource(q):q.reason)+'</span></div>').join('')+'</details>':'';
        result.innerHTML='<div class="sync-head"><b>'+(paused?'已暂停 · 上次结果 ':'')+esc(heading)+'</b><span class="dash">'+
          esc(updatedAt?time(updatedAt):'')+'</span></div>'+(message!==stateText(state)&&!message.startsWith('CL ')?
            '<p>'+esc(message.replace(/，本轮本人提交 (\d+) 条/,' · 本轮 $1 笔'))+'</p>':'')+
          (merges.length?group('合并待核对',merges,r=>explainMerge(r,recent)):'')+
          (questions.length?group('需要你确认',questions,r=>'<b>'+esc([r.cl&&'CL '+r.cl,r.id].filter(Boolean).join(' · '))+'</b><span>'+esc(r.reason)+'</span>'):'')+
          log+latest;
        for(const el of result.querySelectorAll('details'))el.open=expanded.has(el.dataset.log);
      }catch{
        btn.textContent='飞书同步 · 暂不可用';
        $('#syncActions').hidden=true;selected.clear();
        result.textContent='暂时无法读取同步状态，请确认本机已启动新版服务。';
      }finally{reading=false;count()}
    }
    btn.onclick=()=>{feedback.textContent='';dialog.showModal();void readStatus()};
    dialog.addEventListener('close',()=>{selected.clear();count()});
    $('#syncClose').onclick=()=>dialog.close();
    void readStatus();
    setInterval(()=>{if(!document.hidden)void readStatus()},60000);
  }
  let currentRequest=0;
  async function refresh(){
    const seq=++currentRequest;
    const z=await api('state'+(historical?'?id='+encodeURIComponent(historical):''));
    if(seq!==currentRequest)return;
    if(z.branch!==target.branch||z.stage!==target.stage)throw Error('返回的核查分支不匹配，请重新打开页面');
    if(model&&model.archiveOnly!==z.archiveOnly)throw Error('当前核查分支已变化，请重新打开页面');
    model=z;reviews=z.records;board=z.board;
    $('nav.tabs').hidden=false;
    $('#versions').disabled=false;
    $('#cyclesTab').hidden=!z.cycles||!!historical;
    const unresolved=(z.cycles?.blocked?.length||0)-z.rows.filter(r=>r.cycle?.label==='保留原配置').length;
    $('#cyclesTab').textContent='资源循环'+(z.cycles?.error?' · 未完成':unresolved>0?' · '+unresolved+' 待确认':'');
    if($('.page.on')?.dataset.page==='cycles'){
      if($('#cyclesTab').hidden)setTab('check');else showCycles();
    }
    DATA=z.rows.sort((a,b)=>rank(a)-rank(b));
    byId=Object.fromEntries(DATA.map(r=>[r.id,r]));
    state.sel={};state.open={};
    checkFilters.close();boardFilters.close();indexRoutes();companionMenu();traceMenu();
    $('#historyTag').hidden=!historical&&!z.archiveOnly;
    $('#historyTag').textContent=historical?'历史版本':'只读存档';
    document.body.classList.toggle('historical',!!historical||z.archiveOnly);
    document.body.classList.toggle('archive-only',z.archiveOnly);
    $('#reload').textContent=historical?'回到当前':'刷新';
    const applied=z.applied.length?' + '+z.applied.length+' 个 CL':'';
    $('#sourceInfo').textContent='网站基线 CL '+z.cl+applied+'　·　'+time(z.updated)+(z.delivery?'　·　'+z.delivery.status:'');
    if(z.viewOnly)$('#sourceInfo').textContent+='　·　只读核查 '+time(z.scannedAt);
    $('#sourceInfo').title=[z.applied.join('、'),z.delivery?.reason,z.delivery?.submitHold].filter(Boolean).join(' · ');
    const missing=DATA.filter(r=>!r.assetType&&!deliveryOf(r)).length;
    $('#missingDelivery').hidden=!missing;
    $('#missingDelivery').textContent=missing+' 件缺少三方核查，请通过技能全量刷新三表，保留已选 CL';
    const coverage=z.summary.coverage, changed=coverage?.changes?.length||0;
    const partial=coverage?.warnings.some(x=>x.kind==='扫描异常');
    const risks=coverage?.warnings.filter(x=>['未覆盖字段','直接发奖待核','发奖字段待核'].includes(x.kind)).length;
    $('#issueTitle').classList.toggle('p-warn',!!(partial||changed||risks));
    $('#issueTitle').textContent=(coverage?'途径扫描'+(partial?' · 不完整':'')+(changed?' · 变动 '+changed:'')+(risks?' · 待核 '+risks:'')+'　·　':'')+'来源异常 '+Object.keys(z.issues).length+'　·　待确认途径 '+Object.keys(z.summary.unknownRoutes).length+'　·　导出差异 '+(z.summary.exportMismatch+z.summary.extraExportIds.length+(z.summary.assetMismatch||0));
    $('#issueList').innerHTML=coveragePanel(coverage)+z.rows.filter(r=>r.blockers.includes('客户端分表与源表不一致')).map(r=>'<div>导出差异 · '+esc(r.id)+' · '+esc(r.name)+'</div>').join('')+
      z.summary.extraExportIds.map(i=>'<div>仅导出 · '+esc(i)+'</div>').join('')+Object.entries(z.summary.unknownRoutes).map(([k,n])=>'<div>'+esc(k)+' · '+n+' 件</div>').join('')+
      Object.entries(z.issues).map(([key,paths])=>'<details><summary>'+esc(key)+'</summary>'+paths.map(esc).join('<br>')+'</details>').join('');
    $('#main').hidden=false;renderCheck();renderBoard();warn();
    if(historical||z.archiveOnly)$('#picker').hidden=true;
  }
  function rank(r){
    if(r.assetType)return r.status==='待核查'?0:7;
    if(r.reviewWarning)return -1;
    if(r.planClass==='计划投放'&&r.status==='待核查')return 0;
    if(r.manual&&r.status==='待核查')return -1;
    if(r.status===waitingStatus)return 2;
    if(r.status==='已投放'&&!r.currentIds.length)return 1;
    return ({'待核查':2,'修正':3,'补充':4,'清空':5,'保持':6})[r.action]||7;
  }
  async function mutate(endpoint,body,revision=model.revision){
    if(busy||historical||model.archiveOnly)throw Error('请返回当前版本后操作');
    if(model.viewOnly&&endpoint!=='recheck')throw Error('原配表任务占用中，请先查看配置任务');
    busy=true;configUI?.update();
    const buttons=$all('#dwSave,#dwRevoke,#bulkRevoke,#syncBtn,#reload,#target');
    buttons.forEach(b=>b.disabled=true);
    try{
      await api(endpoint,{revision,...body});
      await refresh();
    }finally{
      busy=false;configUI?.update();buttons.forEach(b=>b.disabled=false);updateActualCount();showSyncDiff();
    }
  }
  let checked;
  async function checkCL(){
    const rev=model.revision;
    const diff=await api('check',{revision:rev});
    if(rev!==model.revision)throw Error('核查版本已变化，请重新检查');
    checked=rev;
    return diff;
  }
  $('#versions').onclick=async()=>{
    try{
      const versions=await api('history');
      $('#historyList').replaceChildren();
      versions.forEach(v=>{
        const a=document.createElement('a');
        a.href='?'+targetParams(target)+'&id='+encodeURIComponent(v.id);
        a.textContent=time(v.savedAt)+'　'+v.name;
        $('#historyList').append(a);
      });
      $('#history').showModal();
    }catch(e){warn(e.message)}
  };
  $('#closeHistory').onclick=()=>$('#history').close();
  $('#reload').onclick=async()=>{
    if(!model||(model.archiveOnly&&!historical))return location.reload();
    if(historical)return location.assign('?'+targetParams(target));
    if(busy)return;
    const button=$('#reload');
    try{
      button.textContent='扫描中…';
      const latest=await api('version');
      if(!latest.scan)return await refresh();
      if(latest.revision!==model?.revision)await refresh();
      await mutate('recheck',{});
      toast('核查完成 · '+DATA.length+' 件');
    }catch(e){warn(e.message)}finally{button.textContent='刷新'}
  };
  $('#rebase').onclick=async()=>{
    const before=drawerTargets.map(id=>JSON.stringify(reviews[id]||null));
    try{
      await refresh();
      if(drawerTargets.some(id=>!byId[id]))throw Error('已选资源发生变化，请返回重新选择');
      if(actualRevision){
        showActual();
        $('#dwError').textContent='已重读，请重新核对途径和勾选项';
        $('#rebase').hidden=true;
        return;
      }
      const conflicts=drawerTargets.filter((id,j)=>before[j]!==JSON.stringify(reviews[id]||null));
      $('#dwError').textContent=conflicts.length?'已有新结论 · '+conflicts.map(id=>byId[id].name+' '+(reviews[id]?.verdict||'撤回')+' '+(reviews[id]?.note||'')).join('、'):'已重读，草稿保留';
      $('#rebase').hidden=true;
    }catch(e){$('#dwError').textContent=e.message}
  };
  function resetPage(e){
    const page=e.target.closest('[data-page]')?.dataset.page;
    if(page&&e.target.closest('.toolbar,.stat,[data-drill]'))offset[page]=0;
  }
  document.addEventListener('click',e=>{
    if(e.target.closest('.stat,[data-drill],[data-sub],#boardClear'))resetPage(e);
  },true);
  document.addEventListener('input',resetPage,true);
  $('#traceFilter').onchange=rerenderCheck;
  const ruleDialog=$('#wayRules');
  function showWayRules(){
    if(ruleDialog.open)return;
    ruleDialog.showModal();
    ruleDialog.querySelector('.rules-body').scrollTop=0;
  }
  $('#showWayRules').onclick=showWayRules;
  $('#closeWayRules').onclick=()=>ruleDialog.close();
  ruleDialog.addEventListener('click',e=>{
    if(e.target!==ruleDialog)return;
    const b=ruleDialog.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)ruleDialog.close();
  });
  document.addEventListener('click',e=>{if(!e.target.closest('#issuePanel'))$('#issuePanel').open=false});
  setTheme(ui.theme||'cool');applyView();
    window.mountNumericalColumns({prefix:PREFIX+'cols:',selector:'table[data-working-table]',scope:t=>[t.id],watch:'.page,[data-sub-panel]',localButtons:true});
  async function start(){
    $('#versions').disabled=true;
    if(!await selectBranch())return;
    configUI=window.mountConfigure({
      api,esc,filtered,boardFiltered,model:()=>model,locked:()=>busy||!!historical||!!model?.archiveOnly,
      async afterDone(){
        if(busy||!$('#drawer').hidden)return warn('配置已完成，请保存草稿后刷新核查页');
        const selected=selectedIds();
        await refresh();
        for(const id of selected)if(byId[id])state.sel[id]=true;
        if(selected.length)renderCheck();
      }
    });
    await refresh();
    if(!model.archiveOnly)mountSyncStatus();
    const route=params.get('companion'), item=params.get('item');
    const entry=Object.hasOwn(model.summary.companionKinds||{},route);
    const found=item&&Object.hasOwn(byId,item);
    if(!entry&&!found){
      const type=params.get('type'),actual=params.get('actual');
      if(DATA.some(r=>r.type===type))checkFilters.set('type',type);
      if(actual){
        const label=Object.hasOwn(model.dictionary,actual)?model.dictionary[actual]:
          [...routeCodes.keys()].find(v=>routeAlias(v)===actual)||actual;
        checkFilters.set('actual',label);
      }
      const gap=params.get('gap'),status=params.get('status'),kw=params.get('kw');
      if(['newText','same','gap'].includes(gap))state.gap=$('#gapFilter').value=gap;
      if(STATUS.includes(status))state.status=status;
      if(kw)state.kw=$('#kw').value=kw;
      const trace=params.get('trace');
      if(Object.hasOwn(traceGroups,trace))$('#traceFilter').value=trace;
      const delivery=params.get('delivery');
      if(['有差异','待核','一致','需全量刷新'].includes(delivery))checkFilters.set('delivery',delivery);
      if(gap||status||kw||trace||type||actual||delivery)renderCheck();
    }
    if(entry){
      $('#companionKind').value=route;
      $('#companionKind').dispatchEvent(new Event('change'));
      const status=params.get('rewardState');
      if(status==='全部'||Object.hasOwn(model.summary.companionKinds[route],status)){
        state.companionState=status==='全部'?'':status;
        renderCheck();
      }
    }
    if(found){
      state.kw=$('#kw').value=item;
      state.open[item]=true;
      if(entry)state.companionState='';
      renderCheck();
    }
    const openRules=params.get('guide')==='ways';
    setSub(state.sub);setTab(entry||found||openRules||params.get('tab')==='check'?'check':
      params.get('tab')==='cycles'?'cycles':params.get('tab')==='board'?'board':['board','cycles'].includes(ui.tab)?ui.tab:'check',params.get('cycleId'));
    if(openRules)showWayRules();
    if(!historical&&!model.archiveOnly){
      configUI.resume();
      window.addEventListener('focus',()=>{if(!$('#configDialog').open)configUI.resume()});
      picker=window.mountChanges({host:$('#picker'),check:checkCL,apply:async ids=>{
        await mutate('include',{ids},checked);toast('已更新 '+ids.length+' 个 CL');
      },latest:null});
      checkCL().then(diff=>picker.setLatest(diff.latest)).catch(()=>warn('最新 CL 未获取，可点击检查重试'));
      setInterval(async()=>{
        if(busy||document.hidden||ruleDialog.open||!$('#drawer').hidden||$('#history').open||document.querySelector('.config-center[open]')||$('#configDialog').open||document.querySelector('.clp-dlg[open]'))return;
        try{
          configUI.resume();
          const now=await api('version');
          if(now.revision!==model.revision){
            if(selectedIds().length)warn('核查版本已更新，请刷新后重新选择');
            else await refresh();
          }
        }catch(e){warn('暂时无法读取最新核查结果')}
      },12000);
    }

  }
  start().catch(e=>warn(e.message));
})();
