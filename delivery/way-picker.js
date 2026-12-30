'use strict';
window.mountWayPicker=function({onChoose}){
  const el=id=>document.getElementById(id);
  const search=el('dwWaySearch'),input=el('dwNewName'),options=el('dwOptions'),chips=el('dwWays');
  const create=el('dwCreateBar'),error=el('dwWayError'),clear=el('dwClearWays');
  const norm=v=>v.normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
  const same=(a,b)=>norm(a)===norm(b);
  const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n};
  const fail=msg=>{error.textContent=msg;error.hidden=!msg};
  let catalog=[],selected=new Set(),recent=new Set(),result=[],mixed=false;
  const find=s=>catalog.find(c=>same(s,c.label)||same(s,c.value)||(c.id&&same(s,c.id)));
  function searchRank(c,q){
    if(!q)return 0;
    if([c.value,c.label,c.id].some(v=>v&&same(v,q)))return 0;
    if([c.value,c.label,c.id,c.kind].some(v=>v&&norm(v).includes(q)))return 1;
    // 允许以“未来的我偶像奖励”找到带书名括号和等级字样的正式途径。
    let n=0;
    const name=norm(c.label);
    for(const ch of q){n=name.indexOf(ch,n);if(n<0)return -1;n++}
    return 2;
  }
  function renderOptions(){
    const q=norm(search.value);
    result=catalog.map(c=>({c,rank:searchRank(c,q)})).filter(x=>x.rank>=0)
      .sort((a,b)=>a.rank-b.rank||Number(recent.has(b.c))-Number(recent.has(a.c)))
      .map(x=>x.c);
    options.replaceChildren();
    if(!result.length)options.append(node('div','未找到已有途径'));
    for(const c of result){
      const line=document.createElement('label');
      const box=document.createElement('input');
      box.type='checkbox';box.checked=selected.has(c);
      box.setAttribute('aria-label',c.label);
      box.addEventListener('change',()=>{if(!pick(c,box.checked))box.checked=false});
      const info=c.kind==='字典'?c.id:c.kind+(c.id?' '+c.id:'');
      line.append(box,node('span',c.label),node('small',info));
      options.append(line);
    }
    options.scrollTop=0;
  }
  function renderSelected(){
    chips.replaceChildren();
    clear.hidden=!selected.size&&!mixed;
    el('dwWayCount').textContent=mixed?'· 保留各项原途径':selected.size?'· '+selected.size:'';
    for(const c of selected){
      const chip=node('button',c.label);
      chip.type='button';chip.title='移除 '+c.label;
      chip.setAttribute('aria-label',chip.title);
      if(c.kind==='新建'||c.kind==='自建')chip.className='wp-custom';
      chip.append(node('span','×'));
      chip.onclick=()=>{pick(c,false);renderOptions()};
      chips.append(chip);
    }
  }
  function pick(c,checked){
    fail('');
    if(checked){
      if(!selected.has(c)&&selected.size>=40){fail('最多选择 40 条途径');return false}
      selected.add(c);onChoose();
    }else selected.delete(c);
    mixed=false;renderSelected();return true;
  }
  function closeNew(){
    create.hidden=true;el('dwSearchBar').hidden=false;input.value='';
    fail('');search.focus();
  }
  function openNew(){
    fail('');el('dwSearchBar').hidden=true;create.hidden=false;
    input.value=search.value.trim();input.focus();input.select();
  }
  function addNew(){
    const label=input.value.trim();
    if(!norm(label)||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>{};；]/u.test(label)||
       /^[=+\-@]|^\d+$/u.test(norm(label))||same(label,'暂无获取途径')){
      fail('请输入有效的途径名称');input.focus();return false;
    }
    const old=find(label);
    const c=old||{value:label,label,kind:'新建',id:''};
    if(!pick(c,true))return false;
    if(!old)catalog.unshift(c);
    recent.add(c);search.value='';closeNew();renderOptions();
    if(old)fail('已有同名途径，已选用');
    return true;
  }
  search.oninput=()=>{fail('');renderOptions()};
  search.onkeydown=e=>{
    if(e.isComposing||e.key!=='Enter')return;
    e.preventDefault();
    if(!result.length){openNew();return}
    if(pick(result[0],true)){search.value='';renderOptions()}
  };
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'){e.preventDefault();addNew()}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeNew()}
  };
  el('dwNewWay').onclick=openNew;el('dwCancelWay').onclick=closeNew;el('dwAddWay').onclick=addNew;
  clear.onclick=()=>{mixed=false;selected.clear();fail('');renderSelected();renderOptions()};
  function reset(ways,values,suggested,keepPrevious=false){
    mixed=keepPrevious;
    catalog=ways.slice();selected=new Set();recent=new Set();
    for(const name of values){
      const item=find(name);
      if(item)selected.add(item);
    }
    for(const name of [...values,...suggested]){
      const c=find(name);if(c)recent.add(c);
    }
    search.value=input.value='';create.hidden=true;el('dwSearchBar').hidden=false;
    fail('');renderSelected();renderOptions();
  }
  function read(){
    if(!create.hidden&&!addNew())return null;
    return [...selected].map(c=>c.value);
  }
  return {reset,read,keepPrevious:()=>mixed};
};
