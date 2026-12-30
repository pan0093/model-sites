(()=>{
'use strict';
const notice='此操作仅限本机管理版。分享版可查看、筛选、试用和标注。';
const show=()=>{
 const parent=document.querySelector('dialog[open]')||document.body;
 document.getElementById('localTip')?.remove();
 const b=document.createElement('div'); b.id='localTip';b.setAttribute('role','status');b.textContent=notice;
 b.style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);max-width:90vw;z-index:2147483647;padding:12px 18px;color:#fff;background:#1b3c68;border-radius:7px;box-shadow:0 4px 18px #0003;font:14px/1.5 system-ui;pointer-events:none';
 parent.append(b);setTimeout(()=>b.remove(),3600);
};
const restricted='[data-local],#versions,#configTasks,#configList,#configProgress,#syncBtn,#configureWays,#generateList,#boardConfigure,#boardGenerate,#dwSave,#dwRevoke,#bulkRevoke,#openResolve,#commit,.clp-check,#apply,#generate,#refresh,#diff,#syncClear,#resume,#go';
document.addEventListener('click',e=>{if(e.target.closest(restricted)){e.preventDefault();e.stopImmediatePropagation();show()}},true);
document.addEventListener('submit',e=>{e.preventDefault();e.stopImmediatePropagation();show()},true);
const packet=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'Content-Type':'application/json'}});
const target={branch:'weekly',stage:'CBT1',available:true};
window.viewerRequest=async (name,opts={})=>{
 if(name==='targets')return packet({current:target,targets:[target]});
 if(name==='state'&&!opts.body)return fetch('./data/catalog.json');
 if(name==='furniture'&&!opts.body)return fetch('./data/furniture.json');
 if(name==='version')return packet({...target,scan:false,revision:'snapshot',cycles:true});
 if(name==='config/status')return packet({task:null,listCount:0});
 if(name==='delivery-sync')return packet({state:'仅限本机',message:notice,pending:[],recent:[],cleared:[]});
 if(name==='check')return packet({latest:null,changes:[]});
 show();return packet({error:notice},403);
};
})();

