/* 资源投放列筛选。按每行的展示值精确匹配，同列可并集或交集，列间始终取交集。 */
window.mountDeliveryFilters = function ({root, fields, rows, change, tags, codes, routeAlias}) {
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  };
  const button=(cls,label,click)=>{
    const el=node('button',cls,label);
    el.type='button';el.onclick=click;
    return el;
  };
  const main=root.querySelector('.df-main'), secondary=root.querySelector('.df-secondary');
  const tray=root.querySelector('.df-tray');
  const more=button('btn df-more','更多筛选',()=>{
    secondary.hidden=!secondary.hidden;
    paint();
  });
  more.setAttribute('aria-controls',secondary.id||('df-'+root.dataset.page+'-extra'));
  secondary.id=more.getAttribute('aria-controls');
  const popup=node('div','df-popup');
  popup.hidden=true;
  popup.setAttribute('role','dialog');
  document.body.append(popup);
  const search=node('input','field');
  search.type='search';
  const mode=button('btn btn-xs','',()=>{
    active.all=!active.all;
    update();
  });
  const clear=button('btn btn-xs','清除此列',()=>{
    active.chosen.clear();active.all=false;update();
  });
  const options=node('div','df-options');
  const head=node('div','df-head');
  const title=node('strong');
  const hint=node('span','counter');
  const foot=node('div','df-head');
  head.append(title,clear);
  foot.append(mode,hint,button('btn btn-primary btn-xs','完成',()=>close(true)));
  popup.append(head,search,options,foot);
  let active=null, counts=new Map(), values=[], enabled=[];
  for(const f of fields){
    f.chosen=new Set();
    f.trigger=button('btn df-trigger',f.label,()=>active===f?close(true):open(f));
    f.trigger.dataset.column=f.key;
    f.trigger.setAttribute('aria-haspopup','dialog');
    f.trigger.setAttribute('aria-expanded','false');
    (f.more?secondary:main).append(f.trigger);
  }
  root.querySelector('.df-expand').replaceWith(more);
  function close(restore=false){
    if(!active)return;
    const el=active.trigger;
    active=null;
    el.setAttribute('aria-expanded','false');
    popup.hidden=true;
    if(restore)el.focus({preventScroll:true});
  }
  function position(){
    if(!active)return;
    const r=active.trigger.getBoundingClientRect();
    if(r.bottom<=0||r.top>=innerHeight){close();return;}
    const below=innerHeight-r.bottom-12;
    const above=r.top-12;
    const up=below<290&&above>below;
    popup.style.maxHeight=Math.max(145,up?above:below)+'px';
    popup.style.left=Math.max(8,Math.min(r.left,innerWidth-popup.offsetWidth-8))+'px';
    popup.style.top=up?'auto':(r.bottom+4)+'px';
    popup.style.bottom=up?(innerHeight-r.top+4)+'px':'auto';
  }
  function describe(){
    const f=active;
    mode.hidden=!f.multi;
    mode.textContent=f.all?'同时包含 ⇄':'符合任一 ⇄';
    mode.setAttribute('aria-pressed',String(!!f.all));
    mode.title='点击切换同列多选的匹配规则';
    hint.textContent='已选 '+f.chosen.size+' 项';
    clear.disabled=!f.chosen.size&&!f.all;
  }
  function list(){
    const f=active;
    const kw=search.value.trim().toLowerCase();
    const fragment=document.createDocumentFragment();
    for(const value of values){
      const code=f.route&&codes?codes(value):'';
      if(kw&&!(value+' '+code).toLowerCase().includes(kw))continue;
      const label=node('label');
      const check=node('input');
      check.type='checkbox';check.checked=f.chosen.has(value);
      check.setAttribute('aria-label',value);
      check.onchange=()=>{
        if(check.checked)f.chosen.add(value);
        else f.chosen.delete(value);
        update();
      };
      const text=node('span','',value);
      if(code)text.append(node('small','',code));
      const n=node('span','df-count',counts.get(value)||0);
      n.title='满足其他列条件且包含此项的资源数';
      label.append(check,text,n);
      fragment.append(label);
    }
    if(!fragment.childElementCount)fragment.append(node('div','df-none','无匹配选项'));
    options.replaceChildren(fragment);
    options.scrollTop=0;
    position();
  }
  function open(f){
    close();
    active=f;
    f.trigger.setAttribute('aria-expanded','true');
    popup.setAttribute('aria-label',f.label+'筛选');
    title.textContent=f.label;
    search.placeholder='搜索'+f.label+(f.route&&codes?'、别名或编号':'');
    search.setAttribute('aria-label',search.placeholder);
    search.value='';
    counts=new Map();
    for(const row of rows(f.key)){
      for(const v of new Set(f.read(row))){
        if(v)counts.set(v,(counts.get(v)||0)+1);
      }
    }
    values=[...new Set([...f.chosen,...counts.keys()])];
    values.sort((a,b)=>Number(f.chosen.has(b))-Number(f.chosen.has(a))||
      (counts.get(b)||0)-(counts.get(a)||0)||a.localeCompare(b,'zh-CN',{numeric:true}));
    popup.hidden=false;
    describe();list();
    search.focus({preventScroll:true});
  }
  function matches(row,skip){
    for(const f of enabled){
      if(f.key===skip)continue;
      const vals=f.read(row);
      if(f.all){
        for(const value of f.chosen)if(!vals.includes(value))return false;
      }else if(!vals.some(v=>f.chosen.has(v)))return false;
    }
    return true;
  }
  function paint(){
    const n=enabled.filter(f=>f.more).length;
    more.textContent=(secondary.hidden?'更多筛选':'收起筛选')+(n?' · '+n:'');
    more.classList.toggle('df-on',n>0);
    more.setAttribute('aria-expanded',String(!secondary.hidden));
    for(const f of fields){
      f.trigger.classList.toggle('df-on',!!f.chosen.size);
      f.trigger.textContent=f.label+(f.chosen.size?' · '+f.chosen.size:'');
    }
    const items=tags();
    for(const f of enabled){
      for(const value of f.chosen){
        const alias=f.route&&routeAlias(value);
        const label=alias?alias+' · '+value:value;
        items.push([f.label+(f.all&&f.chosen.size>1?'（全含）':'')+' · '+label,()=>{
          f.chosen.delete(value);
          if(!f.chosen.size)f.all=false;
          update();
        }]);
      }
    }
    tray.hidden=!items.length;
    tray.replaceChildren();
    if(items.length)tray.append(node('span','counter','已筛选'));
    for(const [label,remove] of items){
      const chip=button('df-chip',label,remove);
      chip.title='移除 '+label;
      chip.setAttribute('aria-label',chip.title);
      tray.append(chip);
    }
  }
  function update(){
    enabled=fields.filter(f=>f.chosen.size);
    change();
    if(active){
      describe();
      if(!active.chosen.size)for(const c of options.querySelectorAll('input'))c.checked=false;
      position();
    }
  }
  function reset(){
    close();enabled=[];
    for(const f of fields){f.chosen.clear();f.all=false;}
  }
  // 由已有的页面定位链接或状态卡片设置单列，交给调用方一次性刷新页面。
  function set(key,value){
    const field=fields.find(f=>f.key===key);
    field.chosen=new Set(value?[value]:[]);
    field.all=false;
    enabled=fields.filter(f=>f.chosen.size);
  }
  search.oninput=list;
  popup.onkeydown=e=>{
    if(e.key==='Escape'){e.stopPropagation();close(true);}
    if(!e.isComposing&&e.key==='Enter'&&e.target===search)options.querySelector('input')?.click();
  };
  document.addEventListener('pointerdown',e=>{
    if(active&&!popup.contains(e.target)&&!active.trigger.contains(e.target))close();
  },true);
  document.addEventListener('focusin',e=>{
    if(active&&!popup.contains(e.target)&&!active.trigger.contains(e.target))close();
  });
  window.addEventListener('resize',position);
  window.addEventListener('scroll',position,{passive:true});
  return {matches,paint,reset,close,set};
};

/* 高基数字段使用文本检索，避免在下拉菜单内罗列数千条名称或编号。 */
window.mountResourceSearch=function(input){
  const scope=document.createElement('select');
  scope.className='field df-scope';
  scope.setAttribute('aria-label',input.getAttribute('aria-label')+'范围');
  scope.add(new Option('综合搜索','all'));
  scope.add(new Option('资源名','name'));
  scope.add(new Option('资源 ID','id'));
  const wrapper=document.createElement('div');
  wrapper.className='df-search';
  input.before(wrapper);
  wrapper.append(scope,input);
  const original=input.placeholder;
  function reset(){
    scope.value='all';
    input.placeholder=original;
  }
  scope.onchange=()=>{
    input.placeholder={all:original,name:'输入资源名',id:'输入编号或完整 ID'}[scope.value];
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.focus();
  };
  return {
    reset,
    label:()=>scope.selectedOptions[0].textContent,
    matches(row,kw,full){
      const text=scope.value==='all'?full():scope.value==='name'?row.name:row.id;
      return String(text??'').toLowerCase().includes(kw);
    }
  };
};
