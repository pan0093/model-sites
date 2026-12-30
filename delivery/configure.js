/* 跨页签筛选、汇总清单和本机配表进度。 */
'use strict';
window.mountConfigure=function({api,esc,filtered,boardFiltered,model,locked,afterDone}){
  const el=id=>document.getElementById(id);
  const button=el('configureWays'),boardButton=el('boardConfigure'),listButton=el('configList');
  const generate=el('generateList'),boardGenerate=el('boardGenerate'),generatedList=el('generatedList');
  const reviewExports=el('reviewExports');
  const progress=el('configProgress'),dialog=el('configDialog');
  const title=el('configTitle'),target=el('configTarget'),body=el('configBody'),hint=el('configHint');
  const close=el('configClose'),add=el('configConfirm'),run=el('configRun'),clear=el('configClear');
  let count=0,boardCount=0,waiting=false,task=null,plan=null,timer,view='',request=0;
  let requestedTask=new URLSearchParams(location.search).get('task');
  const running=()=>task?.status==='running';
  const archived=()=>task?.status==='closed'||task?.status==='released';
  const ids=board=>(board?boardFiltered().map(x=>x.it):filtered()).filter(r=>!r.assetType).map(r=>r.id);
  function current(p){
    if(locked()||p.revision!==model().revision)return false;
    if(!p.all)return true;
    const now=new Set(ids(p.board));
    return now.size===p.all.length&&p.all.every(id=>now.has(id));
  }
  function setCount(n){
    listButton.textContent='配置清单（'+(n??'—')+'）';
    listButton.classList.toggle('has-items',n>0);
  }
  function update(n=count){
    count=n;
    const unavailable=locked()||waiting||running()||!!model()?.viewOnly;
    listButton.disabled=unavailable;
    for(const [b,size] of [[button,count],[boardButton,boardCount]]){
      b.disabled=unavailable||!size;
      b.title=locked()?'请在当前版本操作':running()?'正在配置':size?'预览匹配的物品（'+size+' 件）':'没有可配表的物品，动作和表情仅记录来源';
    }
    const mapped=model()?.rows.some(r=>!r.assetType&&r.delivery?.fingerprint);
    for(const [b,source,size] of [[generate,button,count],[boardGenerate,boardButton,boardCount]]){
      b.disabled=source.disabled||!mapped;
      b.title=source.disabled?source.title:!mapped?'旧快照缺少三方核查，请通过技能全量刷新三表，保留已选 CL':
        '按筛选的 '+size+' 件物品生成清单，仅加入依据明确的改动，不执行配表';
    }
    progress.hidden=!task||archived();
    if(task){
      progress.dataset.status=task.status;
      progress.textContent=running()?phaseLabel()+' · '+task.count+' 件':task.status==='done'?(task.aligned?'已符合':'配置完成 · CL '+task.change):task.progress?.applied?'核对未完成 · 查看':'配置中止 · 查看';
    }
  }
  function open(mode,label,scope){
    view=mode;
    title.textContent=label;target.textContent=scope;
    hint.textContent='';
    reviewExports.hidden=generatedList.hidden=copy.hidden=add.hidden=run.hidden=clear.hidden=true;
    body.replaceChildren();body.scrollTop=0;
    close.textContent=mode==='preview'?'取消':mode==='list'?'继续添加':'关闭';
    if(!dialog.open)dialog.showModal();
  }
  function fail(message){
    plan=null;
    reviewExports.hidden=generatedList.hidden=copy.hidden=add.hidden=run.hidden=clear.hidden=true;
    close.textContent='关闭';
    body.querySelectorAll('button,input').forEach(b=>b.disabled=true);
    hint.textContent=message;
  }
  function lockDialog(on){
    waiting=close.disabled=add.disabled=clear.disabled=run.disabled=on;
    body.querySelectorAll('button,input').forEach(b=>b.disabled=on||!plan);
    if(!on&&view==='preview'&&plan?.choices?.length)updateChoices();
    update();
  }
  const routes=(labels,keys)=>keys.map((k,i)=>{
    const tag=esc(labels[i])+' <small>'+esc(k)+'</small>';
    return plan?.additions.some(a=>a.id===k)?'<span class="new-text">'+tag+'</span>':tag;
  }).join('、')||'<span class="cfg-empty">空</span>';
  function group(label,items,kind,expanded){
    if(!items.length)return;
    const section=document.createElement('details');
    const listed=view==='list';
    section.className='cfg-group '+kind+(listed?' cfg-listed':'');
    section.innerHTML='<summary>'+label+(kind==='cfg-edit'?'':' · '+items.length)+'</summary>';
    function populate(){
      if(!section.open||section.children.length>1)return;
      const list=document.createElement('div');
      const editing=kind==='cfg-edit';
      list.innerHTML=(editing?'<div class="cfg-line cfg-label"><span>物品 / 分表</span><span>操作</span><span>当前配置</span><span>配置后</span>'+(listed?'<span></span>':'')+'</div>':'')+
        items.map(r=>'<div class="cfg-line"><span>'+esc(r.name)+' <small>'+esc(r.id)+'</small><small class="cfg-sheet">'+esc(r.sheet)+(r.manualWays?(r.manualWays.length?' · 人工指定':' · 人工不投放'):r.preserved?.length?' · 保留待核旧途径':'')+'</small>'+
          (view==='generated'&&r.evidence?.length?'<small class="cfg-sheet">依据 · '+esc(r.evidence.join('、'))+'</small>':'')+
          (listed&&plan.exportChecks?.[r.id]?'<small class="cfg-sheet cfg-export-tag">导出待复核 · '+esc(plan.exportChecks[r.id])+'</small>':'')+
          (r.reviewWarning?'<small class="p-warn">预警 · '+esc(r.reviewWarning)+'</small>':'')+'</span>'+
        (editing?'<b class="'+(r.action==='清空'?'cfg-remove':'')+'">'+esc(r.action)+'</b><span>'+routes(r.before,r.from)+'</span><span>'+
          (r.to.length?routes(r.after,r.to):'<b class="cfg-remove">留空</b>')+'</span>':r.reason?'<span>'+esc(r.reason)+'</span>':'')+
        (listed?'<button type="button" class="btn btn-xs cfg-drop" data-remove-item="'+esc(r.id)+'" aria-label="移除 '+esc(r.name)+'">移除</button>':'')+'</div>').join('');
      section.append(list);
    }
    section.addEventListener('toggle',populate);
    body.append(section);
    if(expanded){section.open=true;populate()}
  }
  function updateChoices(){
    const {choices,edits,held,overlap,listCount,textError}=plan;
    const checked=[...body.querySelectorAll('.cfg-choice input:checked')];
    plan.manualIds=checked.map(input=>input.dataset.manualItem||input.dataset.exportItem);
    const ids=new Set(plan.manualIds),picked=choices.filter(r=>ids.has(r.id));
    const ready=picked.filter(r=>!r.reason||r.exportApproval).length;
    for(const section of body.querySelectorAll('.cfg-manual')){
      const all=section.querySelector('.cfg-manual-head input');
      const size=section.querySelectorAll('.cfg-choice input').length;
      const n=section.querySelectorAll('.cfg-choice input:checked').length;
      all.checked=n===size;
      all.indeterminate=!!n&&!all.checked;
      section.querySelector('.cfg-manual-head b span').textContent=n+' / '+size;
    }
    const counts=body.querySelectorAll('.cfg-counts b');
    counts[1].textContent=edits.length+ready;
    counts[2].textContent=held.length-ready-(plan.awaitingText||0);
    const total=edits.length+picked.length,duplicate=overlap+picked.filter(r=>r.inList).length;
    add.disabled=(!total&&!pendingTexts(plan))||!!textError;
    if(!pendingTexts(plan)&&choices.some(r=>r.exportApproval))
      add.textContent=total?'确认加入清单（'+total+'）':'确认加入清单';
    hint.textContent=textError||(!total?(choices.some(r=>r.exportApproval)?'请勾选要先加入清单的建议':'请选择人工指定的资源'):
      ['本次新增 '+(total-duplicate),duplicate?'已在清单 '+duplicate:'','加入后共 '+(listCount+total-duplicate)+' 件'].filter(Boolean).join(' · '));
  }
  function manualGroup(choices,selected,deferred=false){
    if(!choices.length)return;
    const section=document.createElement('section');
    const key=deferred?'cfgExport':'cfgManual';
    section.className='cfg-group cfg-manual'+(deferred?' cfg-export':'');
    section.innerHTML='<div class="cfg-manual-head"><b>'+(deferred?'导出待复核':'人工指定')+' <span id="'+key+'Total"></span></b>'+
      '<label><input type="checkbox" id="'+key+'All">全选</label></div>'+
      (deferred?'<div class="cfg-export-note">勾选认可的建议，先加入清单。正式配置前会重新检查导出差异。</div>':'')+
      '<div class="cfg-line cfg-label"><span>物品</span><span>当前配置</span><span>'+(deferred?'建议配置':'指定途径')+'</span></div>'+
      choices.map(r=>'<label class="cfg-line"><span class="cfg-choice"><input type="checkbox" data-'+(deferred?'export':'manual')+'-item="'+esc(r.id)+
        '" aria-label="选择 '+esc(r.name)+' '+esc(r.id)+'"'+(selected.has(r.id)?' checked':'')+'><span>'+esc(r.name)+
        '<small class="cfg-sheet">'+esc(r.id)+(r.inList?' · 已在清单':'')+'</small>'+
        (deferred?'<small class="cfg-sheet">'+esc(r.sheet)+' · '+esc(r.reason)+'</small>':'')+'</span></span>'+
        '<span>'+routes(r.before,r.from)+'</span><span>'+ (r.to.length?routes(r.after,r.to):deferred?'<b class="cfg-remove">清空</b>':esc(r.after.join('、')))+
        (!deferred&&r.reason?'<small class="cfg-sheet">'+esc(r.to.length?r.reason:'待编号')+'</small>':'')+'</span></label>').join('');
    section.onchange=e=>{
      if(e.target.id===key+'All')section.querySelectorAll('.cfg-choice input').forEach(b=>b.checked=e.target.checked);
      updateChoices();
    };
    body.append(section);
  }
  const editor=el('textDialog'),grid=el('textRows'),message=el('textMessage');
  const save=el('textSave'),cancel=el('textCancel'),join=el('textJoin');
  const pendingTexts=p=>p.textGroups.some(g=>g.requiresConfirmation&&!g.confirmed);
  function textStatus(g){
    if(!g.id)return '编号待核';
    if(!g.requiresConfirmation)return '拟用 '+esc(g.id);
    return (g.confirmed?'已确认 ':'拟用 ')+esc(g.id)+' · '+(g.decision==='continue'?'续号':'新段')+' · '+esc(g.after)+' 后';
  }
  function showEditor(){
    if(!plan||waiting)return;
    message.textContent='';
    join.hidden=view!=='preview';
    const count=new Set(plan.textGroups.flatMap(g=>g.items.map(r=>r.id))).size;
    el('textTotal').textContent=plan.textGroups.length+' 条途径 · '+count+' 件';
    save.textContent=view==='list'?'确认并更新清单':'确认文本';
    grid.innerHTML=plan.textGroups.map((g,i)=>
      '<div class="text-row"><label for="wayText'+i+'">'+esc(g.source)+
      '<small>'+textStatus(g)+' · 全站 '+g.count+' 件</small></label>'+
      '<input class="field" id="wayText'+i+'" type="text" maxlength="100" autocomplete="off" required>'+
      '<button class="btn btn-xs" type="button" data-default="'+i+'" title="'+esc(g.suggested)+'">恢复建议</button></div>').join('');
    plan.textGroups.forEach((g,i)=>el('wayText'+i).value=g.label);
    editor.showModal();
    el('wayText0').focus();
  }
  grid.onclick=e=>{
    const n=e.target.dataset.default;
    if(n===undefined||waiting)return;
    el('wayText'+n).value=plan.textGroups[Number(n)].suggested;
    el('wayText'+n).focus();
    message.textContent='';
  };
  grid.oninput=()=>message.textContent='';
  cancel.onclick=()=>editor.close();
  editor.addEventListener('cancel',e=>{if(waiting)e.preventDefault()});
  save.onclick=()=>saveTextValues(false);
  join.onclick=()=>saveTextValues(true);
  async function saveTextValues(enqueue,direct=false){
    if(waiting||!plan||locked())return;
    const {revision,planId,all,board,textGroups,manualIds}=plan;
    if(enqueue&&!current(plan))return fail('筛选或版本已变化，请重新预览');
    const values=textGroups.map((g,i)=>({source:g.source,label:direct?g.label:el('wayText'+i).value.trim()}));
    const empty=values.findIndex(x=>!x.label);
    if(empty>=0){message.textContent='请填写途径文本';el('wayText'+empty).focus();return}
    const changed=values.filter((v,i)=>v.label!==textGroups[i].label);
    const confirm=values.filter((v,i)=>changed.includes(v)||textGroups[i].requiresConfirmation&&!textGroups[i].confirmed);
    if(!confirm.length){
      editor.close();
      if(enqueue)await changeList();
      return;
    }
    waiting=save.disabled=cancel.disabled=join.disabled=true;
    grid.querySelectorAll('input,button').forEach(e=>e.disabled=true);
    let saved=false,ready=false;
    try{
      const result=await api('config/texts',{revision,planId,values:confirm,confirmTexts:true});
      saved=true;
      editor.close();
      lockDialog(true);
      plan=null;
      hint.textContent='文案已保存，正在刷新…';
      await afterDone();
      if(!current({revision:result.revision,all:enqueue?null:all,board})){
        fail('文案已保存，筛选结果变化，请重新预览');return;
      }
      const p=await fetchPlan(result.revision,all,board);
      render(p,{all,board,manualIds,notice:changed.length?'已保存 '+changed.length+' 条':'已确认 '+confirm.length+' 条'});
      ready=enqueue&&!p.textError&&!pendingTexts(p);
    }catch(e){
      if(saved)fail('文案已保存，请刷新核查页重新预览');
      else (direct?hint:message).textContent=e.message;
    }finally{
      save.disabled=cancel.disabled=join.disabled=false;
      lockDialog(false);
      grid.querySelectorAll('input,button').forEach(e=>e.disabled=false);
    }
    if(ready&&!add.hidden&&!add.disabled)await changeList(null,true);
  }
  function textList(p){
    if(!p.textGroups?.length)return;
    const box=document.createElement('section');
    box.className='cfg-add';
    const n=new Set(p.textGroups.flatMap(g=>g.items.map(r=>r.id))).size;
    box.innerHTML='<div class="cfg-text-head"><b>新增途径文本 · '+p.textGroups.length+' 条 · '+n+
      ' 件</b><button type="button" class="btn btn-xs" id="editTexts">编辑文本</button></div>'+
      p.textGroups.map(g=>{
        const ready=g.items.filter(r=>r.included).length;
        const held=g.items.length-ready;
        const info=[textStatus(g),ready?'配置 '+ready:'',held?(g.requiresConfirmation&&!g.confirmed?'待确认 ':'暂缓 ')+held:''].filter(Boolean).join(' · ');
        return '<details class="cfg-text-group"'+(p.textGroups.length<=2?' open':'')+'>'+
          '<summary><span class="new-text">'+esc(g.label)+'</span> <small>'+info+'</small>'+
          '<span class="cfg-samples">'+g.items.slice(0,3).map(r=>esc(r.name)).join('、')+(g.items.length>3?' 等 '+g.items.length+' 件':'')+'</span></summary>'+
          '<div>'+g.items.map(r=>'<span>'+esc(r.name)+' <small>'+esc(r.id)+'</small>'+(r.included?'':' <em>'+(g.requiresConfirmation&&!g.confirmed?'待确认':'暂缓')+'</em>')+'</span>').join('')+'</div></details>';
      }).join('');
    const edit=box.querySelector('#editTexts');
    edit.textContent=pendingTexts(p)?'确认或编辑文本':'编辑文本';
    edit.onclick=showEditor;
    body.append(box);
  }
  function render(p,{all,board,manualIds=[],notice=''}={}){
    const listed=p.kind==='list';
    plan={...p,all,board};
    setCount(p.listCount);
    open(listed?'list':'preview',listed?'配置清单':board?'配置获取途径 · 投放看板':'配置获取途径',
      p.branch+' · '+p.stage+'　基线 CL '+p.baseCL+(p.applied.length?' + '+p.applied.length+' 个 CL':''));
    if(!p.total){
      body.innerHTML='<div class="cfg-vacant">清单为空</div>';
      return;
    }
    const tally=['补充','修正','清空'].map(a=>a+' '+p.edits.filter(r=>r.action===a).length).join('　');
    const pendingIds=new Set(p.textGroups.filter(g=>g.requiresConfirmation&&!g.confirmed)
      .flatMap(g=>g.items.map(item=>item.id)));
    const awaiting=p.held.filter(r=>pendingIds.has(r.id)&&
      ['新类别或途径编号待确认','新类别或途径编号待确认、需核实现有途径是否失效'].includes(r.reason));
    const awaitingIds=new Set(awaiting.map(r=>r.id));
    plan.awaitingText=awaiting.length;
    const pendingCount=awaiting.length?'<span class="cfg-purple">待确认 <b>'+awaiting.length+'</b></span>':'';
    const deferred=p.choices.filter(r=>r.exportApproval);
    body.innerHTML='<div class="cfg-counts'+(awaiting.length?' with-texts':'')+'"><span>'+(listed?'清单合计':'筛选全部')+
      ' <b>'+p.total+'</b></span><span>'+(deferred.length?'待入单':p.exportChecks?'待执行':'将配置')+' <b>'+p.edits.length+'</b></span><span>暂缓 <b>'+(p.held.length-awaiting.length)+
      '</b></span><span>保持 <b>'+p.kept.length+'</b></span>'+pendingCount+'</div>';
    textList(p);
    const candidates=new Set((p.choices||[]).map(r=>r.id));
    if(listed&&p.exportChecks){
      const note=document.createElement('div');
      note.className='cfg-export-note';
      note.textContent=Object.keys(p.exportChecks).length+' 件导出待复核。确认配置并导表时将检查最新数据，若仍有差异，本次整批停止写入，清单保留。';
      body.append(note);
    }
    manualGroup(deferred,new Set(manualIds),true);
    manualGroup(p.choices.filter(r=>!r.exportApproval),new Set(manualIds));
    group(tally,p.edits,'cfg-edit',true);
    group('待确认文本',awaiting.map(r=>({...r,reason:r.reason.includes('失效')?'确认后保留待核旧途径':'待确认文本'})),
      'cfg-pending',!p.edits.length);
    group('暂缓',p.held.filter(r=>!candidates.has(r.id)&&!awaitingIds.has(r.id)),'cfg-held',!p.edits.length);
    group('保持',p.kept,'cfg-kept',!p.edits.length&&!p.held.length);
    if(listed){
      clear.hidden=false;
      run.hidden=!p.edits.length||!!p.textError;
      run.textContent='确认配置并导表（'+p.edits.length+'）';
      hint.textContent=p.textError||(!p.edits.length?'清单中暂无可配置项':'专用 CL · 不提交，可能弹出 Excel 或 IG 窗口');
    }else{
      add.hidden=(!p.edits.length&&!candidates.size&&!pendingTexts(p))||!!p.textError;
      add.disabled=false;
      add.textContent=pendingTexts(p)?'确认文本并加入清单':'进入配置清单';
      const counts=['本次新增 '+(p.edits.length-p.overlap),p.overlap?'已在清单 '+p.overlap:'','加入后共 '+(p.listCount+p.edits.length-p.overlap)+' 件'];
      hint.textContent=p.textError||(!p.edits.length?'当前筛选无可配置项':counts.filter(Boolean).join(' · '));
      if(candidates.size)updateChoices();
      if(pendingTexts(p)&&!p.textError)hint.textContent='待确认 '+p.textGroups.filter(g=>g.requiresConfirmation&&!g.confirmed).length+' 条新文本';
    }
    if(notice){
      const note=document.createElement('b');
      note.className='cfg-note';note.textContent=notice;
      hint.prepend(note);
    }
  }
  function fetchPlan(revision,all,board){
    return all?api('config/preview',{revision,ids:all,...(board?{board:true}:{})}):api('config/list',{revision});
  }
  async function generateFiltered(board){
    if(waiting||locked()||running()||!model()||model().viewOnly)return;
    const all=ids(board),revision=model().revision;
    if(!all.length)return;
    ++request;
    plan=null;
    open('generated','生成配置清单',board?'投放看板筛选':'资源核查筛选');
    lockDialog(true);
    hint.textContent='正在逐件核对 '+all.length+' 件物品…';
    try{
      const p=await api('config/generate',{revision,ids:all,...(board?{board:true}:{})});
      setCount(p.listCount);
      title.textContent='配置清单生成结果';
      target.textContent=p.branch+' · '+p.stage+'　基线 CL '+p.baseCL+(p.applied.length?' + '+p.applied.length+' 个 CL':'');
      body.innerHTML='<div class="cfg-counts"><span>筛选物品 <b>'+p.total+'</b></span><span>本次新增 <b>'+p.added.length+
        '</b></span><span>跳过 <b>'+p.skipped.length+'</b></span><span>已在清单 <b>'+p.existing.length+'</b></span></div>';
      group('本次新增 · '+p.added.length,p.added,'cfg-edit',true);
      group('跳过原因',p.skipped,'cfg-held',!p.added.length&&p.skipped.length<=100);
      group('已在清单',p.existing,'cfg-kept',!p.added.length&&!p.skipped.length);
      generatedList.hidden=!p.listCount;
      const reviewIds=p.skipped.filter(r=>r.canReviewExport).map(r=>r.id);
      if(reviewIds.length){
        reviewExports.hidden=false;
        reviewExports.textContent='选择导出待复核项（'+reviewIds.length+'）';
        reviewExports.onclick=()=>{
          if(!current({revision,all,board}))return fail('筛选或版本已变化，请重新生成');
          void show(board?'board':'check',reviewIds);
        };
      }
      hint.textContent='清单共 '+p.listCount+' 件，未写配置、未导表。';
    }catch(e){fail(e.message);void resume()}
    finally{lockDialog(false);close.focus({preventScroll:true})}
  }
  const copy=el('configCopy'),notice=el('configNotice');
  const fmt=stamp=>new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false});
  function duration(from,to){
    const s=Math.max(0,Math.floor((Date.parse(to||'')||Date.now())/1000-Date.parse(from)/1000));
    return s>=3600?Math.floor(s/3600)+' 时 '+Math.floor(s%3600/60)+' 分':(s>=60?Math.floor(s/60)+' 分 ':'')+s%60+' 秒';
  }
  function clock(){
    if(!task?.progress||!dialog.open||view!=='task')return;
    const {started,latestAt}=task.progress;
    el('configElapsed').textContent='用时 '+duration(started,running()?null:task.updated);
    const since=running()?Math.floor((Date.now()-Date.parse(latestAt))/1000):0;
    const age=el('configAge');
    age.textContent=since>=60?'已有 '+duration(latestAt)+' 无新回执，仍在跟踪':'';
    age.hidden=since<60;
  }
  function phaseLabel(){
    const p=task.progress;
    return p?p.phases[p.phase]+(p.total&&Number.isInteger(p.done)?' '+p.done+'/'+p.total:''):'配置中';
  }
  function summary(){
    if(archived())return task.step;
    const i=task.progress?.issue;
    return task.status==='done'?(task.aligned?'已符合 · '+task.count+' 件':'配置完成 · '+(task.written??task.count)+' 件 · CL '+task.change)+(task.submitHold?' · 提交受阻':''):
      task.progress?.applied?'已导表 · 核对未完成':'配置中止 · '+(i?.file||task.progress?.phases[task.progress.phase]||'查看');
  }
  function showTask(){
    const p=task.progress,issue=p?.issue,done=task.status==='done';
    const previous=dialog.open&&view==='task',scroll=previous?body.scrollTop:0;
    const expanded=previous&&body.querySelector('.cfg-log')?.open;
    const expandedTables=previous&&body.querySelector('.cfg-books')?.open;
    const heading=archived()?task.step:running()?'正在配置获取途径':done?'配置完成':p?.applied?'已导表 · 核对未完成':'配置中止';
    if(!previous)open('task',heading,task.branch+' · '+task.stage);
    else title.textContent=heading;
    notice.hidden=true;
    copy.hidden=running()||archived();copy.textContent=done?'复制结果':'复制诊断';
    body.innerHTML=ConfigCenter.render(task,esc,{expanded,expandedTables});
    body.querySelector('.cfg-elapsed').id='configElapsed';
    body.querySelector('.cfg-age').id='configAge';
    clock();
    body.scrollTop=scroll;
    close.textContent=running()?'后台运行':'关闭';
    const warnings=[task.submitHold&&'提交受阻',task.listWarning&&'配置清单待复核',task.ledgerWarning&&'批次记录待复核'].filter(Boolean);
    if(archived()){hint.textContent='已保留任务记录和配置清单';return}
    hint.textContent=running()?'后台运行后，结果会在本页提醒':warnings.join(' · ')||(done?(task.aligned?'无需写入':'已回读 · 任务未自动提交'):issue?.textIds?'多语言编号已留存':'请保留原任务');
  }
  copy.onclick=async()=>{
    const p=task.progress,i=p?.issue;
    const lines=[task.branch+' · '+task.stage+'　'+task.id,summary(),task.step,
      '范围 '+task.count+' 件'+(task.change?' · CL '+task.change:''),
      p?.total&&Number.isInteger(p.done)?phaseLabel()+' 张表':'',i?.code,i?.cause,i?.impact,i?.suggestion,i?.textIds?'已有多语言编号，核对原取号回执。':'',
      ...(p?.events||[]).slice(0,12).map(e=>fmt(e.at)+' '+e.message)];
    const text=lines.filter(Boolean).join('\n');
    try{
      await navigator.clipboard.writeText(text);
      hint.textContent=i?'已复制诊断，可粘贴到会话':'已复制结果';
    }catch{
      const field=document.createElement('textarea');
      field.readOnly=true;field.value=text;field.className='cfg-clipboard';
      body.querySelector('.cfg-clipboard')?.remove();
      body.prepend(field);field.focus();field.select();
      hint.textContent='请按 Ctrl+C 复制';
    }
  };
  const pageTitle=document.title;
  function notify(){
    if(document.hidden)document.title='【'+(task.status==='done'?'配置完成':'配置需处理')+'】'+pageTitle;
    if(dialog.open&&view==='task')return;
    el('configNoticeOpen').textContent=summary()+'　查看详情';
    notice.dataset.status=task.status;
    notice.hidden=false;
  }
  el('configNoticeOpen').onclick=()=>{if(!dialog.open)showTask()};
  el('configDismiss').onclick=()=>{notice.hidden=true};
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){document.title=pageTitle;if(running())void resume()}
  });
  function schedule(){
    clearTimeout(timer);
    if(running())timer=setTimeout(resume,1800);
  }
  async function resume(){
    clearTimeout(timer);
    const last=task,token=request;
    try{
      const result=await api('config/status');
      if(task!==last)return;
      task=result.task;
      if(token===request)setCount(result.listCount);
      update();
      if(requestedTask&&task?.id===requestedTask&&!dialog.open)showTask();
      requestedTask=null;
      if(task&&dialog.open&&view==='task'){
        if(last?.step!==task.step||last?.status!==task.status||last?.id!==task.id||
           last?.progress?.latestAt!==task.progress?.latestAt||last?.progress?.done!==task.progress?.done)showTask();
        else{
          clock();
          if(running())hint.textContent='后台运行后，结果会在本页提醒';
        }
      }
    }catch{
      if(running()&&view==='task'&&dialog.open)hint.textContent='暂未获取进度，正在重试';
    }
    schedule();
    if(last?.status==='running'&&task&&task.status!=='running'){
      notify();
      if(task.status==='done'){
        try{await afterDone()}catch{hint.textContent='请刷新核查页查看结果'}
      }
    }
  }
  async function show(source,subset){
    if(waiting||locked()||running()||!model())return;
    const token=++request,revision=model().revision,board=source==='board';
    const all=source==='list'?null:ids(board);
    waiting=true;update();plan=null;
    open(all?'preview':'list',all?'配置获取途径':'配置清单','');
    hint.textContent=all?'正在核对 '+(subset||all).length+' 件…':'正在核对清单…';
    try{
      const p=await fetchPlan(revision,subset||all,board);
      if(token!==request||!dialog.open)return;
      render(p,{all,board});
    }catch(e){if(token===request){fail(e.message);void resume()}}
    finally{waiting=false;update()}
  }
  async function changeList(removal,frozen=false){
    if(!plan||waiting||running()||view!==(removal?'list':'preview'))return;
    if(!current(frozen?{revision:plan.revision}:plan))return fail('筛选或版本已变化，请重新预览');
    const {revision,planId,edits,manualIds=[]}=plan;
    const scroll=body.scrollTop;
    const expanded=[...body.querySelectorAll('.cfg-group[open]')].map(e=>e.classList[1]);
    lockDialog(true);
    hint.textContent='正在更新清单…';
    try{
      const p=await api('config/list/'+(removal?'remove':'add'),{revision,planId,...removal,
        ...(!removal&&manualIds.length?{manualIds}:{})});
      const duplicate=removal?0:edits.length+manualIds.length-p.added;
      const notice=removal?'':'本次新增 '+p.added+' 件'+(duplicate?' · 已在清单 '+duplicate+' 件':'');
      render(p,{notice});
      if(removal){
        for(const cls of expanded){
          const section=body.querySelector('.'+cls);
          if(section)section.open=true;
        }
        body.scrollTop=scroll;
      }
    }catch(e){fail(e.message);void resume()}
    finally{
      lockDialog(false);
      close.focus({preventScroll:true});
      // 新旧主按钮位置相邻，隔开双击中的第二次点击。
      if(!removal&&plan)guardRunButton();
    }
  }
  function guardRunButton(){
    const listed=plan;
    run.disabled=true;
    setTimeout(()=>{if(!waiting&&plan===listed)run.disabled=false},550);
  }
  ConfigCenter.mount({button:el('configTasks'),api,esc,locked,
    managed(current){
      if(task?.id===current.id){task=current;notice.hidden=true;update()}
      void resume();
    },
    reconfigure:()=>show('list'),
    follow(current){task=current;update();showTask();schedule()}});
  button.onclick=()=>show('check');
  boardButton.onclick=()=>show('board');
  generate.onclick=()=>generateFiltered(false);
  boardGenerate.onclick=()=>generateFiltered(true);
  generatedList.onclick=async()=>{
    if(view!=='generated'||generatedList.hidden||waiting)return;
    await show('list');
    // 避免双击「查看配置清单」时第二次点击落在同一位置的导表按钮。
    if(view==='list'&&plan)guardRunButton();
  };
  listButton.onclick=()=>show('list');
  add.onclick=()=>plan&&pendingTexts(plan)?saveTextValues(true,true):changeList();
  clear.onclick=()=>{
    if(!waiting&&plan&&window.confirm('清空配置清单中的 '+plan.total+' 件资源？'))void changeList({clear:true});
  };
  body.addEventListener('click',e=>{
    const id=e.target.closest('[data-remove-item]')?.dataset.removeItem;
    if(id)void changeList({id});
  });
  run.onclick=async e=>{
    if(view!=='list'||!plan||waiting||running()||run.hidden||run.disabled||e.detail>1)return;
    if(!current(plan))return fail('核查版本已变化，请重新打开清单');
    const {revision,planId}=plan;
    plan=null;lockDialog(true);
    hint.textContent='正在创建任务…';
    try{
      task=await api('config/start',{revision,planId,confirm:true});
      showTask();schedule();
    }catch(e){fail(e.message);void resume()}
    finally{lockDialog(false)}
  };
  progress.onclick=()=>{showTask();void resume()};
  close.onclick=()=>dialog.close();
  dialog.addEventListener('cancel',e=>{if(close.disabled)e.preventDefault()});
  dialog.addEventListener('close',()=>{request++;plan=null;view=''});
  return {update,resume,updateBoard(n){boardCount=n;update()}};
};
