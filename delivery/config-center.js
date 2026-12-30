'use strict';
window.ConfigCenter=(()=>{
  const fmt=stamp=>new Date(stamp).toLocaleTimeString('zh-CN',{hour12:false});
  function render(task,esc,{expanded=false,expandedTables=false}={}){
    const p=task.progress,issue=p?.issue,done=task.status==='done',running=()=>task.status==='running';
    const stages=Object.keys(p?.phases||{}),active=stages.indexOf(p?.phase);
    const rail=stages.map((key,i)=>{
      const state=done||i<active?'past':i>active?'next':issue?'failed':'active';
      return '<li class="'+state+'" '+(i===active?'aria-current="step"':'')+'>'+esc(p.phases[key])+'</li>';
    }).join('');
    const row=e=>'<li><time>'+esc(fmt(e.at))+'</time><span>'+esc(e.message)+'</span></li>';
    const logs=(p?.events||[]).filter((e,i,list)=>!i||e.at!==list[i-1].at||e.message!==list[i-1].message);
    const log=list=>'<ol class="cfg-events">'+list.map(row).join('')+'</ol>';
    const fields=['清单 '+(task.total??'—'),(done?'已配置 ':'本次范围 ')+(done?task.written??task.count:task.count??'—'),'暂缓 '+(task.held??'—'),'保持 '+(task.kept??'—')];
    if(task.skipped)fields.push('已符合 '+task.skipped);
    if(p?.reserved&&!done)fields.push((running()?'已占位 ':'当时占位 ')+p.reserved+' 张表');
    const counter=p?.total&&Number.isInteger(p.done)?(p.phase==='qualify'?'验证通过 ':'IG 已返回 ')+p.done+' / '+p.total+' 张表':'';
    const books=p?.tables?.length?'<details class="cfg-books" '+(expandedTables?'open':'')+'><summary>分表明细（'+p.tables.length+'）</summary>'+
      p.tables.map(t=>'<div><span>'+esc(t.name)+'</span><small>'+(t.count?esc(t.count)+' 件':esc(t.label||''))+
        '</small><span class="'+(/失败|中止|未占位/.test(t.state)?'cfg-failed':'')+'">'+esc(t.state)+'</span></div>').join('')+'</details>':'';
    const detail=issue?'<section class="cfg-issue"><b>'+esc(issue.impact)+'</b><span>'+esc(issue.cause)+'</span><span>'+
      esc(issue.suggestion)+'</span>'+(issue.code?'<small>'+esc(issue.code)+'</small>':'')+'</section>':'';
    return '<section class="cfg-task" data-state="'+esc(task.status)+'">'+
      '<div class="cfg-meta">'+fields.map(s=>'<span>'+esc(s)+'</span>').join('')+'<small class="cfg-elapsed"></small></div>'+
      '<ol class="cfg-phases">'+rail+'</ol>'+
      '<div class="cfg-step"><b role="status">'+esc(done?(task.aligned?'全部已符合':'已导表 · CL '+task.change):task.step)+'</b><strong>'+esc(counter)+'</strong></div>'+
      '<span class="cfg-age" hidden></span>'+detail+books+
      '<div class="cfg-log-head"><b>执行记录</b><small>本机脚本 · IG</small></div>'+log(logs.slice(0,4))+
      (logs.length>4?'<details class="cfg-log" '+(expanded?'open':'')+'><summary>更早记录（'+(logs.length-4)+'）</summary>'+log(logs.slice(4))+'</details>':'')+
      '<small class="cfg-id">'+(task.change?'CL '+esc(task.change)+'　':'')+esc(task.id)+'</small></section>';
  }
  const stamp=time=>new Date(time).toLocaleString('zh-CN',{hour12:false});
  const status=t=>t.status==='closed'?'已关闭':t.status==='released'?'已还原占位':t.status==='error'?'已中止':t.status==='running'?'运行中':t.submitHold?'提交受阻':t.aligned?'已符合':'已完成';
  function mount({button,api,esc,locked=()=>false,follow,managed,reconfigure}){
    const modal=document.createElement('dialog');
    modal.className='config-center';
    modal.setAttribute('aria-label','配置任务');
    modal.innerHTML='<header><button class="btn" data-back hidden>返回</button><strong>配置任务</strong><small></small><button class="btn" data-close>关闭窗口</button></header>'+
      '<section class="cc-content"></section><footer><span role="status"></span><button class="btn btn-primary" data-action hidden></button></footer>';
    document.body.append(modal);
    const get=s=>modal.querySelector(s),area=get('.cc-content'),info=get('header small'),hint=get('footer span');
    const back=get('[data-back]'),action=get('[data-action]');
    let request=0,busy=false;
    function reset(detail){
      modal.querySelectorAll('[data-manage]').forEach(b=>b.remove());
      action.hidden=true;back.hidden=!detail;
      info.textContent='';hint.textContent='';area.textContent='正在读取…';area.scrollTop=0;
      return ++request;
    }
    async function list(){
      const seq=reset(false);
      try{
        const records=await api('config/history');
        if(seq!==request)return;
        info.textContent=records.length+' 个任务';
        area.textContent='';
        if(!records.length)area.textContent='暂无配置任务';
        for(const t of records){
          const row=document.createElement('button');
          row.className='cc-row';
          row.dataset.status=t.status;
          row.innerHTML='<b>'+esc(status(t))+'</b><span>'+esc(t.site)+' · '+esc(t.count)+' 件<small>'+esc(t.branch)+' · '+esc(t.stage)+' · '+esc(t.origin)+' · '+esc(t.id)+'</small></span>'+
            '<span>'+esc(t.change?'CL '+t.change:'—')+'<small>'+esc(stamp(t.updated))+'</small></span><span aria-hidden="true">›</span>';
          row.onclick=()=>detail(t.id);
          area.append(row);
        }
        hint.textContent=records.length?'选择任务查看变更':'';
      }catch(e){if(seq===request)area.textContent=e.message}
    }
    async function detail(id){
      const seq=reset(true);
      try{
        const {task,rows,additions}=await api('config/task?id='+encodeURIComponent(id));
        if(seq!==request)return;
        const run=task.attempt?'第 '+task.attempt+' 次':task.mode==='Resume'?'原任务续跑':'';
        info.textContent=[status(task),task.branch,task.stage,task.origin||'网站',run].filter(Boolean).join(' · ');
        area.innerHTML=render(task,esc)+'<div class="cc-filter"><b>变更明细</b><small></small><input type="search" aria-label="筛选变更" placeholder="名称 / ID / 分表 / 途径"></div>'+
          (additions.length?'<div class="cc-added">新增　'+additions.map(a=>esc(a.id)+' '+esc(a.label)).join('　')+'</div>':'')+
          '<div class="cc-lines"></div>';
        const search=get('input'),lines=get('.cc-lines');
        const values=v=>(v||[]).join('、')||'—';
        search.oninput=()=>{
          const word=search.value.trim().toLowerCase();
          const found=rows.filter(r=>Object.values(r).join(' ').toLowerCase().includes(word));
          get('.cc-filter small').textContent=found.length+' / '+rows.length+' 件';
          lines.innerHTML=found.map(r=>'<div><span>'+esc(r.name)+'<small>'+esc(r.sheet)+' · '+esc(r.id)+'</small></span><b>'+esc(r.skipped?'已符合':r.action)+'</b><span title="'+esc(values(r.from))+'">'+esc(values(r.before||r.from))+'</span><span aria-hidden="true">→</span><span title="'+esc(values(r.to))+'">'+esc(values(r.after||r.to))+'</span></div>').join('')||'无匹配项';
        };
        search.oninput();
        hint.textContent=stamp(task.updated)+(task.submitHold?' · 提交受阻':'');
        const labels={release:'还原占位',close:'关闭任务',reconfigure:'重新配置'};
        for(const op of Object.keys(labels)){
          if(!task.actions?.includes(op)||(op==='reconfigure'&&!reconfigure))continue;
          const b=document.createElement('button');
          b.className='btn';b.dataset.manage=op;b.textContent=labels[op];b.disabled=locked();
          action.before(b);
          b.onclick=async()=>{
            if(busy||seq!==request||locked())return;
            const note=op==='release'?'仅释放本任务未改动的占位表，保留配置清单。':
              (task.status==='closed'?'':'关闭原任务，释放未改动的占位表，保留记录和清单。')+
              (op==='reconfigure'?'将打开当前配置清单，确认范围后才会创建新任务。':'');
            if(!window.confirm(labels[op]+'？\n'+id+(task.change?' · CL '+task.change:'')+'\n'+note))return;
            busy=true;
            const controls=modal.querySelectorAll('button:not(:disabled)');
            controls.forEach(c=>c.disabled=true);
            hint.textContent='正在核对任务和占位…';
            try{
              const result=await api('config/manage',{id,updated:task.updated,action:op,confirm:true});
              if(result?.id!==id)throw Error('任务状态已变化，请刷新');
              managed?.(result);
              if(op==='reconfigure'){modal.close();reconfigure()}
              else await detail(id);
            }catch(e){hint.textContent=e.message}
            finally{busy=false;controls.forEach(c=>c.disabled=false)}
          };
        }
        if(task.canResume||task.status==='running'){
          action.hidden=false;
          action.textContent=task.canResume?'按原任务继续':'查看进度';
          action.disabled=task.canResume&&locked();
          action.onclick=async()=>{
            if(busy||seq!==request)return;
            if(task.canResume&&(locked()||!window.confirm('继续原任务 '+task.id+' 的 '+task.count+' 件配置？')))return;
            action.disabled=busy=true;
            try{
              const result=task.canResume?await api('config/resume',{id,revision:task.revision,confirm:true}):(await api('config/status')).task;
              if(result?.id!==id)throw Error('任务状态已变化，请刷新');
              modal.close();
              follow(result);
            }catch(e){hint.textContent=e.message}
            finally{action.disabled=busy=false}
          };
        }
      }catch(e){if(seq===request)area.textContent=e.message}
    }
    button.onclick=()=>{modal.showModal();list()};
    get('[data-close]').onclick=()=>{if(!busy)modal.close()};
    back.onclick=()=>{if(!busy)list()};
    modal.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
    modal.onclose=()=>{request++};
  }
  return {mount,render};
})();
