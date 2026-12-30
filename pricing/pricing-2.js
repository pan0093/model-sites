






const validPriceStep = step => Number.isSafeInteger(step) && step > 0;
function roundByPriceStep(raw, step) {
  return validPriceStep(step) && Number.isFinite(raw) && raw > 0
    ? Math.max(1, Math.round(raw / step)) * step : NaN;
}
const STAR_ROUND_STEPS = [[100000, 500], [10000, 50], [100, 10], [0, 5]]; // [原始价下限, 取整步长]，从大到小
const STAR_ROUND_NOTE = "星钱按位数取整：100 以下取 5 的倍数，100～9,999 取 10，1 万～99,999 取 50，10 万以上取 500（就近）";
let starRoundMode = "site";
function setStarRoundMode(mode) {
  if (mode !== "site" && mode !== "feishu") throw new Error(`未知的星钱取整口径：${mode}`);
  starRoundMode = mode;
}
const getStarRoundMode = () => starRoundMode;
function starRoundStep(x, mode = starRoundMode) {
  if (mode === "feishu") return x >= 100 ? 10 : 5;
  for (const [lo, step] of STAR_ROUND_STEPS) if (x >= lo) return step;
  return 5;
}

function starRound(x, mode = starRoundMode) {
  if (typeof x !== "number" || !Number.isFinite(x)) return x;
  const m = starRoundStep(x, mode);
  return Math.round(x / m + 1e-9) * m;
}

const pcPages={clothing:'服装',furn:'家具',veh:'载具',city:'城市商店',record:'唱片',inst:'乐器',toy:'玩具店',cg:'图鉴好感',life:'生活汇总',fish:'钓鱼',plant:'种植',cook:'烹饪',neighbor:'邻里帮',lifetag:'资源标记',frog:'小贩蛙'};
const pcRelated={
  life:['fish','plant','cook','lifetag','neighbor'], fish:['cook','life','lifetag','neighbor'],plant:['cook','life','lifetag','neighbor'],cook:['fish','plant','life','lifetag','neighbor'],
  clothing:['fish','city','cg'],furn:['city','fish','frog','cg'],neighbor:['lifetag','plant','fish','cook'],lifetag:['fish','cook','plant','neighbor','frog'],
  frog:['lifetag','furn'],cg:['clothing','furn'],city:['clothing','furn']
};

function pcRowMap(data){
  const index={};
  for(const [module,rows] of [['I',data.items],['F',data.furn?.rows],['V',data.veh?.rows],['M',data.record?.rows]]){
    index[module]=Object.fromEntries((rows||[]).map(r=>[r.row,String(module==='M'?r.D:r.A)]));
  }
  return index;
}
function pcRebind(state,from,to){
  if(!state||!from)return state;
  const copy=structuredClone(state);
  for(const [m,old] of Object.entries(from)){
    const items=m==='I'?copy.items:copy.rows?.[m];
    if(!items||!to[m])continue;
    const byId=new Map();
    for(const [pos,id] of Object.entries(to[m]))byId.set(id,byId.has(id)?null:pos);
    const updated={};
    for(const [pos,item] of Object.entries(items)){
      const id=old[pos],key=id?byId.get(id):pos;
      if(!key||Object.hasOwn(updated,key))throw Error('原商品 '+m+' / '+(id||pos)+' 缺失或重复，保留原存档，请核对行映射');
      updated[key]=item;
    }
    if(m==='I')copy.items=updated;else copy.rows[m]=updated;
  }
  return copy;
}

function pcDraftFields(s){
  s??={};
  return {cells:s.cells||{},items:s.items||{},rows:{F:{},V:{},Y:{},M:{},...s.rows},
    furnSchedule:s.furnSchedule||[],cbt1FurnitureEdits:s.cbt1FurnitureEdits||{},
    tierK:s.tierK||{},follow:s.follow||{},pricingInputs:s.pricingInputs||{}};
}
function pcDraftEqual(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k)&&pcDraftEqual(a[k],b[k]));
}
function pcDraftChoice(draft,version){
  if(!version?.saved)return 'resume';
  if(!draft)return 'formal';
  const {saved,revision}=version,base=pcDraftFields(draft.round);
  const sameTime=!!saved.savedAt && draft.lastSave?.at===saved.savedAt;
  if(sameTime && draft.round){
    if(Object.hasOwn(draft,'draftBaseRevision')){
      if(revision && draft.draftBaseRevision===revision)return 'resume';
    }else{

      const formal=pcDraftFields(saved.state);
      if(['cells','items','rows','furnSchedule','cbt1FurnitureEdits'].every(k=>pcDraftEqual(base[k],formal[k])))return 'resume';
    }
  }
  const current=pcDraftFields(draft);
  if(pcDraftEqual(current,pcDraftFields(saved.state)) || (draft.round && pcDraftEqual(current,base)))return 'formal';
  return 'protect';
}
function pcFromFormal(version,clothRevision,previous={}){

  const local={...previous};
  for(const k of [...Object.keys(pcDraftFields()),'pricingRules','rowMap','undoHistory','exported','baseOf',
    'conflicts','staleFrom','reconcile','migratedFrom','migratedAt'])delete local[k];
  const r=version.saved,s=structuredClone(r.state);
  return {...local,...s,schema:4,rev:clothRevision,fromFormal:true,draftBaseRevision:version.revision,
    round:structuredClone(pcDraftFields(s)),lastSave:{at:r.savedAt,name:r.name,file:''}};
}
function pcScope(page){
  if(page==='all')return Object.keys(pcPages);
  if(!Object.hasOwn(pcPages,page))throw Error('未知页签');
  return [page,...(pcRelated[page]||[])];
}
function pcValidateRule(rule){
  if(!rule||typeof rule!=='object'||Array.isArray(rule))throw Error('规则格式不正确');
  if((rule.original===true||rule.defaultStep===true)&&Object.keys(rule).length===1)return rule;
  for(const [key,value] of Object.entries(rule)){
    if(!['mult','step','threshold','high','second','last','min','max','tail','fixed','direction'].includes(key)||!Number.isFinite(value)||value>1e9||value<(['tail','direction'].includes(key)?0:0.000001)||key!=='mult'&&!Number.isSafeInteger(value))
      throw Error('请检查倍率、取整步长和价格范围');
  }
  if(rule.fixed!=null&&Object.keys(rule).length!==1)throw Error('单品固定价不能与其他步骤并用');
  if(rule.fixed==null&&!rule.step)throw Error('缺少首段步长');
  if((rule.threshold==null)!==(rule.high==null)||(rule.second==null)!==(rule.last==null)||rule.second!=null&&!(rule.second>rule.threshold))throw Error('请成对填写分段起点和步长，第二、三段起点须递增');
  if(rule.min>rule.max||rule.tail>9||rule.direction>2)throw Error('请核对价格上下限和尾数');
  return rule;
}
function pcCalculate(raw,rule,original){
  if(!rule||rule.original||rule.defaultStep)return original;
  if(rule.fixed!=null)return rule.fixed;
  if(!Number.isFinite(raw)||raw<=0||!Number.isFinite(original))return original;
  const value=raw*(rule.mult??1);
  const step=value>=rule.second?rule.last:value>=rule.threshold?rule.high:rule.step;
  const rounded=rule.direction===1?Math.floor(value/step+1e-9):rule.direction===2?Math.ceil(value/step-1e-9):Math.round(value/step+1e-9);
  const price=Math.max(1,rounded)*step;
  const pretty=rule.tail==null?price:Math.max(rule.tail||10,Math.round((price-rule.tail)/10)*10+rule.tail);
  const result=Math.min(rule.max??Infinity,Math.max(rule.min??0,pretty));
  if(!Number.isSafeInteger(result))throw Error('定价结果超出范围');
  return result;
}
function pcRuleId(page,tier,currency){return [page,tier,currency].join('|');}
function pcRuleFor(rules,key,id){
  const group=rules?.groups?.[key];
  return group?.exceptions?.[id]??group?.rule;
}

const pcFactorKey=(key,id)=>JSON.stringify([key,String(id)]);
const pcFactorFor=(book,key,id)=>book?.factors?.[pcFactorKey(key,id)]??1;
const pcFactorValid=k=>Number.isFinite(k)&&k>0&&k<=1e9;
function pcFactorSuggestion(row){
  const rule=row.rule;
  if(rule?.fixed!=null||row.manual||row.final||row.locked)return null;
  const custom=rule?.step&&!row.ruleCell||rule?.mult||rule?.direction||rule?.tail!=null;
  const base=(custom?row.raw:row.factorBase??row.raw)*(rule?.mult??1);
  if(!(base>0&&Number.isFinite(base)&&row.latest>0&&Number.isFinite(row.latest)))return null;
  const factor=row.latest/base;
  if(!pcFactorValid(factor))return null;
  const nearest=Number(factor.toPrecision(10));
  if(custom){

    const step=row.latest>=rule.second?rule.last:row.latest>=rule.threshold?rule.high:rule.step;
    const center=Math.round(row.latest/step)*step;
    for(const price of [row.latest,center,center-step,center+step]){
      for(const epsilon of [0,1e-7,-1e-7]){
        const k=Number(((price+epsilon*step)/base).toPrecision(13));
        if(pcFactorValid(k)&&pcCalculate(row.raw*k,rule,row.plan)===row.latest)return k;
      }
    }
  }
  return nearest;
}
function pcValidateBook(book){
  if(!book||book.schema!==1||!Array.isArray(book.history)||!book.groups||!book.pending)throw Error('定价规则版本不兼容');
  if(book.factors!=null&&(typeof book.factors!=='object'||Array.isArray(book.factors)))throw Error('单品调价系数格式不正确');
  for(const [token,k] of Object.entries(book.factors||{})){
    let range;
    try{range=JSON.parse(token);}catch{}
    if(!Array.isArray(range)||range.length!==2||!range[1]||typeof range[0]!=='string'||!Object.hasOwn(pcPages,range[0].split('|')[0])||!pcFactorValid(k))
      throw Error('单品范围或调价系数无效');
  }
  for(const [uid,rule] of Object.entries(book.cg||{})){
    if(!/^cg:(?:\d+-(?:N|R|SR|SSR):收藏分|\d+:好感):$/.test(uid)||!rule||
      !(rule.mode==='follow'||rule.mode==='fixed'&&Number.isSafeInteger(rule.value)&&rule.value>0&&rule.value<=99999||
        rule.mode==='ratio'&&Number.isFinite(rule.factor)&&rule.factor>0&&rule.factor<=20||
        rule.mode==='offset'&&Number.isSafeInteger(rule.delta)&&Math.abs(rule.delta)<=50))throw Error('图鉴规则或字段无效');
  }
  for(const [key,g] of Object.entries(book.groups)){
    if(!Object.hasOwn(pcPages,key.split('|')[0])||!g.exceptions||!Array.isArray(g.waiting))throw Error('规则范围不完整');
    if(g.parameter&&!/^inst-round-[a-zA-Z]+$/.test(g.parameter))throw Error('取整参数与规则不匹配');
    pcValidateRule(g.rule);
    for(const r of Object.values(g.exceptions))pcValidateRule(r);
  }
  return book;
}

function pcClearPending(book,key,rows,chosen){
  const legacy=key&&book.pending[key];
  for(const row of rows){
    if(chosen.includes(row.id))delete book.pending[row.uid];
    else if(legacy&&row.uid)book.pending[row.uid]??=legacy;
  }
  if(legacy)delete book.pending[key];
}
function pcNextBook(book,key,rule,rows,chosen,note,single=false){
  const result=structuredClone(book??{schema:1,groups:{},pending:{},history:[]});
  const old=result.groups[key],exceptions={...old?.exceptions},waiting=(old?.waiting||[]).filter(id=>!rows.some(r=>r.id===id));
  pcValidateRule(rule);
  if(!Object.hasOwn(pcPages,key.split('|')[0])||!chosen.length||chosen.some(id=>!rows.some(r=>r.id===id)))throw Error('请先核对规则范围');
  if(rule.fixed!=null&&chosen.length!==1)throw Error('固定价仅适用于单件商品');
  if(rule.fixed!=null||single) {
    if(chosen.length!==1)throw Error('单品范围限一件商品');
    Object.assign(exceptions,old?.exceptions);exceptions[chosen[0]]=rule;
    result.groups[key]={...(old?.parameter?{parameter:old.parameter}:{}),only:old?.only??!old,rule:old?.rule??{original:true},exceptions,waiting:(old?.waiting||[]).filter(id=>id!==chosen[0])};
  }else{
    for(const id of chosen)delete exceptions[id];
    for(const r of rows)if(!chosen.includes(r.id)){
      exceptions[r.id]=pcRuleFor(book,key,r.id)??{original:true};
      if(!old?.exceptions?.[r.id]||old.waiting.includes(r.id))waiting.push(r.id);
    }
    result.groups[key]={rule,exceptions,waiting};
  }
  pcClearPending(result,key,rows,chosen);
  result.history.unshift({key,at:new Date().toISOString(),rule,chosen,note,single:single||rule.fixed!=null});
  return pcValidateBook(result);
}
function pcInfer(samples){
  const valid=samples.filter(x=>!x.manual&&Number.isFinite(x.raw)&&x.raw>0&&Number.isFinite(x.target)&&x.target>0);
  const count=valid.length,distinct=new Set(valid.map(x=>x.raw)).size;
  const rank=[1,5,10,50,100,500,1000,2000,5000].map(step=>({step,hits:valid.filter(x=>pcCalculate(x.raw,{step},x.target)===x.target).length})).sort((a,b)=>b.hits-a.hits);
  const exact=rank.filter(r=>r.hits===count);
  const fixed=distinct>=2&&new Set(valid.map(x=>x.id)).size===1&&new Set(valid.map(x=>x.target)).size===1;
  const multiplier=valid[0]?.target/valid[0]?.raw;
  const mult=distinct>=2&&Number.isFinite(multiplier)&&Math.abs(multiplier-1)>1e-5&&valid.every(x=>Math.abs(x.raw*multiplier-x.target)<1e-5)?multiplier:null;
  const pretty=[];
  if(distinct>=3&&!exact.length){
    for(const {step} of rank)for(const tail of [0,5,8,9])
      if(valid.every(x=>pcCalculate(x.raw,{step,tail},x.target)===x.target))pretty.push({step,tail});
  }
  const probe=exact.length>1?[1.1,1.25,1.4,1.6,1.75,2.25].map(k=>Math.round(valid[0]?.raw*k))
    .find(price=>price>0&&new Set(exact.map(r=>pcCalculate(price,{step:r.step},price))).size>1):null;
  return {pretty,probe,rank,count,distinct,step:distinct>=2&&exact.length===1?exact[0].step:null,fixed:fixed?valid[0].target:null,mult};
}
function pcMerge(entries){
  const map=new Map();
  for(const entry of entries){
    const key=entry.target||entry.uid;
    const prior=map.get(key);
    if(!prior){map.set(key,{...entry,links:[entry]});continue;}
    prior.links.push(entry);
    if(prior.plan!==entry.plan||prior.currency!==entry.currency||prior.latest!==entry.latest){
      prior.kind='conflict';prior.reason='关联页建议不一致，需统一口径';prior.blocked=true;
    }else if(entry.blocked){prior.blocked=true;prior.kind=entry.kind;prior.reason=entry.reason;}
  }
  return [...map.values()];
}

function pcResolveLinks(rows,book){
  for(const row of rows){
    const pending=row.links.map(x=>book?.pending?.[x.uid]).find(Boolean);
    if(pending){
      row.kind='blocked';row.blocked=true;row.reason='待补规则 · '+pending.note;
      continue;
    }
    const rule=row.links.map(x=>book?.owners?.[x.uid]).find(Boolean);
    if(!rule)continue;
    const preferred=row.links.find(x=>x.uid===rule.owner);
    if(!preferred||row.links.some(x=>!rule.members.includes(x.uid)||x.currency!==rule.currency||x.latest!==preferred.latest)){
      row.kind='blocked';row.blocked=true;row.reason='已确认的关联来源缺失或条件变化，请重新核对';
      continue;
    }
    row.plan=preferred.plan;row.trial=preferred.trial;
    row.reason='按已确认的'+pcPages[preferred.page]+'口径 · '+preferred.reason;
    row.kind=preferred.kind;row.blocked=preferred.blocked;
    if(row.links.some(x=>x.blocked&&x.kind!=='conflict'&&x!==preferred)&&row.kind!=='same'){
      row.blocked=true;row.kind='blocked';row.reason='关联来源尚未核实，暂缓落表';
    }
  }
  return rows;
}
function pcHandoff(branch,revision,rows){
  if(!revision||!['main','weekly'].includes(branch))return [];
  return rows.filter(r=>r.kind==='list'&&r.target&&!r.blocked&&r.plan!==r.latest&&r.branch===branch&&r.evidence).map(r=>({
    branch,revision,target:r.target,current:r.latest,plan:r.plan,currency:r.currency,name:r.name,source:r.evidence,accepted:true,
    businessKey:r.uid,field:r.field,shop:r.shop,goods:r.goods,check:r.cl,blockingReason:null,
    pairedFields:r.table==='Shop.Goods'?['Price','PriceAmount']:[],
    pages:[...new Set(r.links.map(x=>x.page))]
  }));
}

const prKey=r=>r.target||r.uid;
function prBasis(r){
  return {
    现配:r.latest,正式规划:r.plan,币种:r.currency,
    直接依据:r.links.map(x=>[x.uid,x.plan,x.raw,x.step,x.auto,x.settled,x.manual,x.final,x.locked,x.rule,x.dependencies]).sort((a,b)=>a[0].localeCompare(b[0]))
  };
}
function prChanges(before,after){
  return Object.keys(after).filter(k=>JSON.stringify(before?.[k])!==JSON.stringify(after[k]));
}
function prRisk(r,page){
  const local=page==='all'||r.links.some(x=>x.page===page);
  const verified=r.target&&r.evidence&&r.latest!=null&&r.latest!==''&&!r.blocked;
  const protectedValue=r.links.some(x=>x.manual||x.final||x.locked||x.rule?.fixed!=null||Number.isFinite(x.trial)&&x.trial!==x.plan);
  const low=!!(local&&verified&&!protectedValue&&!r.pending&&(
    r.kind==='fact'||r.kind==='update'&&r.input&&r.cell||
    r.kind==='list'&&(r.confirmed||r.step)&&(!r.protect||r.confirmed)));
  return {local,protectedValue,low};
}
function prAlternatives(base,value){
  if(!Number.isSafeInteger(value)||value<1||value>99999||!(base>0))return [];
  const result=[];
  for(let d=1;d<=10;d++){
    const p=Math.round(value*d/base);
    if(p>0&&p<=20&&Math.round(base*(p/d))===value){
      result.push({mode:'ratio',factor:p/d,label:'跟随建议 × '+p+(d===1?'':'/'+d)});
      break;
    }
  }
  const delta=value-base;
  if(delta&&Math.abs(delta)<=50&&delta%5===0)
    result.push({mode:'offset',delta,label:'跟随建议 '+(delta>0?'+ ':'− ')+Math.abs(delta)});
  return result;
}
function prDecision(r,choice,live=false,include=false,fix=false){
  const fact=r.kind==='fact'||r.kind==='same'&&r.old!==r.latest;
  const available=r.latest!=null&&r.latest!==''&&(typeof r.latest!=='number'||Number.isFinite(r.latest));
  const useLive=live||choice?.mode==='live'||r.kind==='update'&&!choice;
  if(fact)return {mode:'fact',value:r.latest,label:'采纳现状',dest:'更新网站现状'};
  if(useLive){
    const protectedBy=r.protectedValue?'手填、定稿、固定值或已有试算':choice&&choice.mode!=='live'?'已单独调整':'';
    if(!available)return {skip:'缺少可用现配置'};
    if(protectedBy&&!include&&choice?.mode!=='live')return {skip:protectedBy,allow:true};
    const canFix=!!(live&&r.page==='cg'&&!r.confirmed&&!r.pending&&!protectedBy&&!choice&&r.protect);
    if(canFix&&fix)return {mode:'fixed',value:r.latest,label:'固定为本次现配',dest:'保存固定值',canFix};
    return {mode:'live',value:r.latest,label:'使用现配置',dest:'带入试算',canFix};
  }
  if(choice)return choice;
  if(r.kind==='list'&&!r.pending)return {mode:'list',value:r.plan,label:'沿用正式规划',dest:'待落表清单'};
  return {mode:'follow',value:r.plan,label:r.page==='cg'?'采纳本档建议':'沿用现有计算',dest:'保存规划规则'};
}
function prFilter(rows,filters,except=''){
  const active=Object.entries(filters).filter(([key,values])=>key!==except&&values.length);
  return rows.filter(r=>active.every(([key,values])=>values.includes(r.facets[key])));
}
function prSelect(set,items,op){
  if(op==='only')set.clear();
  for(const r of items)if(r.selectable)op==='none'?set.delete(r.i):set.add(r.i);
  return set;
}




const TIER_ROWS = [106, 107, 108, 109, 110]; // 110 = 精品·星钱低档（2026-11-05 拆档新增）
const ANCHOR_ROWS = [148, 149, 150, 151, 153];
const PART_ROWS = Array.from({ length: 25 }, (_, i) => 120 + i); // 120..144（144 = 面部特征，2026-11-13）
const BEAUTY_ROWS = [137, 138, 139, 140, 141, 142, 143, 144];
const PRICE_ROWS = [106, 172]; // J106:J172
const MISC_CELLS = ["B112", "B113", "B114", "B116", "B118"];

const num = (x) => (typeof x === "number" ? x : x === "" || x == null ? NaN : /%$/.test(String(x).trim()) ? Number(String(x).trim().slice(0, -1)) / 100 : Number(x));
const isNum = (x) => typeof x === "number" && Number.isFinite(x);
const blank = (x) => x === "" || x == null;
const median = (a) => {
  if (!a.length) return NaN;
  const s = [...a].sort((p, q) => p - q), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ci = (s) => String(s ?? "").toLowerCase();

const gapLabel = (dev, tol) => (Math.abs(dev) <= tol + 1e-12 ? "通过" : (dev > 0 ? "高于目标 " : "低于目标 ") + (Math.round(Math.abs(dev) * 1000 + 1e-9) / 10).toFixed(1) + "%");

function paramsFromCells(get) {
  const tiers = TIER_ROWS.map((r) => ({ row: r, name: get(`A${r}`), cur: get(`B${r}`), target: num(get(`D${r}`)), ref: num(get(`F${r}`)) }));
  const parts = PART_ROWS.map((r) => ({ row: r, name: get(`A${r}`), slot: get(`B${r}`), C: get(`C${r}`), D: get(`D${r}`), E: get(`E${r}`), G: get(`G${r}`), note: get(`H${r}`) }));
  const prices = [];
  for (let r = 106; r <= 172; r++) { const v = get(`J${r}`); if (isNum(v)) prices.push(v); }

  const tierK = {};
  for (const col of ["M", "N", "O", "P", "Q"]) {
    const tier = get(`${col}119`); if (!tier) continue;
    for (let r = 120; r <= 144; r++) { const part = get(`A${r}`), k = get(`${col}${r}`); if (part && k !== "" && k != null) tierK[`${tier}|${part}`] = num(k); }
  }
  const fTable = [];
  for (let r = 59; r <= 63; r++) fTable.push({ row: r, level: get(`E${r}`), f: get(`F${r}`) });
  return {
    perMinute: num(get("B2")), saltRatio: num(get("L2")), tolerance: num(get("F2")),
    lambda: num(get("B112")), cBeauty: num(get("B113")), upper: num(get("B114")), single: num(get("B116")), beta: num(get("B118")),
    tiers, parts, prices, fTable, tierK, b152: num(get("B152")),
  };
}

function derivedW(p, part) {
  const c = part.C, d = part.D, e = part.E;
  if (![c, d, e].every(isNum)) return "";
  return Math.round(c ** (1 - p.lambda) * d ** p.lambda * e * 100 + 1e-9) / 100;
}

function compute(p, items) {
  const lower = 1 - p.upper;
  const partW = new Map(p.parts.map((x) => [x.name, x.G]));
  const byName = (n) => p.parts.find((x) => x.name === n);
  const stdWeight = num(byName("连体")?.G) + num(byName("鞋子")?.G) + num(byName("袜子")?.G); // B117
  const beauty = new Set(BEAUTY_ROWS.map((r) => p.parts.find((x) => x.row === r)?.name).filter(Boolean));
  const fMap = new Map(p.fTable.map((x) => [x.level, x.f]));
  const tierInfo = new Map();
  for (const t of p.tiers) {
    const conv = t.cur === "星钱" ? p.perMinute : t.cur === "盐晶石" ? 1 / p.saltRatio : NaN;

    const ref = isNum(t.ref) ? t.ref : stdWeight;
    tierInfo.set(t.name, { ...t, conv, refUsed: ref, unit: t.target * conv / ref });
  }
  const validSuite = (ab) => !blank(ab) && !/｜(备选|散件|待定)/.test(ab);

  const ltSuites = new Set(), rtSuites = new Set();
  for (const it of items) {
    if (blank(it.AB)) continue;
    const fam = ci(it.P);
    if (fam.startsWith("earringlt")) ltSuites.add(it.AB);
    if (fam.startsWith("earringrt")) rtSuites.add(it.AB);
  }

  const famS = new Map();
  for (const it of items) if (!blank(it.P) && !blank(it.S) && !famS.has(it.P)) famS.set(it.P, num(it.S));
  const seen = new Set();
  const out = items.map((it) => {
    const F = it.F, R = it.R, O = it.O;
    const T = F === "平价" ? "平价" : F === "精品" ? (R === "盐晶石档" ? "精品·盐晶石档" : R === "星钱低档" ? "精品·星钱低档" : "精品·星钱高档") : F === "轻奢" ? "轻奢" : "";
    const g = partW.has(O) ? partW.get(O) : undefined;

    const kraw = p.tierK ? p.tierK[`${T}|${O}`] : undefined;
    const kf = isNum(kraw) ? kraw : 1;
    const U = g === undefined ? "" : (blank(g) ? 0 : num(g)) * kf;
    let V;
    let Vsrc = "默认";
    if (!blank(it.S)) { V = num(it.S); Vsrc = "本行"; }
    else if (!blank(it.P) && famS.has(it.P)) { V = famS.get(it.P); Vsrc = "同款换色"; }
    else if (O === "上衣") V = p.upper;
    else if (O === "下装") V = lower;
    else if (O === "首饰" && ci(it.P).startsWith("earring")) V = validSuite(it.AB) && ltSuites.has(it.AB) && rtSuites.has(it.AB) ? 0.5 : p.single;
    else V = 1;
    const fv = fMap.get(it.D);
    const W = fMap.has(it.D) && isNum(fv) ? fv : 1;
    const Y = T === "" ? "" : T === "平价" || T === "精品·星钱高档" || T === "精品·星钱低档" ? "星钱" : "盐晶石";
    const weight = U === "" ? NaN : U * V * W * (beauty.has(O) ? p.cBeauty : 1);

    const saltW = U === "" ? NaN : (U * W * (beauty.has(O) ? p.cBeauty : 1)) ** p.beta * V;
    let X = "";
    if (T !== "" && U !== "") {
      const ti = tierInfo.get(T);
      X = ti.unit * (Y === "盐晶石" ? saltW : weight);
    }
    let Z = "";
    if (X !== "") {
      if (Y === "星钱") Z = starRound(X); // 按位数取整（D-304，网站为准；飞书 Z 列仍是 ≥100 取 10、<100 取 5）
      else Z = roundSalt(X, p.prices);
    }
    let AC = 0;
    if (it.E === "是" && validSuite(it.AB) && (T === "精品·盐晶石档" || T === "轻奢") && U !== "") {
      const key = `${ci(it.P)}\u0000${ci(it.AB)}`;
      if (!seen.has(key)) { seen.add(key); AC = saltW; }
    } else if (it.E === "是" && !blank(it.AB)) {

      seen.add(`${ci(it.P)}\u0000${ci(it.AB)}`);
    }
    return { T, U, V, Vsrc, W, X, Y, Z, AC };
  });
  return { rows: out, summary: summarize(p, items, out, tierInfo, stdWeight) };
}

function roundSalt(x, prices) {
  let k = -1;
  for (let i = 0; i < prices.length; i++) if (prices[i] <= x) k = i; else break;
  if (k < 0) k = 0;
  const lo = prices[k], hi = prices[Math.min(k + 1, prices.length - 1)];
  return x > Math.sqrt(lo * hi) ? hi : lo;
}

function summarize(p, items, out, tierInfo, stdWeight) {
  const sel = (fn) => out.map((o, i) => [o, items[i]]).filter(([o, it]) => fn(o, it));
  const med = (tier, part) => {
    const v = sel((o, it) => o.T === tier && it.O === part && it.E === "是" && isNum(o.Z)).map(([o]) => o.Z);
    return v.length ? median(v) : 0;
  };

  const stdSet = (tier, borrow) => {
    const d = med(tier, "连体"), u = med(tier, "上衣") + med(tier, "下装");
    const core = d === 0 ? u : u === 0 ? d : (d + u) / 2;
    const has = (part) => sel((o, it) => o.T === tier && it.O === part && it.E === "是" && isNum(o.Z)).length > 0;
    const foot = (part) => (has(part) || !borrow ? med(tier, part) : med(borrow, part) * (t(tier).target / t(borrow).target));
    return core + foot("鞋子") + foot("袜子");
  };
  const suiteAvg = (tier, col) => {
    const rows = sel((o) => o.T === tier && o.AC > 0);
    const n = new Set(rows.map(([, it]) => String(it.AB ?? ""))).size;
    if (!n) return "";
    return rows.reduce((s, [o]) => s + (col === "AC" ? o.AC : num(o.Z)), 0) / n;
  };
  const t = (n) => tierInfo.get(n);
  const anchors = [
    { key: "平价标准一套", unit: "星钱", target: t("平价").target * t("平价").conv, theory: t("平价").unit * stdWeight, actual: stdSet("平价") },
    { key: "精品·星钱高档标准一套", unit: "星钱", target: t("精品·星钱高档").target * t("精品·星钱高档").conv, theory: t("精品·星钱高档").unit * stdWeight, actual: stdSet("精品·星钱高档") },
    { key: "精品·盐晶石档平均全套", unit: "盐晶石", target: t("精品·盐晶石档").target * t("精品·盐晶石档").conv, actual: suiteAvg("精品·盐晶石档", "Z") },
    { key: "轻奢平均全套", unit: "盐晶石", target: t("轻奢").target * t("轻奢").conv, actual: suiteAvg("轻奢", "Z") },
    { key: "精品·星钱低档标准一套", unit: "星钱", target: t("精品·星钱低档").target * t("精品·星钱低档").conv, theory: t("精品·星钱低档").unit * stdWeight, actual: stdSet("精品·星钱低档", "精品·星钱高档") },
  ];
  for (const a of anchors) {
    a.dev = isNum(a.actual) && a.target ? a.actual / a.target - 1 : "";
    a.pass = a.dev === "" ? "" : gapLabel(a.dev, p.tolerance);
  }
  const salt = sel((o, it) => o.T === "精品·盐晶石档" && it.E === "是" && isNum(o.Z)).map(([o]) => o.Z);
  return {
    stdWeight,
    tiers: Object.fromEntries([...tierInfo].map(([k, v]) => [k, { unit: v.unit, conv: v.conv, ref: v.refUsed, target: v.target }])),
    liveRef: { "平价": stdWeight, "精品·星钱高档": stdWeight, "精品·星钱低档": stdWeight, "精品·盐晶石档": suiteAvg("精品·盐晶石档", "AC"), "轻奢": suiteAvg("轻奢", "AC") },
    anchors,
    d152: salt.length ? p.b152 / median(salt) : "",
  };
}




function suiteTotals(items, rows) {
  const acc = new Map();
  const zero = () => ({ 星钱: 0, 盐晶石: 0 });
  items.forEach((it, i) => {
    if (blank(it.AB)) return;
    const s = acc.get(it.AB) ?? { shared: zero(), dress: zero(), ul: zero(), hasDress: false, hasUL: false, n: 0, released: 0 };
    const o = rows[i];
    const part = it.O === "连体" ? "dress" : it.O === "上衣" || it.O === "下装" ? "ul" : "shared";
    if (part === "dress") s.hasDress = true; if (part === "ul") s.hasUL = true;
    if (isNum(o.Z) && (o.Y === "星钱" || o.Y === "盐晶石")) s[part][o.Y] += o.Z;
    s.n++; if (it.E === "是") s.released++;
    acc.set(it.AB, s);
  });
  const m = new Map();
  for (const [k, s] of acc) {
    const add = (a, b) => ({ 星钱: a.星钱 + b.星钱, 盐晶石: a.盐晶石 + b.盐晶石 });
    const lookD = add(s.shared, s.dress), lookU = add(s.shared, s.ul);
    let t;
    if (s.hasDress && s.hasUL) {
      const vD = lookD.星钱 + lookD.盐晶石 * 1e6, vU = lookU.星钱 + lookU.盐晶石 * 1e6;
      t = { ...(vD >= vU ? lookD : lookU), looks: { 连体款: lookD, 上下装款: lookU } };
    } else t = add(add(s.shared, s.dress), s.ul);
    t.n = s.n; t.released = s.released;
    m.set(k, t);
  }
  return m;
}



const PREMIUM_INPUTS = {
  "premium.target": { v:210, label:"精品套装定价基准（元）" },
  "premium.factor": { v:3.05, label:"精品星钱折价系数" },
  "premium.power": { v:0.95, label:"精品星钱总指数" }
};

function premiumParams(get) {
  const read = key => {
    const v = Number(get(key));
    return Number.isFinite(v) && v>0 ? v : PREMIUM_INPUTS[key].v;
  };
  return {target:read("premium.target"),factor:read("premium.factor"),power:read("premium.power"),
    base:150, rate:Number(get("B47"))||100, pivot:Number(get("B48"))||2000, cityRate:Number(get("B175"))||10};
}
function premiumBand(t) {
  return t==="精品·星钱低档" ? "精品·原星钱低档" : t==="精品·星钱高档" ? "精品·原星钱高档" : t;
}
function premiumQuote(it, original, cfg, prices, cityPrice) {
  if(it.F!=="精品") return original;
  const routes=it.methods || [];
  const city=routes.includes("城市商店");
  const sale=city||routes.includes("服装店")||routes.includes("美妆店");
  const currency=city?"城市币":original.Y;
  const source=city?cityPrice:original.Z;
  const star=city?source*cfg.cityRate:source;
  const premium={currency,source,sale,city,cfg,original};
  if(!(source>0) || (!city&&!(original.X>0))) return {...original,premium,X:"",Y:"盐晶石",Z:""};
  const scale=cfg.target/cfg.base;
  const X=currency==="盐晶石" ? scale*source :
    scale*(star/cfg.rate)*cfg.factor*(star/cfg.pivot)**(cfg.power-1);
  return {...original,premium,X,Y:"盐晶石",Z:roundSalt(X,prices)};
}
function pricePremiumCatalog(items, rows, cfg, prices, city, tune) {
  const index = new Map();
  city.items.forEach((x,i)=>{
    if(x.g.rule==="服饰")index.set(String(x.g.gainId),i);
  });
  const r=city.res;
  r.saltTotal=0;
  const result=items.map((it,i)=>{
    const j=index.get(String(it.A));
    const row=premiumQuote(it,rows[i],cfg,prices,r.price[j]);
    const isCity=row.premium?.city;
    if(Number.isFinite(row.Z)) row.Z=tune(row,it,isCity?city.items[j]?.g:null);
    if(isCity && j!==undefined) {
      const g=city.items[j].g;
      const old=Number.isFinite(r.price[j])?r.price[j]:0;
      r.total-=old;
      if(g.status==="资源齐") r.readyTotal-=old;
      if(g.status==="暂缺") r.pendingTotal-=old;
      city.items[j].premium=row;
      r.price[j]=row.Z;
      if(Number.isFinite(row.Z))r.saltTotal+=row.Z;
    }
    return row;
  });
  r.balance=r.budget-r.total;
  r.days=city.cp.daily>0?r.total/city.cp.daily:NaN;
  return result;
}

function premiumStats(items,rows) {
  const sets=new Map(), products=[];
  items.forEach((it,i)=>{
    const r=rows[i];
    if(!r.premium)return;
    const counted=r.premium.sale && r.Z>0;
    if(counted)products.push({id:it.A, name:it.B, suite:it.suite, tier:r.T,
      old:r.premium.source, oldCurrency:r.premium.currency, cur:r.Y, price:r.Z, methods:it.methods});
    if(!it.suite)return;
    const group=sets.get(it.suite)||{id:it.suite,valid:true,total:0,n:0};
    group.valid=group.valid && counted;
    if(counted)group.total+=r.Z;
    group.n++;
    sets.set(it.suite,group);
  });
  const suites=[...sets.values()].filter(x=>x.valid);
  const total=suites.reduce((s,x)=>s+x.total,0);
  return {products,suites,total,average:suites.length?total/suites.length:0};
}
const PREMIUM_SUITE_SERIES = new Set(['R002','R003','R005','R100','R013','R014','R019','R020','R021']);
const PREMIUM_ART_LOOKS = [
  ['嘎嘎乐', ['hair_common_00102_01','upper_shirt_00201_01','feet_sport_00101_01','socks_short_00201_01',
    'eye_common_00102_01','eyebrow_common_00107_01','mouth_common_00101_06','earring_star_00101_01','lens_common_00102_01']],
  ['守护未满',['hair_common_00121_01','upper_waistcoat_00202_01','lower_capri_00302_01','feet_hightop_00105_01','earring_earbob_00103_01']],
  ['银调礼韵',['upper_suit_00304_01','lower_skirt_00801_01','socks_middle_00302_01','feet_leathershoes_00302_01']],
  ['银调礼序',['upper_suit_00305_01','lower_trousers_00106_01','feet_leathershoes_00303_01']],
  ['怪趣酷仔',['upper_shirt_00206_01','lower_trousers_00703_01','feet_sport_00306_01','faceupper_sunglass_00104_01','wristlt_guard_00108_01']],
  ['怪趣辣妹',['dress_bubble_00102_01','socks_long_00201_01','feet_sport_00107_01']],
  ['甜心未满',['dress_belted_00101_01','socks_long_00202_01','hand_common_00501_01']]
];
function premiumPosition(items, catalog) {
  const suits=new Set(), ids=new Set(), art=[];
  for(const s of Object.values(catalog.suites)) {
    if(s.rarity!=='精品' || !PREMIUM_SUITE_SERIES.has(s.series)) continue;
    suits.add(s.id);
    for(const id of s.members) ids.add(id);
  }
  const singles=new Map(items.filter(it=>it.F==='精品'&&!it.suite).map(it=>[it.asset,it]));
  for(const [title,assets] of PREMIUM_ART_LOOKS) {
    const members=assets.map(a=>singles.get(a)).filter(Boolean);
    if(!members.length)continue;
    art.push({title,members,expected:assets.length});
    for(const it of members)ids.add(it.A);
  }
  return {suits,ids,art};
}
function premiumPromotionRows(items,scope,edits,round) {
  return items.filter(it => !it.extra && it.F==='精品' && scope.ids.has(it.A)
    && it.R!=='盐晶石档' && edits[it.row]?.R == null && round[it.row]?.R == null);
}











const CBT1_METHODS = ["创角", "服装店", "美妆店", "职业线", "萌友养成", "玩法奖励", "家园奖励", "市民等级", "城市商店", "服装店特殊展示不可购买", "任务流程"];
const CBT1_EXTRA_ROW = 900000; // 飞书服装店页还没有的 CBT1 资源：网页内部行号从 900001 起，只读，不进写回

const CBT1_TIER_GROUPS = [["平价", "平价"], ["精品", "精品"], ["轻奢", "轻奢"], ["顶奢", "顶奢"], ["平价其他", "平价"], ["精品其他", "精品"], ["平价氛围-帽子脸饰", "平价"]];

const CBT1_PART_MAP = {
  upper: ["上衣", "上衣"], lower: ["下装", "下装"], dress: ["连体", "连体"], feet: ["鞋子", "鞋子"], socks: ["袜子", "袜子"], hair: ["发型", "发型"],
  hat: ["头饰", "帽子"], headwear: ["头饰", "发饰"], hand: ["手套", "手套"], faceupper: ["面饰", "面饰"], facelower: ["面饰", "面饰"],
  crossbody: ["配饰", "配饰"], backacc: ["配饰", "配饰"], earring: ["首饰", "首饰"], earringlt: ["首饰", "首饰"], earringrt: ["首饰", "首饰"], necklace: ["项链", "项链"],
  wristlt: ["手饰", "手饰"], wristrt: ["手饰", "手饰"], ringlt: ["手饰", "手饰"], feetacc: ["脚环", "脚环"], dorsal: ["背挂", "背挂"],
  eyebrow: ["眉毛", "眉毛"], eye: ["眼睛", "眼睛"], lens: ["美瞳", "美瞳"], mouth: ["嘴", "嘴"], blush: ["腮红", "腮红"],
  beard: ["面部特征", "面部特征"], feature: ["面部特征", "面部特征"], head: ["肤色", "肤色"], facepainting: ["彩绘", "彩绘"], tattoo: ["身体彩绘", "身体彩绘"],
  handheld: ["手持", "手持"],
};

const CBT1_BASE_COLS = { E: "是否投放", F: "稀有度", Q: "原画分组", B: "名称", O: "部位", P: "换色族" };

const cbt1Text = (v) => (v == null ? "" : String(v).trim());
const cbt1First = (v) => (Array.isArray(v) ? cbt1Text(v[0]) : cbt1Text(v));
const cbt1Id = (v) => cbt1Text(v).replace(/\.0+$/, "");
const cbt1Family = (asset) => cbt1Text(asset).replace(/_\d+$/, "");

const CBT1_ART_NOT_SUITE = /｜(备选|散件|待定)$/;
const cbt1ArtValid = (label) => !!cbt1Text(label) && !CBT1_ART_NOT_SUITE.test(cbt1Text(label));
const cbt1ArtGroup = (label) => cbt1Text(label).split("｜")[0];
const cbt1ArtName = (label) => { const s = cbt1Text(label); const i = s.indexOf("｜"); return i < 0 ? s : s.slice(i + 1); };

const cbt1Rarity = (v) => cbt1First(v).split("/")[0].trim();

function cbt1SortMethods(ms) {
  const rank = (m) => { const i = CBT1_METHODS.indexOf(m); return i < 0 ? 99 : i; };
  return [...new Set((ms || []).map(cbt1Text).filter(Boolean))].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
}

function cbt1PartDetail(G, A) {
  if (G !== "头饰") return G;
  const a = cbt1Text(A);
  return a.slice(2, 5) === "110" || a.slice(0, 4) === "hat_" ? "帽子" : "发饰";
}

function cbt1Majority(values, keepBlank = false) {
  const c = new Map();
  for (const v0 of values) { const v = cbt1Text(v0); if (v || keepBlank) c.set(v, (c.get(v) || 0) + 1); }
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

function cbt1CommonPrefix(names) {
  const ns = names.map(cbt1Text).filter(Boolean);
  if (!ns.length) return "";
  if (ns.length === 1) return ns[0].replace(/[·\-_\s]+$/, "");
  const need = Math.max(2, Math.ceil(ns.length / 2));
  const count = new Map();
  for (const n of ns) for (let k = 2; k <= n.length; k++) { const p = n.slice(0, k); count.set(p, (count.get(p) || 0) + 1); }

  const best = [...count].filter(([, c]) => c >= need).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
  return best ? best[0].replace(/[·\-_\s]+$/, "") : "";
}



function cbt1SuiteIndex(cfg, nameOf = null) {
  const out = { meta: {}, item: {} };
  if (!cfg) return out;
  const named = new Map((cfg.suites || []).map((s) => [s.id, s]));
  const members = new Map();
  for (const m of cfg.members || []) for (const sid of m.suites || []) { if (!members.has(sid)) members.set(sid, []); members.get(sid).push(m); }
  for (const [sid, ms] of members) {
    const prefix = cbt1CommonPrefix(ms.map((m) => (nameOf ? nameOf(m.id) : m.name)));
    const label = prefix.length >= 2 ? prefix : sid;
    out.meta[sid] = { id: sid, name: named.get(sid)?.name || "", label, n: ms.length, rarity: named.get(sid)?.rarity || ms[0]?.rarity || "", key: `${sid}｜${label}`, valid: ms.length >= 2 };
  }
  for (const m of cfg.members || []) {
    const sid = (m.suites || []).find((s) => out.meta[s]?.valid) || "";
    out.item[m.id] = { key: sid ? out.meta[sid].key : "", all: [...(m.suites || [])] };
  }
  return out;
}

function cbt1RarityIndex(groups) {
  const m = new Map();
  for (const [name, tier] of CBT1_TIER_GROUPS) for (const id of groups?.[name] || []) if (!m.has(id)) m.set(id, { tier, group: name });
  return m;
}

function cbt1Resolve(rec, asset, w, grp) {
  const from = {};
  const pick = (k, base, site) => { if (base) { from[k] = "多维表"; return base; } if (site) { from[k] = "原画网站"; return site; } from[k] = ""; return ""; };
  const F = pick("F", rec ? cbt1Rarity(rec["套装分类依据1"]) : "", grp?.tier || "");
  const Q = pick("Q", rec ? cbt1First(rec["所属原画分组"]) : "", w?.group || "");
  const B = pick("B", rec ? cbt1Text(rec.Name) : "", w ? cbt1Text(w.name) : "");
  const part = pick("part", rec ? cbt1First(rec["部件"]) : "", w?.part || "");
  const [G, O] = CBT1_PART_MAP[part] || ["", ""];
  const P = cbt1Family(asset);
  const notes = [];
  if (!rec && !w) notes.push("多维表和原画网站都没有这件：没有稀有度、部位等信息，不定价");
  else {
    if (from.F === "原画网站") notes.push(`多维表没填稀有度，取原画网站「${grp.group}」分组`);
    if (!F) notes.push("多维表和原画网站都没有稀有度，不定价");
    if (!G) notes.push(`部件「${part || "空"}」没有对应的定价部位，不定价`);
  }
  return { F, Q, B, G, O, P, part, from, notes };
}





function cbt1Catalog({ items, view = [], baseAll = [], web = [], delivery = {}, suiteCfg = null, rarityGroups = null, artLabels = null }) {
  const rarity = cbt1RarityIndex(rarityGroups);
  const artOf = (asset) => (!asset || !artLabels ? "" : cbt1Text(artLabels instanceof Map ? artLabels.get(asset) : artLabels[asset]));
  const webIdx = new Map((web || []).map((a) => [cbt1Text(a.id), a]));
  const byA = new Map();
  for (const it of items) { const a = cbt1Id(it.A); if (!byA.has(a)) byA.set(a, []); byA.get(a).push(it); }
  const recOf = new Map(), unmatched = [];
  for (const r of view) {
    const id = cbt1Id(r.ItemID), asset = cbt1Text(r["资产ID"]);
    const hit = (id && byA.get(id)) || (asset && byA.get(asset)) || null;
    if (!hit) { unmatched.push(r); continue; }
    for (const it of hit) recOf.set(it.row, r);
  }
  const allIdx = new Map();
  for (const r of [...view, ...(baseAll || [])]) for (const k of [cbt1Id(r.ItemID), cbt1Text(r["资产ID"])]) if (k && !allIdx.has(k)) allIdx.set(k, r);

  const nameOf = (id) => { const r = allIdx.get(cbt1Id(id)); const n = r ? cbt1Text(r.Name) : ""; if (n) return n; const w = r ? webIdx.get(cbt1Text(r["资产ID"])) : null; return w ? cbt1Text(w.name) : ""; };
  const suites = cbt1SuiteIndex(suiteCfg, nameOf);
  const conflicts = [];
  const conflictOf = (A, name, asset, rec, grp) => {
    const F0 = rec ? cbt1Rarity(rec["套装分类依据1"]) : "";
    if (F0 && grp && grp.tier !== F0) conflicts.push({ A, name, asset, F: F0, group: grp.group, groupTier: grp.tier });
  };

  const info = {};
  const eff = items.map((it) => {
    const a = cbt1Id(it.A), r = recOf.get(it.row), d = delivery[a], s = suites.item[a];
    const rec = r || allIdx.get(a) || null;
    const asset = rec ? cbt1Text(rec["资产ID"]) : /^\d+$/.test(a) ? "" : a;
    const w = asset ? webIdx.get(asset) || null : null, grp = asset ? rarity.get(asset) || null : null;
    const v = cbt1Resolve(rec, asset, w, grp);
    conflictOf(a, v.B || it.B, asset, rec, grp);
    const feishu = { E: cbt1Text(it.E), F: cbt1Text(it.F), Q: cbt1Text(it.Q), B: cbt1Text(it.B), G: cbt1Text(it.G), O: cbt1Text(it.O), P: cbt1Text(it.P), AB: cbt1Text(it.AB) };

    const noSource = !rec && !w;

    const art = feishu.AB || artOf(asset);
    const next = { E: r ? "是" : "", F: v.F, Q: v.Q, B: v.B || (noSource && feishu.B ? `${feishu.B}（仅飞书）` : "（缺名称）"), G: v.G, O: v.O, P: v.P, AB: art };
    const diffs = Object.keys(CBT1_BASE_COLS).filter((k) => (k === "E" ? (feishu.E === "是") !== !!r : noSource ? false : k === "B" ? feishu.B !== v.B : feishu[k] !== next[k]));
    const notes = [...v.notes];
    if (next.F === "精品" && feishu.F !== "精品" && !cbt1Text(it.R)) notes.push("稀有度改成精品，飞书精品档为空，按默认星钱高档计（D-170），待复核");
    const ms = r ? r["投放方式"] : rec ? rec["投放方式"] : d?.methods, vs = r ? r["投放版本"] : rec ? rec["投放版本"] : d?.versions;
    info[it.row] = {
      cbt1: !!r, methods: cbt1SortMethods(ms), versions: [...(vs || [])], art, artFrom: feishu.AB ? "飞书" : art ? "补算" : "", suite: "", suiteRef: s?.key || "", suiteAll: s?.all || [],
      feishu, diffs, notes, from: v.from, inBase: !!rec, inWeb: !!w, noSource, noName: !v.B,
    };
    return { ...it, ...next };
  });

  const fam = new Map();
  for (const it of eff) { const p = cbt1Text(it.P); if (p) { if (!fam.has(p)) fam.set(p, []); fam.get(p).push(it); } }
  const order = (r) => cbt1Id(r.ItemID) || "~" + cbt1Text(r["资产ID"]);
  const extras = [...unmatched].sort((a, b) => order(a).localeCompare(order(b))).map((r, k) => {
    const id = cbt1Id(r.ItemID), asset = cbt1Text(r["资产ID"]);
    const w = webIdx.get(asset) || null, grp = rarity.get(asset) || null;
    const v = cbt1Resolve(r, asset, w, grp);
    const A = id || asset;
    conflictOf(A, v.B, asset, r, grp);
    const src = { F: v.from.F ? `${v.from.F}${v.from.F === "原画网站" ? `「${grp.group}」分组（多维表没填）` : "套装分类依据1"}` : "多维表和原画网站都没有稀有度，不定价", G: v.from.part ? `${v.from.part}部件 ${v.part}` : "没有部件" };

    const sib = fam.get(v.P) || [];
    const D = cbt1Majority(sib.map((x) => x.D));
    src.D = D ? "同款换色" : "无同款，留空（物价系数 f 按 1）";
    let R = "";
    if (v.F === "精品") {
      const sibR = sib.filter((x) => cbt1Text(x.F) === "精品");
      if (sibR.length) { R = cbt1Majority(sibR.map((x) => x.R), true); src.R = `同款换色（${R || "空 = 星钱高档"}）`; }
      else { R = "星钱低档"; src.R = "无同款：不成套 / 职业线件进星钱低档（D-170）"; }
    }
    const s = id ? suites.item[id] : null;
    const art = artOf(asset);

    return {
      row: CBT1_EXTRA_ROW + k + 1, extra: true, noName: !v.B, noRarity: !v.F, rarityFromWeb: v.from.F === "原画网站", notes: v.notes,
      A, B: v.B || "（缺名称）", C: (s?.all || []).join(";"), D, E: "是", F: v.F, G: v.G, O: v.O, P: v.P, Q: v.Q, R, S: "", AB: art, H: "", L: "",
      assetId: asset, src, cbt1: true, methods: cbt1SortMethods(r["投放方式"]), versions: [...(r["投放版本"] || [])],
      art, artFrom: art ? "补算" : "", suite: "", suiteRef: s?.key || "", suiteAll: s?.all || [],
    };
  });



  const artRows = [...eff.map((e) => ({ x: info[e.row], it: e })), ...extras.map((x) => ({ x, it: x }))];
  const famKey = (it) => cbt1Text(it.P) || `#${it.row}`;
  const partKey = (it) => cbt1Text(it.P).split("_")[0];
  const famOf = new Map(), partOf = new Map();
  for (const { x, it } of artRows) {
    if (!cbt1ArtValid(x.art)) continue;
    if (!famOf.has(x.art)) { famOf.set(x.art, new Set()); partOf.set(x.art, new Map()); }
    famOf.get(x.art).add(famKey(it));
    const pk = partKey(it), pm = partOf.get(x.art);
    if (pk) { if (!pm.has(pk)) pm.set(pk, new Set()); pm.get(pk).add(it.row); }
  }
  const artFixed = [];
  for (const { x, it } of artRows) {
    if (x.artFrom === "补算") {
      const before = x.art, pk = partKey(it);
      const samePart = cbt1ArtValid(x.art) && pk && [...(partOf.get(x.art)?.get(pk) || [])].some((r) => r !== it.row);
      const why = /｜待定$/.test(x.art) ? "同色号对应多套（待定）" : cbt1ArtValid(x.art) && (famOf.get(x.art)?.size || 0) < 2 ? "成员不足 2 个换色族" : samePart ? `套里已有其它 ${pk} 部件` : "";
      if (why) { x.art = `${cbt1ArtGroup(x.art)}｜散件`; artFixed.push({ A: it.A, B: it.B, from: before, to: x.art, why }); }
    }
    it.AB = x.art;
    x.suite = cbt1ArtValid(x.art) ? x.art : "";
  }

  const artMeta = {};
  for (const { x } of artRows) {
    if (!x.suite) continue;
    const m = artMeta[x.suite] || (artMeta[x.suite] = { key: x.suite, label: cbt1ArtName(x.suite), group: cbt1ArtGroup(x.suite), n: 0, cbt1: 0, refs: [] });
    m.n++; if (x.cbt1) m.cbt1++;
    for (const sid of x.suiteAll || []) if (!m.refs.includes(sid)) m.refs.push(sid);
  }

  const shop = (x) => x.methods.includes("服装店") || x.methods.includes("美妆店");
  const I = (f) => items.filter((it) => f(info[it.row], it));
  const stats = {
    view: view.length, matchedRecords: view.length - unmatched.length, extras: extras.length,
    feishuRows: items.length, feishuCbt1: I((x) => x.cbt1).length,
    eNotInView: I((x, it) => it.E === "是" && !x.cbt1).map((it) => it.row),
    shopNotE: I((x, it) => x.cbt1 && shop(x) && it.E !== "是").map((it) => it.row),

    suites: Object.keys(artMeta).length,
    cbt1Suites: Object.values(artMeta).filter((m) => m.cbt1 > 0).length,
    artFilled: artRows.filter(({ x }) => x.artFrom === "补算").length,
    artFixed,

    suiteRefs: Object.values(suites.meta).filter((m) => m.valid).length,
    singleSuites: Object.values(suites.meta).filter((m) => !m.valid).map((m) => m.id),
    unnamedSuites: Object.values(suites.meta).filter((m) => m.valid && m.label === m.id).map((m) => m.id),

    diff: Object.fromEntries(Object.keys(CBT1_BASE_COLS).map((k) => [k, I((x) => x.diffs.includes(k)).length])),
    noSource: I((x) => x.noSource).length,
    noSourceRows: I((x) => x.noSource).map((it) => it.row),
    rarityFromWeb: I((x) => x.from.F === "原画网站").length,
    rarityFromWebCbt1: I((x) => x.from.F === "原画网站" && x.cbt1).length,
    noRarity: I((x) => !x.noSource && !x.from.F).length,
    noPart: eff.filter((e) => !info[e.row].noSource && !e.G).length,
    extraRarityFromWeb: extras.filter((x) => x.rarityFromWeb).length,
    extraNoRarity: extras.filter((x) => x.noRarity).length,
  };
  return { info, items: eff, extras, suites: artMeta, suiteRefs: suites.meta, stats, conflicts };
}

function cbt1ScopeMatch(item, scope) {
  const s = scope === "makeup" ? "m:美妆店" : scope || "";
  if (!s) return true;
  if (s === "cbt1") return !!item.cbt1;
  if (s === "none") return !item.cbt1;
  if (s === "extra") return !!item.extra;
  if (s.startsWith("m:")) return !!item.cbt1 && (item.methods || []).includes(s.slice(2));
  return true;
}

function cbt1ScopeOptions(items) {
  const n = (f) => items.filter(f).length;
  return [
    ["", `全部资源（${items.length}）`],
    ["cbt1", `CBT1 投放（${n((it) => it.cbt1)}）`],
    ["extra", `定价表待新增（${n((it) => it.extra)}）`],
    ["none", `不在 CBT1 视图（${n((it) => !it.cbt1)}）`],
  ];
}


function cbt1MethodMatch(item, methods) {
  if (!methods?.length) return true;
  return !!item.cbt1 && methods.some((m) => (item.methods || []).includes(m));
}

function cbt1MethodOptions(items) {
  const all=[...new Set([...CBT1_METHODS,...items.flatMap(it=>it.methods || [])])];
  return all.map((m) => [m, items.filter((it) => cbt1MethodMatch(it, [m])).length]).filter(([, n]) => n > 0);
}

function cbt1MigrateScope(scope, methods, available = CBT1_METHODS) {
  const s = scope === "makeup" ? "m:美妆店" : scope || "";
  const ms = Array.isArray(methods) ? methods.filter((m) => available.includes(m)) : [];
  if (s.startsWith("m:")) return { scope: "", methods: ms.includes(s.slice(2)) ? ms : [...ms, s.slice(2)] };
  return { scope: s, methods: ms };
}

function cbt1DisplayPrice(item, r) {
  if (typeof r.Z === "number" && Number.isFinite(r.Z) && r.Z > 0) return { v: r.Z, cur: r.Y, src: "v2" };
  const L = Number(item.L);
  if (item.F === "顶奢" && cbt1Text(item.L) !== "" && Number.isFinite(L) && L > 0 && (item.H === "星钱" || item.H === "盐晶石")) return { v: L, cur: item.H, src: "现行售价" };
  return { v: NaN, cur: "", src: "", why: cbt1NoPriceReason(item, r) };
}

function cbt1NoPriceReason(item, r) {
  if (!item.F) return item.notes?.find((n) => /没有这件/.test(n)) || "多维表和原画网站都没有稀有度";
  if (item.F === "顶奢") return `顶奢暂无 v2 定价档（D-168）${item.extra ? "，定价表也还没有现行售价" : `，定价表现行售价为 ${cbt1Text(item.L) || "空"}`}`;
  if (!item.O) return "部件没有对应的定价部位";
  if (r.T && r.U === "") return `参数中心没有「${item.O || item.G || "该"}」部位基准`;
  if (!r.T) return `稀有度「${item.F || "空"}」没有 v2 定价档`;
  if (Number(r.V) === 0) return `视觉占比 s 为 0${item.O === "下装" ? "（下装没填 s 时默认 1 − 上衣占比 B114，现为 0；定价表新增时要和同套上衣一起填 s）" : ""}`;
  return "没有售价";
}


function clothingItemMatches(item, result, { tier = "", query = "", group = "", scope = "", methods = [] } = {}) {
  if (!cbt1ScopeMatch(item, scope) || !cbt1MethodMatch(item, methods)) return false;
  const actual = result.T || item.F || "其它";
  if (tier && (tier === "精品" ? !actual.startsWith("精品·") : actual !== tier)) return false;
  const q = query.trim().toLowerCase();
  return !q || [group, item.B, item.A, item.AB, item.suite || "散件", item.art, item.asset, item.suiteName].some((v) => String(v || "").toLowerCase().includes(q));
}

function clothingTileKey(item, result, distinctAll = false) {

  const distinct = distinctAll || ["嘴", "眼睛", "眉毛", "腮红", "面部特征"].includes(item.O);
  return distinct ? `item:${item.row}` : JSON.stringify([item.P || item.asset || item.row, item.suite || "", result.T, result.Y, result.Z, result.V, result.W, !!item.cbt1, (item.methods || []).join("+"), !!item.extra]);
}

function clothingPartTiles(indices, items, prices, match, expand, group) {
  const byFamily = new Map(), tiles = [];
  for (const i of indices) {
    const key = clothingTileKey(items[i], prices[i]);
    if (!byFamily.has(key)) byFamily.set(key, []);
    byFamily.get(key).push(i);
  }
  for (const linked of byFamily.values()) {
    const visible = linked.filter(match);
    if (!visible.length) continue;
    const add = (i, idx) => tiles.push({i, idx, linked, g:group, k:items[i].suite || ""});
    if (expand) for (const i of visible) add(i, [i]);
    else add(visible.find(i=>/_01$/.test(items[i].asset)) ?? visible[0], visible);
  }
  return tiles;
}

function clothingBodySections(suites, items, prices, match, parts) {
  const rows = [];
  for (const s of suites) {
    const idx = s.idx.filter(i => parts.includes(items[i].O) && match(i));
    if (!idx.length) continue;
    if (s.key !== "__other") {
      const hair = s.idx.filter(i=>items[i].O==="发型" && match(i));
      rows.push({key:s.key, idx, hair, members:s.idx});
      continue;
    }
    const singles = new Map();
    for (const i of idx) {
      const k = JSON.stringify([items[i].O,prices[i].T || items[i].F]);
      if (!singles.has(k)) singles.set(k, []);
      singles.get(k).push(i);
    }
    for (const part of singles.values()) rows.push({key:s.key, idx:part, hair:[],members:part});
  }
  return rows;
}

function clothingSuiteCards(catalog, items, prices, totals) {
  const byId = new Map(items.map((it,i) => [it.A, i]));
  const kept = new Set((catalog.retained || []).map(r => r.id));
  return Object.values(catalog.suites).map(s => {
    const members = s.members.map(id => {
      const index = byId.get(id), it = items[index], price = prices[index];
      if (!it || it.suite !== s.id) throw Error('套装成员不匹配 ' + s.id + ' / ' + id);
      const ways = it.methods;
      const sale = price.premium?.sale ?? ways.some(w => ['服装店','美妆店','城市商店'].includes(w));
      const display = !sale && ways.every(w => w === '服装店特殊展示不可购买');
      return { id, index, name:it.B, part:it.O, asset:it.asset, ways, sale, display, kept:kept.has(id),
        price:!display && price.Z>0 ? price.Z : null, currency:price.Y };
    });
    const kind = members.every(i => i.display) ? '仅展示' : members.every(i => i.sale) ? '可购'
      : members.some(i => i.sale || i.display) ? '混合获取' : '奖励';
    const whole = totals.get(s.id);
    const complete = !!whole && !whole.incomplete && members.every(i => i.price != null);
    return {id:s.id, title:s.label, code:s.name, group:s.group, grade:items[members[0].index].rarity,
      rar:s.rarity, series:s.series, color:s.color, kind, items:members,
      ways:[...new Set(members.flatMap(i => i.ways))], whole, total:complete ? whole.盐晶石 || whole.星钱 : null };
  });
}

function clothingSuiteMatches(s, filter) {
  const q=filter.term;
  const all=!q || [s.id,s.title,s.group,s.code,s.series,s.color].some(t=>String(t||'').toLowerCase().includes(q));
  return s.items.filter(i => (!filter.ways.length || i.ways.some(w=>filter.ways.includes(w))) &&
    (all || [i.id,i.name,i.asset,i.part].some(t=>String(t).toLowerCase().includes(q))));
}


const sNum = (x) => (typeof x === "number" ? x : x === "" || x == null ? NaN : /%$/.test(String(x).trim()) ? Number(String(x).trim().slice(0, -1)) / 100 : Number(x));
const sIsNum = (x) => typeof x === "number" && Number.isFinite(x);
const sMround = (x, m) => Math.round(x / m + 1e-9) * m;
const sGap = (dev, tol) => (Math.abs(dev) <= tol + 1e-12 ? "通过" : (dev > 0 ? "高于目标 " : "低于目标 ") + (Math.round(Math.abs(dev) * 1000 + 1e-9) / 10).toFixed(1) + "%");
const sMedian = (a) => { if (!a.length) return NaN; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const DERIVED = {
  B48: (get) => 20 * sNum(get("B47")), // 价差支点 P_ref = 20 × 1盐晶石兑换星钱
  J96: (get) => sNum(get("B2")), J97: (get) => sNum(get("B2")),
  J98: (get) => 1 / sNum(get("L2")), J99: (get) => 1 / sNum(get("L2")),
  C12: (get) => sNum(get("I96")), C13: (get) => sNum(get("I97")),
};
const VEH_V2 = { tierRows: [96, 97, 98, 99], topRow: 100, alpha: "B92", Pref: "B93", priceFrom: 106, priceTo: 172 };
function vehTierOf(F, J) {
  return F === "N" ? "平价" : F === "R" ? (J === "盐晶石" ? "精品·盐晶石档" : "精品·星钱档") : F === "SR" ? "轻奢" : F === "SSR" ? "顶奢" : "";
}
function sRoundSalt(x, prices) {
  let k = -1;
  for (let i = 0; i < prices.length; i++) if (prices[i] <= x) k = i; else break;
  if (k < 0) k = 0;
  const lo = prices[k], hi = prices[Math.min(k + 1, prices.length - 1)];
  return x > Math.sqrt(lo * hi) ? hi : lo;
}
function vehFamilies(rows, iconNames) {
  const base = (id) => String(iconNames?.[id] ?? "").replace(/\.png$/i, "").replace(/_\d+$/, "");
  const lead = new Map(), out = {};
  for (const it of rows) {
    const key = `${it.C}|${base(it.A)}`;
    if (!lead.has(key)) lead.set(key, it.row);
    out[it.row] = lead.get(key);
  }
  return out; // 行号 → 首款行号
}
function vehV2Params(get) {
  const B2 = sNum(get("B2")), L2 = sNum(get("L2"));
  const tiers = VEH_V2.tierRows.map((r) => {
    const cur = get(`G${r}`);
    return { row: r, name: String(get(`E${r}`)), rarity: get(`F${r}`), cur, type: get(`H${r}`), target: sNum(get(`I${r}`)), conv: cur === "星钱" ? B2 : cur === "盐晶石" ? 1 / L2 : NaN, ref: sNum(get(`L${r}`)) };
  });
  const prices = [];
  for (let r = VEH_V2.priceFrom; r <= VEH_V2.priceTo; r++) { const v = sNum(get(`J${r}`)); if (sIsNum(v)) prices.push(v); }
  return { tiers, alpha: sNum(get(VEH_V2.alpha)), Pref: sNum(get(VEH_V2.Pref)), prices, tol: sNum(get("F2")) };
}
function vehV2Compute(p, rows) {
  const byName = new Map(p.tiers.map((t) => [t.name, t]));
  const seen = new Set();
  const res = rows.map((it) => {
    const D = rmbOf("veh", it);
    const tier = vehTierOf(it.F, it.J);
    const k = sIsNum(sNum(it.Z)) && String(it.Z ?? "").trim() !== "" ? sNum(it.Z) : 1;
    const w = sIsNum(D) ? (D / p.Pref) ** p.alpha * k : "";
    const key = `${tier}\u0000${it.C}`;
    const flag = tier !== "" && tier !== "顶奢" && w !== "" && !seen.has(key) ? 1 : 0;
    if (tier !== "") seen.add(key);
    const t = byName.get(tier);
    const cur = t && (t.cur === "星钱" || t.cur === "盐晶石") ? t.cur : "";
    const unit = t ? t.target * t.conv / t.ref : NaN;
    const raw = cur === "" || w === "" || !sIsNum(unit) ? "" : unit * w;
    let price = raw === "" ? "" : cur === "星钱" ? starRound(raw) : sRoundSalt(raw, p.prices);
    if(typeof pcTune==='function'&&price!=='')price=pcTune('veh',tier,cur,it.A,raw,price,null,v=>cur==='星钱'?starRound(v):sRoundSalt(v,p.prices));
    return { D, tier, w, k, flag, cur, v2raw: raw, price, unit };
  });
  const tiers = {};
  for (const t of p.tiers) {
    const m = res.filter((r) => r.tier === t.name && r.flag === 1);
    const live = m.length ? m.reduce((s, r) => s + r.w, 0) / m.length : "";
    const actual = m.length ? m.reduce((s, r) => s + (sIsNum(r.price) ? r.price : 0), 0) / m.length : "";
    const goal = t.target * t.conv;
    const dev = actual === "" ? "" : actual / goal - 1;
    tiers[t.name] = { ...t, goal, unit: t.target * t.conv / t.ref, live, actual, dev, pass: dev === "" ? "" : sGap(dev, p.tol), n: m.length };
  }
  return { res, tiers };
}
function vehCompute(get, rows) {
  const old = realCompute("veh", realParams("veh", get), rows);
  const v2p = vehV2Params(get);
  const v2 = vehV2Compute(v2p, rows);
  const res = old.map((o, i) => ({ ...o, oldFinal: o.final, oldCur: o.cur, ...v2.res[i], final: v2.res[i].price, cur: v2.res[i].cur }));
  return { res, v2: v2.tiers, v2p };
}
const REAL_KINDS = {
  furn: {
    name: "家具", sheet: "家具店", 
    G: "B78", K: "B79", alpha: "B80", Pref: "B81", Tfrom: 84, Tto: 88, beta: "D51", C: "E51", U: "B82", e: "E80",
    col: { tkey: "F", cur: "G", raw: "H", star: "I", salt: "J", final: "K", rmb: "D", five: ["L", "M", "N", "O", "P"] },
  },
  veh: {
    name: "载具", sheet: "载具店", 
    G: "B90", K: "B91", alpha: "B92", Pref: "B93", Tfrom: 96, Tto: 99, beta: "D53", C: "E53",
    col: { tkey: "F", cur: "J", raw: "K", star: "L", salt: "M", final: "N", rmb: "D", five: ["O", "P", "Q", "R", "S"] },
  },
};

function realParams(kind, get) {
  const k = REAL_KINDS[kind];
  const T = {};
  for (let r = k.Tfrom; r <= k.Tto; r++) { const n = get(`A${r}`); if (n !== "" && n != null) T[String(n)] = sNum(get(`B${r}`)); }
  return {
    G: sNum(get(k.G)), K: sNum(get(k.K)), alpha: sNum(get(k.alpha)), Pref: sNum(get(k.Pref)), T,
    beta: sNum(get(k.beta)), C: sNum(get(k.C)), B47: sNum(get("B47")), B48: sNum(get("B48")),
    ...(k.U ? { U: sNum(get(k.U)), e: sNum(get(k.e)), prices: (() => { const a = []; for (let r = VEH_V2.priceFrom; r <= VEH_V2.priceTo; r++) { const v = sNum(get(`J${r}`)); if (sIsNum(v)) a.push(v); } return a; })() } : {}),
  };
}
function rmbOf(kind, it) {
  const five = REAL_KINDS[kind].col.five.map((c) => it[c]).filter(sIsNum);
  return five.length ? five.reduce((s, x) => s + x, 0) / five.length : sNum(it[REAL_KINDS[kind].col.rmb]);
}

function realCompute(kind, p, rows) {
  const c = REAL_KINDS[kind].col;
  return rows.map((it) => {
    const D = rmbOf(kind, it);
    const t = p.T[String(it[c.tkey] ?? "")];
    const raw = sIsNum(D) && sIsNum(t) ? p.G * p.K * t * p.Pref * (D / p.Pref) ** p.alpha : "";
    const star = raw === "" ? "" : starRound(raw);
    const salt = kind === "furn"
      ? (sIsNum(D) && D > 0 && sIsNum(p.U) && p.prices?.length ? Math.max(1, sRoundSalt(p.U * (D / p.Pref) ** p.e, p.prices)) : "")
      : sIsNum(star) && star > 0 ? Math.max(1, sMround(p.C * p.B48 / p.B47 * (star / p.B48) ** p.beta, 1)) : "";
    const cur = it[c.cur];
    const final = cur === "星钱" ? star : cur === "盐晶石" ? salt : "";
    return { D, T: t, raw, star, salt, cur, final };
  });
}
const LONG_DAYS_COLS = ["E", "F", "G", "H", "I", "J", "K", "L"];
function checkZone(get, furn, veh) {
  const B2 = sNum(get("B2")), F2 = sNum(get("F2")), L1 = sNum(get("L1")), L2 = sNum(get("L2"));
  const out = {};
  const put = (a, v) => { out[a] = v; };
  const furnSum = (style, col) => furn.rows.reduce((s, it, i) => s + (it.F === style && /样板间/.test(String(it.C)) && sIsNum(furn.res[i][col]) ? furn.res[i][col] : 0), 0);
  const vehAct = (tier) => veh.v2?.[tier]?.actual ?? ""; // v2：档内按车型去重的平均售价（参数中心 O96/O97）
  for (let r = 4; r <= 13; r++) {
    const C = sNum(get(`C${r}`));
    put(`C${r}`, C);
    const D = C * B2; put(`D${r}`, D);
    let E;
    if (r <= 8) E = sNum(get(`E${r}`));
    else if (r === 9) E = furnSum("北欧简约", "star");
    else if (r === 10) E = furnSum("现代摩登", "star");
    else if (r === 11) E = furnSum("欧洲古典", "star");
    else if (r === 12) E = vehAct("平价");
    else E = vehAct("精品·星钱档");
    put(`E${r}`, E);
    const F = E / D - 1; put(`F${r}`, F); put(`G${r}`, sGap(F, F2)); put(`H${r}`, E / B2);
    const J = get(`J${r}`);
    let K = "";
    if (r >= 5 && r <= 8) K = sNum(get(`K${r}`));
    else if (r === 11) K = furnSum("欧洲古典", "salt") * L2;
    if (K !== "") put(`K${r}`, K);
    const L = J === "" || J == null || K === "" ? "" : K / sNum(J) - 1;
    if (L !== "") put(`L${r}`, L);
    put(`M${r}`, sGap(L === "" ? 0 : L, L1));
  }
  const B32 = sNum(get("B32")), B33 = sNum(get("B33")), B34 = sNum(get("B34"));
  put("D33", B33 / B32);
  const C37 = 1 - ["C38", "C39", "C40", "C41"].reduce((s, a) => s + (sNum(get(a)) || 0), 0); put("C37", C37);
  const B36 = B34 + B33 / B32; put("B36", B36);
  const B37 = B36 * C37; put("B37", B37);
  for (const r of [38, 39, 40, 41]) put(`B${r}`, B36 * sNum(get(`C${r}`)));
  const H33 = 1 - [34, 35, 36, 37].reduce((s, r) => s + (sNum(get(`H${r}`)) || 0), 0); put("H33", H33);
  for (const r of [33, 34, 35, 36, 37]) put(`G${r}`, B37 * (r === 33 ? H33 : sNum(get(`H${r}`))));
  put("J33", out.G33 / out.D4 * B32); put("J34", out.G34 / out.D9 * B32); put("J35", out.G35 / out.D6 * B32); put("J36", out.G36 / out.D12 * B32);
  put("B16", B32); put("C19", C37);
  const C20 = sNum(get("C20")), C22 = sNum(get("C22")); put("C21", 1 - C22 - C20);
  put("D20", out.E5 + out.E6 + out.E7); put("D21", out.E10); put("D22", out.E13);
  put("D23", sNum(get("D23"))); put("D24", sNum(get("D24")));
  put("D25", furn.rows.reduce((s, it, i) => s + (it.E === "是" && sIsNum(furn.res[i].star) ? furn.res[i].star : 0), 0));
  put("D26", veh.rows.reduce((s, it, i) => s + (it.E === "是" && veh.res[i].cur === "星钱" && sIsNum(veh.res[i].final) ? veh.res[i].final : 0), 0)); // v2 星钱售价
  for (const col of LONG_DAYS_COLS) {
    const N = sNum(get(`${col}17`));
    const cum = B34 * N + B33 * Math.min(N, B32) / B32; put(`${col}18`, cum);
    const self = cum * C37; put(`${col}19`, self);
    for (let r = 20; r <= 26; r++) { const share = r === 21 ? out.C21 : sNum(get(`C${r}`)) || 0; put(`${col}${r}`, self * share / out[`D${r}`]); }
  }
  const B46 = sNum(get("B46"));
  const C50 = 1 - [51, 52, 53, 54].reduce((s, r) => s + (sNum(get(`C${r}`)) || 0), 0); put("C50", C50);
  for (const r of [50, 51, 52, 53]) put(`B${r}`, B46 * (r === 50 ? C50 : sNum(get(`C${r}`))));
  const ratio = (src, filt) => { let a = 0, b = 0; src.res.forEach((x, i) => { if (filt(src.rows[i], x)) { a += x.star; b += x.salt; } }); return b ? a / b : ""; };
  put("F51", ratio(furn, (it, x) => sIsNum(x.salt) && x.salt > 0)); put("G51", ratio(furn, (it, x) => it.G === "盐晶石" && sIsNum(x.salt)));
  put("F53", ratio(veh, (it, x) => sIsNum(x.salt) && x.salt > 0)); put("G53", ratio(veh, (it, x) => it.J === "盐晶石" && sIsNum(x.salt)));
  for (const a of ["F50", "G50", "F52", "G52"]) put(a, get(a));
  return out;
}
const CITY_SHOPS = { "装扮": 103, "家具": 105, "表情": 104, "称号": 102, "纪念品": 101 };
const cityShopRank = (shop) => { const i = Object.values(CITY_SHOPS).indexOf(shop); return i < 0 ? 99 : i; };
function cityPlannedItem(row) {
  const shop = CITY_SHOPS[row.B];
  return {
    goods: row.A, shop, shopName: row.B, name: row.C, status: row.D,
    gainType: shop === 102 ? "Title" : shop === 104 ? "Sticker" : "Item",
    gainId: String(row.E || ""), rule: row.F, price: row.G, note: row.J, row: row.row, K: row.K ?? "",
  };
}
function cityCatalog(rows, configured) {
  const planned = rows.map(cityPlannedItem);
  const isEmote = (g) => g.shop === CITY_SHOPS.表情 && g.gainType === "Emote";
  const additions = configured.filter((g) => (g.shop === CITY_SHOPS.家具 || isEmote(g)) && !planned.some((p) =>
    p.shop === g.shop && (String(p.goods) === String(g.goods) || (p.gainType === g.gainType && p.gainId === String(g.gainId)))));
  return [...planned, ...additions.map((g) => {
    if (g.priceId !== "CityCoin" || !Number.isFinite(g.price) || g.price < 0) throw new Error(`城市商店商品 ${g.goods} 缺少有效玩咖币配置价`);
    const action = isEmote(g);
    return {
      goods: String(g.goods), shop: g.shop, shopName: action ? "表情" : "家具", name: g.name, status: "资源齐",
      gainType: g.gainType, gainId: String(g.gainId), rule: action ? "动作" : "家具", price: g.price,
      source: "main", K: "", ...(action ? { fixedPrice: g.price, buyLimit: g.buyLimit } : {}),
      note: action ? (g.buyLimit ? `限购 ${g.buyLimit} 次` : "") : `每次获得 ${g.gainAmount} 件${g.buyLimit ? ` · 限购 ${g.buyLimit} 次` : ""}`,
    };
  })];
}


function cityClothingCatalog(rows, prices) {
  return new Map(rows.map((item, i) => [item.A, {
    part: item.O || item.G, tier: prices[i].T,
    price: prices[i].Y === "星钱" && prices[i].Z > 0 ? Number(prices[i].Z) : NaN,
  }]));
}

function cityClothingReference(id, clothing, starPerMinute) {
  const item = clothing.get(id);
  if (!item?.part || !item.tier || !(starPerMinute > 0)) return { minutes: undefined, count: 0 };
  const peers = [];
  for (const [key, other] of clothing) {
    if (key !== id && other.part === item.part && other.tier === item.tier && other.price > 0) peers.push(other.price);
  }
  return {
    part: item.part, tier: item.tier, count: peers.length,
    minutes: peers.length ? sMedian(peers) / starPerMinute : undefined,
  };
}

function cityTargetMinutes(g, get, clothing) {
  switch (g.rule) {
    case "服饰": {
      const price = clothing.get(g.gainId)?.price;
      const reference = clothing.get("2050100004")?.price;
      return reference > 0 && price > 0 ? Number(get("B176")) * price / reference : undefined;
    }
    case "称号": return Number(get("B177"));
    case "表情": return Number(get("B178"));
    case "入门海报":
    case "主题海报": return Number(get("B179"));
    default: return undefined;
  }
}

function cityItemMinutes(defaultMinutes, override) {
  const minutes = Number(override);
  return sIsNum(minutes) && minutes > 0 ? minutes : defaultMinutes;
}

function cityPricePoints(get) {
  const { priceFrom, priceTo } = VEH_V2;
  const points = Array.from({ length: priceTo - priceFrom + 1 }, (_, i) => sNum(get("J" + (priceFrom + i))));
  return points.filter((point) => sIsNum(point) && point > 0);
}

function cityCompute(cp, items) {
  const perMinute = cp.rate > 0 && cp.starPerMinute > 0 ? cp.starPerMinute / cp.rate : NaN;
  const price = items.map((x) => {
    if (Number.isFinite(x.g.fixedPrice)) return x.g.fixedPrice;
    return sIsNum(x.minutes) && x.minutes > 0 && perMinute > 0 && cp.pricePoints.length
      ? (typeof pcTune==='function'?pcTune('city',String(x.g.shop),'城市币',x.g.goods,x.minutes*perMinute,sRoundSalt(x.minutes*perMinute,cp.pricePoints),null,v=>sRoundSalt(v,cp.pricePoints)):sRoundSalt(x.minutes * perMinute, cp.pricePoints))
      : "";
  });
  const total = price.reduce((s, v) => s + (sIsNum(v) ? v : 0), 0);
  const readyTotal = price.reduce((s, v, i) => s + (sIsNum(v) && items[i].g.status === "资源齐" ? v : 0), 0);
  const pendingTotal = price.reduce((s, v, i) => s + (sIsNum(v) && items[i].g.status === "暂缺" ? v : 0), 0);
  const budget = cp.daily > 0 && cp.targetDays > 0 ? cp.daily * cp.targetDays : NaN;
  return { price, perMinute, total, readyTotal, pendingTotal, budget, balance: budget - total, days: cp.daily > 0 ? total / cp.daily : NaN };
}
const shopMedian = sMedian;
const RECORD_TIER_ROWS = [159, 160, 161, 162];
const RECORD_MINUTES_PREFIX = "recordMinutes-";
const recordMinutesCell = (it) => RECORD_MINUTES_PREFIX + it.D;
function recordParams(get) {
  return { pm: Number(get("B2")), day: Number(get("B34")), tiers: RECORD_TIER_ROWS.map((r) => ({ row: r, name: String(get(`A${r}`) ?? ""), min: get(`D${r}`) })) };
}
function recordCompute(p, rows, getOverride = () => "") {
  const tiers = p.tiers.map((t) => {
    const m = Number(t.min);
    const price = t.min === "" || t.min == null || !Number.isFinite(m) ? NaN : sMround(m * p.pm, 500);
    return { ...t, price, minutes: price / p.pm };
  });
  const byName = new Map(tiers.map((t) => [t.name, t]));
  const res = rows.map((it) => {
    const t = byName.get(String(it.H ?? ""));
    if (!t) return { price: "", minutes: "" };
    const target = Number(getOverride(recordMinutesCell(it)));
    const raw = (target>0?target:Number(t.min))*p.pm;
    let price = target > 0 && Number.isFinite(raw) ? sMround(raw, 500) : t.price;
    if(typeof pcTune==='function'&&Number.isFinite(price))price=pcTune('record',t.name,'星钱',it.D,raw,price,null,v=>sMround(v,500));
    return Number.isFinite(price) ? { price, raw, minutes: price / p.pm } : { price: "", minutes: "" };
  });
  for (const t of tiers) {
    const idx = rows.map((it, i) => i).filter((i) => String(rows[i].H ?? "") === t.name);
    t.count = idx.length; t.sum = idx.reduce((s, i) => s + (sIsNum(res[i].price) ? res[i].price : 0), 0);
  }
  const total = tiers.reduce((s, t) => s + t.sum, 0);
  return { tiers, res, total, totalMin: total / p.pm, count: tiers.reduce((s, t) => s + t.count, 0), days: p.day > 0 ? total / p.day : NaN };
}
const FURN_PLAN = { bedStar: "E78", bedSalt: "E79", saltExp: "E80" }; // 商店参数中心家具块（2026-11-16 写入）
const fr = (u, inc, exc, note) => ({ u, inc: inc ? new RegExp(inc) : null, exc: exc ? new RegExp(exc) : null, note: note || "" });
const fs_ = (name, n, ...rules) => ({ name, n, rules });
const FURN_ROOMS = [
  { key: "bed", name: "标准卧室", anchor: true, slots: [fs_("双人床", 1, fr(["Beds"], null, "单人|儿童")), fs_("床头柜", 2, fr(["Nightstand"])), fs_("衣柜", 1, fr(["Wardrobe", "Cabinet"], "衣柜|拱顶藤门柜|极简斗柜")), fs_("地毯", 1, fr(["Carpet"])),
    fs_("床头灯", 1, fr(["Lamp"], "床头灯|壁灯|台灯"), fr(["Lamp"], "落地灯", null, "落地灯代")), fs_("挂画", 1, fr(["Ornaments", "Paintings"], "画", "画架")), fs_("穿衣镜", 1, fr(["Mirror"], "穿衣镜|落地镜"), fr(["Mirror"], "镜", null, "化妆镜代"))] },
  { key: "living", name: "标准客厅", slots: [fs_("多人沙发", 1, fr(["Sofa", "Chairs"], "双人沙发|长沙发|转角沙发|多人沙发|藤木沙发")), fs_("单人沙发", 1, fr(["Sofa", "Chairs"], "单人|沙发椅|摇椅|古典沙发|摩登沙发")),
    fs_("茶几", 1, fr(["Table"], "茶几|矮几"), fr(["Table"], "边几|边桌", "餐桌|展示台", "边几代")), fs_("电视柜", 1, fr(["TVStand"], "电视柜")), fs_("地毯", 1, fr(["Carpet"])),
    fs_("落地灯", 1, fr(["Lamp"], "落地灯")), fs_("绿植", 1, fr(["Plant", "PlantStand", "Ornaments", "Shelf"], "花瓶|盆栽|干花|花架|绿植托架")), fs_("挂画", 1, fr(["Ornaments", "Paintings"], "画", "画架"))] },
  { key: "dine", name: "标准餐厅", slots: [fs_("餐桌", 1, fr(["Table"], "餐桌"), fr(["KitchenCounter", "Table"], "岛台", null, "岛台代"), fr(["Table"], "圆边桌", null, "圆桌代")),
    fs_("餐椅", 2, fr(["Chairs"], "餐椅|藤木椅"), fr(["Chairs"], "吧台椅", null, "吧台椅代"), fr(["Chairs"], "户外椅|折叠椅", null, "折叠椅代")),
    fs_("餐边柜", 1, fr(["KitchenCabinet", "Cabinet"], "餐边柜|碗柜|碗碟柜|酒柜")), fs_("吊灯", 1, fr(["Lamp"], "吊灯")), fs_("烛台", 1, fr(["Candle"])), fs_("花瓶", 1, fr(["Plant", "Ornaments"], "花瓶|盆栽|干花"))] },
  { key: "kitchen", name: "标准厨房", slots: [fs_("冰箱", 1, fr(["Fridge"])), fs_("微波炉/灶", 1, fr(["Stove", "Microwave"])),
    fs_("地柜/料理台", 1, fr(["KitchenCounter", "KitchenCabinet"], "橱柜|料理台|备菜台|转角柜|地柜|^家具$", "顶柜|壁柜|吊柜|碗|餐边|酒柜|斗柜|岛台")),
    fs_("吊柜", 1, fr(["KitchenCabinet"], "顶柜|壁柜|吊柜")), fs_("调料", 1, fr(["Seasoning"])), fs_("厨具", 1, fr(["Cookware"]))] },
  { key: "bath", name: "标准浴室", slots: [fs_("浴缸/淋浴", 1, fr(["Bath"])), fs_("马桶", 1, fr(["Toilet"])), fs_("洗手台", 1, fr(["Sink"])),
    fs_("浴室镜", 1, fr(["Mirror"], "化妆镜|花瓣藤镜"), fr(["Mirror"], "镜", null, "落地镜代")), fs_("毛巾架", 1, fr(["TowelRack"])),
    fs_("洗漱置物", 1, fr(["Toiletries", "Cabinet", "Shelf"], "浴室柜|浴盐架"), fr(["Shelf"], "置物架|香草架|储物架|隔板", "牙刷", "置物架代"))] },
  { key: "entry", name: "标准玄关", slots: [fs_("鞋柜", 1, fr(["ShoeCabinet"])), fs_("衣帽架", 1, fr(["ClothesHanger"])), fs_("伞架", 1, fr(["UmbrellaStand"])),
    fs_("穿衣镜", 1, fr(["Mirror"], "穿衣镜|落地镜"), fr(["Mirror"], "镜", null, "化妆镜代")), fs_("挂钟", 1, fr(["WallClock"]))] },
];
for (const r of FURN_ROOMS) {
  r.count = r.slots.reduce((s, x) => s + x.n, 0);
  r.desc = r.slots.map((x) => x.name + (x.n > 1 ? "×" + x.n : "")).join(" + ");
  r.from = `${r.count} 件：${r.desc}`;
  r.utils = [...new Set(r.slots.flatMap((x) => x.rules.flatMap((q) => q.u)))];
}
const slotRuleOk = (q, name, util) => q.u.includes(util) && (!q.inc || q.inc.test(String(name))) && (!q.exc || !q.exc.test(String(name)));
function furnSlotCands(slot, xs, name, util) {
  for (const q of slot.rules) { const ix = xs.filter((x) => slotRuleOk(q, name(x), util(x))); if (ix.length) return { ix, note: q.note }; }
  return { ix: [], note: "" };
}
function lowMedianIdx(idx, key) { if (!idx.length) return -1; const s = [...idx].sort((a, b) => key(a) - key(b)); return s[(s.length - 1) >> 1]; }
const UTIL_ZH = {
  CleaningRobot: "扫地机", Game: "游戏机",
  Beds: "床", Nightstand: "床头柜", Carpet: "地毯", Wardrobe: "衣柜", Lamp: "灯具", Fridge: "冰箱", Stove: "微波炉/灶", Microwave: "微波炉", Paintings: "挂画", Seasoning: "调料",
  Table: "桌", Chairs: "椅", Ornaments: "摆件", Cabinet: "储物柜", Sofa: "沙发", Shelf: "置物架", Bath: "浴缸／淋浴", Toilet: "马桶", TowelRack: "毛巾架",
  TV: "电视", KitchenCabinet: "橱柜", KitchenCounter: "料理台", Cookware: "厨具", Mirror: "镜子", Plant: "绿植", PlantStand: "花架", Desk: "书桌",
  Bookshelf: "书柜", Audio: "音响", WashingMachine: "洗衣机", ClothesHanger: "衣架", UmbrellaStand: "伞架", WallClock: "挂钟", ShoeCabinet: "鞋柜",
  TVStand: "电视柜", Toiletries: "洗漱用品", Sink: "洗手台", StorageBox: "收纳箱", Curtain: "窗帘", Candle: "蜡烛", Book: "书", PhotoFrame: "相框",
  LaundryBasket: "脏衣篮", DryingRack: "晾衣架", CeilingFan: "吊扇", Fireplace: "壁炉", Computer: "电脑", Window: "窗", Door: "门", Sport: "运动器材", Aquarium: "鱼缸",
  Instrument: "乐器摆设", Projector: "投影仪", ProjectionScreen: "投影幕布", SuitCase: "行李箱", FoodProvider: "食物供应设备",
};
const furnTrack = (it) => (it.G === "盐晶石" ? "salt" : it.G === "星钱" ? "star" : "");
function furnStarWeight(p, D, style, coefficient) {
  const t = coefficient === undefined ? p.T[style] : sNum(coefficient);
  return sIsNum(D) && D > 0 && sIsNum(t) ? p.G * t * p.Pref * (D / p.Pref) ** p.alpha : NaN;
}
const furnStarPrice = (raw) => sIsNum(raw) ? starRound(raw) : NaN;
const furnSaltPrice = (raw, prices) => sIsNum(raw) && prices.length ? Math.max(1, sRoundSalt(raw, prices)) : NaN;

function furnPlanItem(plan, D, style, cur, coefficient) {
  const { p, e, K, U, prices } = plan;
  const rawStar = K * furnStarWeight(p, D, style, coefficient);
  const rawSalt = U * (D > 0 ? (D / p.Pref) ** e : NaN);
  const star = furnStarPrice(rawStar);
  const salt = furnSaltPrice(rawSalt, prices);
  const tc = coefficient === undefined ? p.T[style] : sNum(coefficient);
  return { D, star, salt, cur, final: cur === "盐晶石" ? salt : cur === "星钱" ? star : NaN, style, tc, rawStar, rawSalt };
}

function furnPlanCompute(get, rows, util) {
  const p = realParams("furn", get);
  const prices = [];
  for (let r = VEH_V2.priceFrom; r <= VEH_V2.priceTo; r++) { const v = sNum(get(`J${r}`)); if (sIsNum(v)) prices.push(v); }
  const tStar = sNum(get(FURN_PLAN.bedStar)), tSalt = sNum(get(FURN_PLAN.bedSalt)), e = sNum(get(FURN_PLAN.saltExp));
  const uOf = (it) => String(util?.[String(it.A)]?.util || "");
  const D = rows.map((it) => rmbOf("furn", it));
  const wStar = rows.map((it, i) => furnStarWeight(p, D[i], it.F));
  const wSalt = rows.map((it, i) => (sIsNum(D[i]) && D[i] > 0 ? (D[i] / p.Pref) ** e : NaN));
  const live = rows.map((it) => it.E === "是");
  const bed = FURN_ROOMS.find((x) => x.anchor);
  const ref = (track, w) => {
    const pool = rows.map((it, i) => i).filter((i) => live[i] && furnTrack(rows[i]) === track && sIsNum(w[i]));
    const parts = bed.slots.map((sl) => {
      const c = furnSlotCands(sl, pool, (i) => rows[i].B, (i) => uOf(rows[i]));
      const rep = lowMedianIdx(c.ix, (i) => w[i]);
      return { slot: sl.name, n: sl.n, cnt: c.ix.length, note: c.note, rep, med: rep >= 0 ? w[rep] : NaN };
    });
    return { parts, sum: parts.reduce((s, x) => s + (sIsNum(x.med) ? x.med * x.n : 0), 0), missing: parts.filter((x) => !x.cnt).map((x) => x.slot) };
  };
  const refStar = ref("star", wStar), refSalt = ref("salt", wSalt);
  const K = refStar.sum > 0 ? tStar / refStar.sum : NaN, U = refSalt.sum > 0 ? tSalt / refSalt.sum : NaN;
  const plan = { p, K, U, e, tStar, tSalt, refStar, refSalt, prices };
  const res = rows.map((it, i) => ({
    ...furnPlanItem(plan, D[i], it.F, furnTrack(it) ? it.G : ""), u: uOf(it), live: live[i],
  }));
  if(typeof pcTune==='function')res.forEach((r,i)=>{if(Number.isFinite(r.final))r.final=pcTune('furn',r.style,r.cur,rows[i].A,r.cur==='星钱'?r.rawStar:r.rawSalt,r.final,null,v=>r.cur==='星钱'?furnStarPrice(v):furnSaltPrice(v,prices),r);});
  return { ...plan, res };
}
function furnRoomTotal(room, idx, rows, res) {
  const ok = idx.filter((i) => sIsNum(res[i].final));
  const parts = room.slots.map((sl) => {
    const c = furnSlotCands(sl, ok, (i) => rows[i].B, (i) => res[i].u);
    const rep = lowMedianIdx(c.ix, (i) => res[i].final);
    return { slot: sl.name, n: sl.n, cnt: c.ix.length, note: c.note, rep, med: rep >= 0 ? res[rep].final : NaN };
  });
  return { parts, total: parts.reduce((s, x) => s + (sIsNum(x.med) ? x.med * x.n : 0), 0), missing: parts.filter((x) => !x.cnt).map((x) => x.slot) };
}

const FURN_SUITE_STYLES = {
  Building_NordicMinimalWhite: "北欧简约",
  Building_ModernNoir: "现代摩登",
  Building_RattanWeaving: "编藤",
  Building_EuropeanClassic: "欧洲古典",
};
const FURN_SUITE_REFERENCES = {
  Nightstand: "1301070008", Wardrobe: "1307020013", Fridge: "1311010008", Stove: "1513010008",
  Seasoning: "1510110014", Table: "1301010010", Chairs: "1302010028", Bath: "1305050021",
  Shelf: "1307030014", Toilet: "1302100006", TowelRack: "1508040014", TV: "1507010001",
};

function furnSuiteCandidates(rows, catalog, supplements, liveIds) {
  const items = new Map();
  for (const row of rows) {
    const info = catalog[row.A];
    const rmb = rmbOf("furn", row);
    if (!info || !(rmb > 0)) continue;
    items.set(row.A, { ...info, id: row.A, name: row.B, style: row.F, rmb, live: liveIds.has(row.A) });
  }
  for (const { id, rmb, comparable } of supplements) {
    if (items.has(id)) continue;
    const info = catalog[id];
    items.set(id, { ...info, id, style: FURN_SUITE_STYLES[info.style] || "", rmb, anchor: true, comparable });
  }
  return items;
}

function furnSuiteTotal(room, style, items, plan) {
  const cur = style === "欧洲古典" ? "盐晶石" : "星钱";
  const priceOf = (item) => cur === "盐晶石"
    ? furnSaltPrice(plan.U * (item.rmb / plan.p.Pref) ** plan.e, plan.prices)
    : furnStarPrice(plan.K * furnStarWeight(plan.p, item.rmb, style));
  const all = [...items.values()];
  const parts = room.slots.map((sl) => {
    const own = furnSlotCands(sl, all.filter((item) => item.style === style), (x) => x.name, (x) => x.util);
    if (own.ix.length) {
      const k = lowMedianIdx(own.ix.map((_, i) => i), (i) => priceOf(own.ix[i]));
      const item = own.ix[k];
      return { slot: sl.name, n: sl.n, note: own.note, cnt: own.ix.length, item, price: priceOf(item) };
    }
    const prim = sl.rules[0].u[0], refItem = items.get(FURN_SUITE_REFERENCES[prim]);
    if (refItem && slotRuleOk(sl.rules[0], refItem.name, refItem.util)) return { slot: sl.name, n: sl.n, note: "", cnt: 0, item: refItem, price: priceOf(refItem), ref: true };
    const other = furnSlotCands(sl, all.filter((item) => item.style !== style), (x) => x.name, (x) => x.util);
    if (other.ix.length) {
      const k = lowMedianIdx(other.ix.map((_, i) => i), (i) => priceOf(other.ix[i]));
      return { slot: sl.name, n: sl.n, note: other.note, cnt: 0, item: other.ix[k], price: priceOf(other.ix[k]), ref: true };
    }
    return { slot: sl.name, n: sl.n, note: "", cnt: 0, item: null, price: NaN };
  });
  const missing = parts.filter((part) => !sIsNum(part.price)).map((part) => part.slot);
  const total = missing.length ? NaN : parts.reduce((sum, part) => sum + part.price * part.n, 0);
  return { parts, total, missing, cur };
}



const CBT1_FURN_STYLES = [
  ["纸壳", "furnCbt1Cardboard", 1, "物价已按图上的纸板实物估，系数不再打折"],
  ["散件", "furnCbt1Misc", 1, "缺少系列风格的单品沿用中性系数"],
];
const CBT1_SNACK_CELL = "furnCbt1SnackRmb";
const CBT1_SNACK_DEFAULT = 100;
const positiveOr = (value, fallback) => Number(value) > 0 ? Number(value) : fallback;

const CBT1_FURN_COLUMNS = {
  resource: { title: "资源", width: 300, min: 176 },
  category: { title: "资源分类与功能", width: 160, min: 90 },
  style: { title: "风格、套装与稀有度", width: 205, min: 90 },
  price: { title: "CBT1 方案价", width: 160, min: 90 },
  review: { title: "看图、功能与交互", width: 270, min: 90 },
  comparison: { title: "价格对照", width: 125, min: 90 },
  delivery: { title: "投放方式 / 生产状态", width: 220, min: 100 },
  specialNeeds: { title: "特殊需求", width: 160, min: 100 },
};
const cbt1FurnitureWidth = (key, width) => Math.max(CBT1_FURN_COLUMNS[key].min, Math.min(1200, Math.round(width)));
const cbt1FurnitureColumnOrder = (order = []) => [...new Set([...order, ...Object.keys(CBT1_FURN_COLUMNS)])]
  .filter((key) => Object.hasOwn(CBT1_FURN_COLUMNS, key));
const CBT1_CUSTOM_METHOD_PREFIX = "local:";
const CBT1_METHOD_NAME_LIMIT = 40;

function normalizeCbt1FurnitureEdits(edits) {
  const defaults = Object.keys(CBT1_FURN_COLUMNS);
  const order = cbt1FurnitureColumnOrder(Array.isArray(edits?.order) ? edits.order : []);
  const widths = Object.fromEntries(defaults.flatMap((key) => {
    const width = edits?.widths?.[key];
    return Number.isFinite(width) ? [[key, cbt1FurnitureWidth(key, width)]] : [];
  }));
  const methods = Object.fromEntries(Object.entries(edits?.methods || {}).sort().filter(([, values]) => Array.isArray(values))
    .map(([id, values]) => [id, [...new Set(values.filter((value) => typeof value === "string" && value))]]));
  const methodCatalog = Object.fromEntries(Object.entries(edits?.methodCatalog || {}).sort()
    .filter(([key, label]) => key && (label === null || typeof label === "string" && label.trim()))
    .map(([key, label]) => [key, label === null ? null : label.trim().slice(0, CBT1_METHOD_NAME_LIMIT)]));
  return { order: order.every((key, i) => key === defaults[i]) ? [] : order, widths, methods, methodCatalog };
}

const cbt1FurnitureMethodKey = (item) => item.recordId || item.asset;

function cbt1FurnitureMethodLabel(key, edits) {
  if (Object.hasOwn(edits.methodCatalog, key)) return edits.methodCatalog[key];
  return key.startsWith(CBT1_CUSTOM_METHOD_PREFIX) ? null : key;
}

function cbt1FurnitureMethodOptions(source, edits) {
  const keys = new Set([...source, ...Object.values(edits.methods).flat(), ...Object.keys(edits.methodCatalog)]);
  return [...keys].map((key) => [key, cbt1FurnitureMethodLabel(key, edits)]).filter(([, label]) => label !== null);
}

function cbt1FurnitureMethods(item, edits) {
  const id = cbt1FurnitureMethodKey(item);
  const keys = Object.hasOwn(edits.methods, id) ? edits.methods[id] : item.methods || [];
  return keys.filter((key) => cbt1FurnitureMethodLabel(key, edits) !== null);
}

const sameCbt1MethodSelection = (left, right) => left.length === right.length && left.every((key) => right.includes(key));

function cbt1FurnitureMethodOverride(item, edits, keys) {
  const source = (item.methods || []).filter((key) => cbt1FurnitureMethodLabel(key, edits) !== null);
  return sameCbt1MethodSelection(keys, source) ? null : keys;
}

function planCbt1FurnitureDelivery(items, edits, action, selected) {
  const keys = [...new Set(selected)].filter((key) => cbt1FurnitureMethodLabel(key, edits) !== null);
  const operations = {
    append: (before) => [...new Set([...before, ...keys])],
    remove: (before) => before.filter((key) => !keys.includes(key)),
    replace: () => keys,
    clear: () => [],
  };
  if (!Object.hasOwn(operations, action) || (!keys.length && action !== "clear")) return [];
  const plan = [];
  for (const item of items) {
    const before = cbt1FurnitureMethods(item, edits), after = operations[action](before);
    if (!sameCbt1MethodSelection(before, after)) {
      plan.push({ item, id: cbt1FurnitureMethodKey(item), before, after, override: cbt1FurnitureMethodOverride(item, edits, after) });
    }
  }
  return plan;
}

const CBT1_FURN_NEED_SYSTEMS = ["萌友居住与建造", "功能区"];

function indexCbt1FurnitureNeeds(records) {
  const byId = new Map();
  for (const record of records) {
    const id = /^ItemID\s*[:：]\s*(\d+)$/.exec((record["识别类型:唯一标识"] || "").trim())?.[1];
    if (!id) continue;
    const systems = CBT1_FURN_NEED_SYSTEMS.filter((system) => record["需求系统"]?.includes(system));
    if (systems.length) byId.set(id, new Set([...(byId.get(id) || []), ...systems]));
  }
  return Object.fromEntries([...byId].map(([id, systems]) => [id, CBT1_FURN_NEED_SYSTEMS.filter((system) => systems.has(system))]));
}

function cbt1FurnitureParams(items) {
  return [
    ...CBT1_FURN_STYLES.map(([style, cell, v, note]) => [cell, { v, label: `家具 CBT1 · T · ${style}`, note }]),
    ...(items && !items.some((item) => item.rmbCell) ? [] : [[CBT1_SNACK_CELL, { v: CBT1_SNACK_DEFAULT, label: "家具 CBT1 · 小零食陈列组物价（元）", note: "没有看图估价的小零食才用这个物价" }]]),
  ];
}
const isCbt1FurnitureCell = (cell) => String(cell).startsWith("shop-unit-") || cell === CBT1_SNACK_CELL || CBT1_FURN_STYLES.some(([, key]) => key === cell);

function cbt1FurniturePrice(item, plan, rowsById, get) {
  const unit = plan?.shopUnits?.get(String(item.id));
  if (unit) return { ...unit.reference, ...unit, shopUnit: unit };
  if (item.fixed) return { ...cbt1FurniturePrice({ ...item, fixed: null }, plan, rowsById, get), final: item.fixed.amount, cur: item.fixed.currency };
  const row = rowsById.get(item.id);
  if (row?.pl.final > 0) return row.pl;
  const param = CBT1_FURN_STYLES.find(([style]) => style === item.style);
  const track = row?.it.G || item.currency;
  const style = row?.it.F || item.style;
  const rmb = item.rmbCell ? positiveOr(get(item.rmbCell), item.rmb) : item.rmb;
  const coefficient = param && style === item.style ? positiveOr(get(param[1]), param[2]) : undefined;
  return furnPlanItem(plan, rmb, style, track, coefficient);
}

const FIXED_PRICE_STATE = "用户定价";


function applyFixedFurniturePrices(homeRows, cbt1Items, fixed) {
  for (const row of [...homeRows, ...cbt1Items]) {
    if (!row.before) continue;
    Object.assign(row, row.before);
    delete row.before;
    delete row.fixed;
  }
  const missing = new Set(Object.keys(fixed));
  for (const [rows, home] of [[homeRows, true], [cbt1Items, false]]) {
    for (const row of rows) {
      const price = fixed[row.id];
      if (!price) continue;
      if (!(Number(price.amount) > 0) || !price.currency || !price.source) throw new Error(`用户定价缺售价、币种或来源：${row.id}`);
      missing.delete(String(row.id));
      const before = { priceState: row.priceState, basis: row.basis };
      if (home) Object.assign(before, { amount: row.amount, currency: row.currency });
      Object.assign(row, { before, priceState: FIXED_PRICE_STATE, basis: home ? `${price.source}；原参考价 ${row.amount}（${row.basis}）` : `${price.source}；${row.basis}` });
      if (home) Object.assign(row, { amount: String(price.amount), currency: price.currency });
      else row.fixed = { amount: Number(price.amount), currency: price.currency };
    }
  }
  if (missing.size) throw new Error(`用户定价的道具不在家装目录：${[...missing].join("、")}`);
  return Object.keys(fixed).length;
}

const furnitureColorFamily = (asset) => String(asset ?? "").replace(/_(\d{2,3})[a-z](?=_|$)/gi, "_$1");

const baseLabel = (value) => String(value?.[0] || "").split("/")[0];
const hasFurnitureName = (name) => !!name && !/^(家具|摆件|物件|占位.*)$/.test(name);


function buildCbt1Furniture(records, shopRows, homeRows, layoutRows, mainCatalog, props, anchors, reviewed = {}) {
  const shop = new Map(shopRows.map((row) => [row.A, row]));
  const home = new Map(homeRows.filter((row) => row.id).map((row) => [row.id, row]));
  const layout = new Map(layoutRows.map((row) => [row.A, row]));
  const pricedFamilies = new Map();
  for (const row of shopRows) {
    const family = furnitureColorFamily(home.get(row.A)?.asset), rmb = rmbOf("furn", row);
    if (family && rmb > 0 && !pricedFamilies.has(family)) pricedFamilies.set(family, { rmb, name: row.B });
  }
  const entries = records.map((record) => {
    const id = String(record.PropID || "").trim();
    const asset = String(record["资产ID"] || "").trim();
    const old = shop.get(id), directory = home.get(id), supplemental = layout.get(id);
    const style = old?.F || baseLabel(record["套装分类依据1"]) || FURN_SUITE_STYLES[record.ArtStyle?.[0]] || "散件";
    const minor = baseLabel(record["小类"]), major = baseLabel(record["大类"]);
    const displayName = [record.Name, mainCatalog[id]?.name, directory?.name, old?.B, supplemental?.B].find(hasFurnitureName);
    const shopRmb = old && rmbOf("furn", old);
    const family = furnitureColorFamily(asset), priced = pricedFamilies.get(family), review = reviewed[family];
    const useReview = review?.rmb > 0 && !(shopRmb > 0) && !priced;
    const [rmb, basis] = shopRmb > 0 ? [shopRmb, "已有家具现实物价"]
      : priced ? [priced.rmb, `同款换色 · ${priced.name}`]
        : useReview ? [review.rmb, "看图、功能与交互重估"] : [supplemental?.D, supplemental?.source || ""];
    return {
      id, asset, recordId: record.record_id, name: displayName || (minor || major || "家具") + " · " + asset.split("_").slice(-2).join("_"),
      style, major, minor, kind: directory?.kind || "摆放家具", suite: record.SuiteName || "",
      util: mainCatalog[id]?.util || directory?.util || supplemental?.util || props[id]?.util || "",
      rarity: record.Rarity?.[0] || "", family, icon: directory?.icon || "",
      life: directory?.life || "", play: directory?.play || "", playAmount: directory?.playAmount ?? "", playSource: directory?.playSource || "",
      methods: record["投放方式"] || [], production: record["资源生产状态"]?.[0] || "",
      currency: old?.G || (style === "欧洲古典" ? "盐晶石" : "星钱"), rmb, basis,
      priceState: old && shopRmb > 0 ? "已有定价" : useReview ? "看图重估" : "初版预估",
      ...(review && { act: review.act }), reviewState: useReview ? "本次重估" : shopRmb > 0 || priced ? "沿用原价" : "待看图估价",
    };
  });
  const byFamily = new Map(), byType = new Map();
  for (const item of entries) {
    if (!(item.rmb > 0)) continue;
    if (!byFamily.has(item.family)) byFamily.set(item.family, item);
    for (const key of [`${item.style}|${item.minor}`, item.minor, `|${item.major}`]) {
      if (!byType.has(key)) byType.set(key, new Map());
      byType.get(key).set(item.family, byFamily.get(item.family).rmb);
    }
  }
  for (const item of entries) {
    if (item.rmb > 0) continue;
    const sameFamily = byFamily.get(item.family);
    const group = [
      [`${item.style}|${item.minor}`, `同风格·${item.minor}物价中位`],
      [item.minor, `${item.minor}物价中位`],
    ].find(([key]) => byType.get(key)?.size);
    const priceBasis = [
      [sameFamily?.rmb, `同款换色 · ${sameFamily?.name || ""}`],
      [group && shopMedian([...byType.get(group[0]).values()]), group?.[1]],
      [anchors.thirdLevelAnchors[item.minor], `现实物价小类锚点 · ${item.minor}`],
      [anchors.secondLevelAnchors[item.major.replace(/类$/, "")], `现实物价品类锚点 · ${item.major}`],
      [byType.has(`|${item.major}`) && shopMedian([...byType.get(`|${item.major}`).values()]), `${item.major}物价中位`],
      [item.major === "墙饰类" && anchors.secondLevelAnchors["挂饰"], "相邻品类锚点 · 挂饰"],
    ].find(([amount]) => amount > 0);
    if (priceBasis) {
      [item.rmb, item.basis] = priceBasis;
    } else if (item.minor === "小零食") {
      Object.assign(item, { rmbCell: CBT1_SNACK_CELL, rmb: CBT1_SNACK_DEFAULT, basis: "参数中心 · 小零食陈列组物价" });
    } else {
      throw new Error(`CBT1 家具缺估价参照：${item.asset}（${item.major} / ${item.minor}）`);
    }
  }
  return entries;
}



const CITY_FURNITURE_FIELDS = ["Util", "Rarity", "Factor", "Minutes"];
const CITY_FURNITURE_MULTIPLIER = "cityFurnMultiplier";
const CITY_FURNITURE_TARGET = "cityFurnTargetMinutes";
const CITY_FURNITURE_REFERENCE = { goods: "10101", gainId: "1301010031", util: "Table", rarity: "N" };
const cityFurnitureCell = (field, goods) => `cityFurn${field}-${goods}`;
const isCityFurnitureCell = (key) => [CITY_FURNITURE_TARGET, CITY_FURNITURE_MULTIPLIER].includes(key) || /^cityFurn(?:Util|Rarity|Factor|Minutes)-\d+$/.test(String(key));

function cityFurnitureParams(city, targets, rules = {}, referenceMinutes = "") {
  return [[CITY_FURNITURE_TARGET, { v: referenceMinutes, label: "城市家具 · 目标分钟" }], ...city.filter((g) => g.shop === 105).flatMap((g) => {
    const target = targets[g.gainId] || {}, rule = rules[g.gainId] || {};
    return [["Util", rule.util || target.util || "", "参考类型"], ["Rarity", target.rarity || "", "参考档位"], ["Minutes", "", "单品目标分钟"]]
      .map(([field, v, label]) => [cityFurnitureCell(field, g.goods), { v, label: `城市家具 · ${g.name} · ${label}` }]);
  })];
}

function cityFurnitureCatalog(rows, prices, utilities, props) {
  return new Map(rows.map((it, i) => [String(it.A), {
    id: String(it.A), name: it.B, style: it.F,
    util: utilities[it.A]?.util || "", rarity: props[it.A]?.rarity || "",
    price: prices[i]?.cur === "星钱" && prices[i]?.final > 0 ? prices[i].final : NaN,
  }]));
}

function cityFurnitureReference(g, catalog, util, rarity) {
  const samples = [...catalog.values()].filter((it) => it.id !== String(g.gainId) && util && rarity && it.util === util && it.rarity === rarity && Number.isFinite(it.price) && it.price > 0)
    .sort((a, b) => a.price - b.price || a.id.localeCompare(b.id));
  const price = samples.length ? shopMedian(samples.map((it) => it.price)) : NaN;
  return { util, rarity, samples, count: samples.length, price };
}

function cityFurnitureBenchmark(catalog, get) {
  const g = CITY_FURNITURE_REFERENCE;
  return cityFurnitureReference(g, catalog, get(cityFurnitureCell("Util", g.goods)) || g.util, get(cityFurnitureCell("Rarity", g.goods)) || g.rarity);
}

function cityFurnitureQuote(g, catalog, get) {
  const util = get(cityFurnitureCell("Util", g.goods)), rarity = get(cityFurnitureCell("Rarity", g.goods)), pm = Number(get("B2"));
  const reference = cityFurnitureReference(g, catalog, util, rarity), { price } = reference;
  const anchor = cityFurnitureBenchmark(catalog, get);
  const rawTarget = Number(get(CITY_FURNITURE_TARGET));
  const targetMinutes = rawTarget > 0 && Number.isFinite(rawTarget) ? rawTarget : anchor.price / pm;
  const referenceMinutes = pm > 0 ? price / pm : NaN;
  const defaultMinutes = anchor.price > 0 ? targetMinutes * price / anchor.price : NaN;
  const override = get(cityFurnitureCell("Minutes", g.goods));
  const minutes = override !== "" && Number.isFinite(Number(override)) && Number(override) > 0 ? Number(override) : defaultMinutes;
  return { ...reference, anchorPrice: anchor.price, targetMinutes, referenceMinutes, defaultMinutes, override, minutes };
}

function migrateCityFurnitureCells(cells, city, catalog, baseGet) {
  const goods = city.filter((g) => g.shop === 105);
  const legacyKeys = [CITY_FURNITURE_MULTIPLIER, ...goods.map((g) => cityFurnitureCell("Factor", g.goods))];
  if (!legacyKeys.some((k) => Object.hasOwn(cells, k))) return { cells, changed: false };
  const out = { ...cells }, get = (a) => Object.hasOwn(cells, a) ? cells[a] : baseGet(a);
  const positive = (x) => Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 1;
  const mult = positive(get(CITY_FURNITURE_MULTIPLIER)), factors = goods.map((g) => positive(get(cityFurnitureCell("Factor", g.goods))));
  const common = factors.every((v) => Math.abs(v - factors[0]) < 1e-12);
  const pm = Number(get("B2")), anchor = cityFurnitureBenchmark(catalog, get);
  if (!Object.hasOwn(out, CITY_FURNITURE_TARGET)) {
    out[CITY_FURNITURE_TARGET] = anchor.price / pm * mult * (common ? factors[0] : 1);
    if (!Number.isFinite(out[CITY_FURNITURE_TARGET]) || out[CITY_FURNITURE_TARGET] <= 0) throw new Error("家具参考样本不足，无法保留原倍率价格");
    if (!common) goods.forEach((g, i) => {
      const key = cityFurnitureCell("Minutes", g.goods);
      if (Number(out[key]) > 0) return;
      const ref = cityFurnitureReference(g, catalog, get(cityFurnitureCell("Util", g.goods)), get(cityFurnitureCell("Rarity", g.goods)));
      if (Number.isFinite(ref.price) && ref.price > 0 && factors[i] !== 1) out[key] = ref.price / pm * mult * factors[i];
    });
  }
  for (const key of legacyKeys) delete out[key];
  return { cells: out, changed: true };
}




function cityFormalIncome(cfg) {
  const x = cfg.income;
  const weekly = x.daily * 7 + x.parade * 7 / x.paradeEvery;
  const avgDaily = weekly / 7;
  const days = x.weeks * 7;
  const halfYear = weekly * x.weeks;
  const perMinute = x.daily / x.dailyMinutes;
  const weeklyMinutes = x.dailyMinutes * 7 + x.paradeMinutes * 7 / x.paradeEvery;
  return { ...x, weekly, avgDaily, days, halfYear, target: halfYear * x.shelfShare, perMinute, weeklyMinutes, blendPerMinute: weekly / weeklyMinutes };
}

const cityFormalDays = (price, inc) => price / inc.avgDaily;
const cityFormalPlayMinutes = (price, inc) => price / inc.perMinute;

function cityFormalTiers(cfg, inc) {
  const tiers = cfg.tiers.map((t) => ({ ...t, subtotal: t.base * t.count, days: cityFormalDays(t.base, inc), playMinutes: cityFormalPlayMinutes(t.base, inc) }));
  const total = tiers.reduce((s, t) => s + t.subtotal, 0);
  const count = tiers.reduce((s, t) => s + t.count, 0);
  for (const t of tiers) t.share = total > 0 ? t.subtotal / total : NaN;
  const small = tiers.filter((t) => t.key === "T1" || t.key === "T2");
  const big = tiers.filter((t) => t.key === "T4" || t.key === "T5");
  const smallCount = small.reduce((s, t) => s + t.count, 0), smallTotal = small.reduce((s, t) => s + t.subtotal, 0);
  return {
    tiers, total, count, gap: total - inc.target,
    buyoutDays: total / inc.avgDaily, perDay: count / inc.days,
    smallShare: count > 0 ? smallCount / count : NaN,
    bigShare: total > 0 ? big.reduce((s, t) => s + t.subtotal, 0) / total : NaN,
    dailySmallSpend: smallCount > 0 ? smallTotal / smallCount / inc.avgDaily : NaN,
  };
}

function cityFormalTierOf(price, tiers) {
  if (!(price > 0)) return null;
  const t = tiers.find((x) => price <= x.hi) || tiers[tiers.length - 1];
  return { key: t.key, name: t.name, lo: t.lo, hi: t.hi, inBand: price >= t.lo && price <= t.hi };
}

function cityFormalPack(cfg) {
  const n = cfg.pack.themes;
  const rows = cfg.pack.rows.map((r) => ({ ...r, subtotal: r.count * r.price, halfCount: r.count * n, halfTotal: r.count * r.price * n }));
  const f = cfg.pack.flagship;
  const flagship = { ...f, halfCount: f.count, halfTotal: f.count * f.price };
  const perTheme = { count: rows.reduce((s, r) => s + r.count, 0), total: rows.reduce((s, r) => s + r.subtotal, 0) };
  const byTier = {};
  for (const r of rows) byTier[r.tier] = (byTier[r.tier] || 0) + r.count;
  const art = {};
  for (const r of rows) art[r.art] = (art[r.art] || 0) + r.count;
  return {
    rows, flagship, perTheme, byTier, art, themes: n,
    halfCount: rows.reduce((s, r) => s + r.halfCount, 0) + flagship.halfCount,
    halfTotal: rows.reduce((s, r) => s + r.halfTotal, 0) + flagship.halfTotal,
  };
}

function cityFormalPool(cfg) {
  const items = [];
  for (const t of cfg.tiers) {
    const [lo, hi] = t.pool || [t.lo, t.hi];
    if (t.count === 1) { items.push({ tier: t.key, price: t.base }); continue; }
    const half = Math.min(t.base - lo, hi - t.base) * 0.6;
    for (let i = 0; i < t.count; i++) {
      const p = t.base - half + 2 * half * i / (t.count - 1);
      items.push({ tier: t.key, price: Math.round(p / 10) * 10 });
    }
  }
  return items;
}

const pyRound = (x, d) => { const k = 10 ** d; const v = x * k; const r = Math.round(v); return (Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r) / k; };

function cityFormalSimulate(cfg, pool, rate) {
  const x = cfg.income;
  const small = pool.filter((p) => p.tier === "T1" || p.tier === "T2").map((p) => p.price).sort((a, b) => a - b);
  const big = pool.filter((p) => !(p.tier === "T1" || p.tier === "T2")).map((p) => p.price).sort((a, b) => a - b);
  let bal = 0, day = 0, buyDays = 0, gap = 0, maxGap = 0, bought = 0, smallDone = null;
  while (small.length || big.length) {
    day += 1;
    bal += x.daily * rate;
    if (day % x.paradeEvery === 0) bal += x.parade * rate;
    let got = false;
    if (small.length && bal >= small[0]) { bal -= small.shift(); got = true; bought += 1; if (!small.length) smallDone = day; }
    while (big.length && bal >= big[0]) { bal -= big.shift(); got = true; bought += 1; }
    if (got) { buyDays += 1; gap = 0; } else { gap += 1; maxGap = Math.max(maxGap, gap); }
    if (day > 2000) break;
  }
  return { rate, buyoutDay: day, buyoutWeek: pyRound(day / 7, 1), buyDays, buyDayRatio: day ? buyDays / day : NaN, maxGap, items: bought, smallDoneDay: smallDone };
}

function cityFormalModel(cfg) {
  const inc = cityFormalIncome(cfg);
  const tiers = cityFormalTiers(cfg, inc);
  const pool = cityFormalPool(cfg);
  const sims = cfg.sim.rates.map((r) => ({ ...cityFormalSimulate(cfg, pool, r.rate), label: r.label }));
  return { inc, tiers, pack: cityFormalPack(cfg), pool, poolTotal: pool.reduce((s, p) => s + p.price, 0), sims };
}

function cityFormalCompare(rows, model) {
  const out = rows.map((r) => {
    const tier = cityFormalTierOf(r.price, model.tiers.tiers);
    return { ...r, tier, days: r.price > 0 ? cityFormalDays(r.price, model.inc) : NaN, playMinutes: r.price > 0 ? cityFormalPlayMinutes(r.price, model.inc) : NaN };
  });
  const priced = out.filter((r) => r.price > 0);
  const total = priced.reduce((s, r) => s + r.price * (r.limit || 1), 0);
  return {
    rows: out, total, count: priced.length, purchases: priced.reduce((s, r) => s + (r.limit || 1), 0),
    outOfBand: priced.filter((r) => !r.tier.inBand).length,
    tiersUsed: [...new Set(priced.map((r) => r.tier.key))].sort(),
    minDays: priced.length ? Math.min(...priced.map((r) => r.days)) : NaN,
    maxDays: priced.length ? Math.max(...priced.map((r) => r.days)) : NaN,
    capDays: total / model.inc.daily, avgDays: total / model.inc.avgDaily,
  };
}

const cityLimitOf = (g) => { const m = /限购\s*(\d+)\s*次/.exec(String(g?.note || "")); return m ? Number(m[1]) : 1; };

const furnScheduleKey = (day, slot) => `${day}:${slot}`;
const furnScheduleType = (slot) => slot < 2 ? 0 : 1;

function furnSchedulePositions(schedule, ids) {
  const wanted = new Set(ids), positions = [];
  schedule.forEach((row, day) => row.forEach((id, slot) => {
    if (id && wanted.has(id)) positions.push({ day, slot, id });
  }));
  return positions;
}

function furnScheduleConnected(positions) {
  if (!positions.length) return false;
  const remaining = new Set(positions.map((p) => furnScheduleKey(p.day, p.slot)));
  const todo = [positions[0]];
  remaining.delete(furnScheduleKey(todo[0].day, todo[0].slot));
  while (todo.length) {
    const { day, slot } = todo.pop();
    for (const [d, s] of [[day - 1, slot], [day + 1, slot], [day, slot - 1], [day, slot + 1]]) {
      if (remaining.delete(furnScheduleKey(d, s))) todo.push({ day: d, slot: s });
    }
  }
  return remaining.size === 0;
}

function furnScheduleMovePlan(schedule, ids, grabbedId, target) {
  const unique = new Set(ids);
  const source = furnSchedulePositions(schedule, unique);
  const grabbed = source.find((p) => p.id === grabbedId);
  const invalid = (reason) => ({ ok: false, reason, source, targets: [] });
  if (!grabbed || source.length !== unique.size) return invalid('所选单品已变化，请重新选择');
  if (!furnScheduleConnected(source)) return invalid('请只选择上下或左右相邻的单品');
  if (!Number.isInteger(target?.day) || !Number.isInteger(target?.slot)) return invalid('拖到目标柜位后松开');
  const dy = target.day - grabbed.day, dx = target.slot - grabbed.slot;
  const targets = source.map((p) => ({ day: p.day + dy, slot: p.slot + dx, id: p.id }));
  if (targets.some((p) => p.day < 0 || p.slot < 0 || p.slot >= 5)) return invalid('目标空间不足，请换一个位置');
  if (targets.some((p, i) => furnScheduleType(p.slot) !== furnScheduleType(source[i].slot))) {
    return { ...invalid('大展柜只能与大展柜交换，小展柜只能与小展柜交换'), targets };
  }
  return { ok: true, source, targets, dy, dx, unchanged: !dy && !dx };
}

function furnScheduleSwap(schedule, ids, grabbedId, target) {
  const plan = furnScheduleMovePlan(schedule, ids, grabbedId, target);
  if (!plan.ok || plan.unchanged) return { ...plan, schedule };
  const next = schedule.map((row) => Array.from({ length: 5 }, (_, i) => row[i] || null));
  const rowAt = (day) => {
    while (next.length <= day) next.push(Array(5).fill(null));
    return next[day];
  };
  const from = new Set(plan.source.map((p) => furnScheduleKey(p.day, p.slot)));
  const to = new Set(plan.targets.map((p) => furnScheduleKey(p.day, p.slot)));
  for (const p of plan.source) rowAt(p.day)[p.slot] = null;
  for (const p of plan.targets) {
    if (!from.has(furnScheduleKey(p.day, p.slot))) {

      let day = p.day - plan.dy, slot = p.slot - plan.dx;
      while (to.has(furnScheduleKey(day, slot))) { day -= plan.dy; slot -= plan.dx; }
      rowAt(day)[slot] = schedule[p.day]?.[p.slot] || null;
    }
  }
  for (const p of plan.targets) rowAt(p.day)[p.slot] = p.id;
  while (next.length && next.at(-1).every((id) => !id)) next.pop();
  return { ...plan, schedule: next };
}

const FURN_DESKTOP_UTILS = new Set(['Book','PhotoFrame','Candle','Seasoning','ToothbrushHolder','Aromatherapy','KnifeHolder','Computer','Peripheral','Game','CoffeeMachine','TV','Ornaments','StorageBox','Cookware','Plant','Lamp','Audio']);
const FURN_DESKTOP_REQUIRED = new Set(['Book','PhotoFrame','Candle','Seasoning','ToothbrushHolder','Aromatherapy','KnifeHolder','Computer','Peripheral','Game','CoffeeMachine','TV']);
const FURN_FOUNDATIONS = { '贴地':314, '桌面':311, '挂壁':312, '贴顶':313 };

function furnitureDisplayItem(item, source, restriction) {
  const sizes=[item.size,item.renderSize].filter((s)=>Array.isArray(s)&&s.length===3&&s.every((v)=>Number.isFinite(v)&&v>=0));
  if (!sizes.length || !item.direction) return {allowed:[],foundation:null,mode:'待复核',status:'待复核',reason:'缺少尺寸或承载面证据'};
  const size=[0,1,2].map((i)=>Math.max(...sizes.map((s)=>s[i])));
  const [w,h,d]=size, direction=Number(String(item.direction).split(';')[0]);
  let mode=direction===0?'贴顶':direction>=2&&direction<=5?'挂壁':direction===1?'贴地':'待复核';
  const table=source.desktop;
  if (mode==='贴地' && (FURN_DESKTOP_REQUIRED.has(item.util) || (FURN_DESKTOP_UTILS.has(item.util) && w<=table.width && d<=table.depth && h<=table.smallDecorMaxHeight))) mode='桌面';
  const reasons=[];const allowed=[];
  for (const key of ['large','small']) {
    const s=source.spaces[key];
    if (mode==='桌面'&&(w>table.width+.0001||d>table.depth+.0001)) {reasons.push(s.label+'：商品超过311台面，需更大专用底座');continue;}
    if (key==='small'&&restriction?.smallCabinetAllowed===false) {reasons.push('小：'+restriction.reason);continue;}
    if (mode==='挂壁'&&!s.wall) {reasons.push(s.label+'：没有适配312挂点高度的背板');continue;}

    if (mode==='贴顶') {reasons.push(s.label+'：须复核313支架、偏置挂点及悬挂净空');continue;}
    const footprint=mode==='桌面'?[Math.max(w,table.width),Math.max(d,table.depth)]:[w,d];
    const height=h+(mode==='桌面'?table.height:0);
    if (s.height===null && height>source.spaces.small.height) {reasons.push(s.label+'：商品较高，上方净空未测得，需实机复核');continue;}
    if (footprint[0]>s.width+.0001||footprint[1]>s.depth+.0001) {reasons.push(s.label+'：整体宽深超过净空');continue;}
    if (s.height!==null&&height>s.height+.0001) {reasons.push(s.label+'：商品与底座合计高度超过净空');continue;}
    allowed.push(s.label);
  }
  const pending=!allowed.length || mode==='待复核';
  const note=mode==='贴顶'?'吊扇等顶挂件使用313；完成支架与净空复核后再安排。':mode==='挂壁'?'按墙面尺寸预判，312挂点与背板贴合仍须实机检查。':'按整体尺寸预判；现有固定点位、朝向及价签避让仍须实机检查。';
  return {allowed,mode,foundation:FURN_FOUNDATIONS[mode]??null,size:size.map((v)=>Math.round(v*1000)/1000),status:pending?'待复核':'尺寸预判',
    reason:[note,...reasons].join(' '),manualRestriction:restriction?.label||'',propId:item.propId};
}

function furnitureDisplayCatalog(source, restrictions) {
  return Object.fromEntries(Object.entries(source.items).map(([id,item])=>[id,furnitureDisplayItem(item,source,restrictions?.items?.[id])]));
}

function furniturePlacementCheck(item, slot) {
  const cabinet=slot<2?'大':'小';
  const dimensionsOk=!!item?.allowed?.includes(cabinet);
  const result=item?.placements?.[slot+1];
  const complete=!!item?.foundation && !!item?.propId && ['pass','review','blocked'].includes(result?.status);
  const reasons=[];
  if (!dimensionsOk) reasons.push(item?.manualRestriction && cabinet==='小' ? item.manualRestriction : '当前柜型需复核');
  if (!complete) reasons.push('缺挂载或点位证据');
  else if (result.status!=='pass') reasons.push(result.reason || '需复核挂载位置');
  const status=result?.status==='blocked'?'blocked':reasons.length?'review':'pass';
  return {status,reason:reasons.join('，'),dimensionsOk};
}

function furnitureDisplayPlan(schedule, catalog, geometrySources=[]) {
  const assignments=[],issues=[],bases=new Map();
  let dimensionChecksPassed=true;
  schedule.forEach((row,day)=>row.forEach((id,slot)=>{
    if (!id)return;
    const it=catalog?.[String(id)],cabinet=slot<2?'大':'小';
    const entry={day:day+1,slot:slot+1,itemId:String(id),goodsPropId:it?.propId??null,cabinet,mode:it?.mode??'待复核',foundationPropId:it?.foundation??null};
    assignments.push(entry);
    const check=furniturePlacementCheck(it,slot);
    if (!check.dimensionsOk) dimensionChecksPassed=false;
    if (check.status!=='pass') issues.push({...entry,...check,detail:it?.reason??'缺少陈列证据'});
    if (entry.foundationPropId&&entry.goodsPropId)bases.set(String(entry.goodsPropId),{GoodsPropId:Number(entry.goodsPropId),FoundationPropId:entry.foundationPropId,mode:entry.mode});
  }));
  const status=issues.some(x=>x.status==='blocked')?'blocked':issues.length?'review':'pass';
  return {schemaVersion:1,basis:'主干逐柜检查尺寸、挂载碰撞与购买星标。保留原排期，阻断或待复核不可转交。配表在目标分支重算并实机复验。',assignments,
    cabinetFoundation:[...bases.values()],issues,geometrySources,dimensionChecksPassed,status,
    placementChecksPassed:status==='pass' && assignments.length>0 && geometrySources.length>0,requiresPlacementReview:true};
}

const BASIC_ROOM_STYLES = ["北欧简约", "编藤", "生活氛围"];
const BASIC_ROOM_NEEDS = [
  { key: "fridge", name: "冰箱", demand: "萌友·饱腹", util: "Fridge" },
  { key: "water", name: "饮水机", demand: "萌友·口渴", util: "WaterDispenser" },
  { key: "toilet", name: "马桶", demand: "萌友·如厕", util: "Toilet" },
  { key: "bath", name: "沐浴家具", demand: "萌友·洗澡", util: "Bath" },
  { key: "tv", name: "电视", demand: "萌友·娱乐、主线", util: "TV" },
  { key: "bed", name: "床", demand: "萌友·睡眠", util: "Beds" },
  { key: "tvstand", name: "电视柜", demand: "主线", util: "TVStand" },
  { key: "coffee", name: "茶几", demand: "主线" },
  { key: "double", name: "双人沙发", demand: "主线" },
  { key: "single", name: "单人沙发", demand: "主线" },
];

function basicRoomMatch(item, util) {
  if (!BASIC_ROOM_STYLES.includes(item.F)) return null;
  let need = BASIC_ROOM_NEEDS.find((x) => x.util && x.util === util);
  let pending = "";
  const name = String(item.B || "");
  if (!need && util === "Table" && /茶几|藤木矮几/.test(name)) need = BASIC_ROOM_NEEDS.find((x) => x.key === "coffee");
  if (!need && /双人沙发/.test(name) && ["Sofa", "Chairs"].includes(util)) need = BASIC_ROOM_NEEDS.find((x) => x.key === "double");
  if (!need && util === "Sofa" && /沙发椅/.test(name)) need = BASIC_ROOM_NEEDS.find((x) => x.key === "single");
  if (!need && util === "Sofa" && /藤木沙发/.test(name)) { need = BASIC_ROOM_NEEDS.find((x) => x.key === "double"); pending = "沙发人数待确认"; }
  if (!need && util === "Chairs" && /藤木单人椅/.test(name)) { need = BASIC_ROOM_NEEDS.find((x) => x.key === "single"); pending = "配置为椅子，能否满足主线单人沙发待确认"; }
  return need ? { ...need, pending } : null;
}

function basicRoomSummary(rows, util) {
  return BASIC_ROOM_NEEDS.map((need) => ({ ...need, styles: BASIC_ROOM_STYLES.map((style) => {
    const found = rows.filter((it) => it.F === style).map((item) => ({ item, match: basicRoomMatch(item, util[item.A]?.util) })).filter((x) => x.match?.key === need.key);
    return { style, count: found.filter((x) => !x.match.pending).length, pending: found.filter((x) => x.match.pending).length };
  }) }));
}




const BRUSH_NONE = "none";
const BRUSH_UNLISTED_FIR = "未投放";

function brushIndex(brush) {
  const fir = (brush?.fir || []).filter((f) => f.id !== 0);
  const secName = brush?.sec || {};
  const firOfSec = {};
  for (const f of fir) for (const s of f.sec) if (!(String(s) in firOfSec)) firOfSec[String(s)] = f;
  const items = brush?.items || {};

  const of = (id) => {
    const s = items[String(id)];
    if (s == null) return null;
    const f = firOfSec[String(s)];
    return { sec: Number(s), secName: secName[String(s)] || String(s), fir: f ? f.id : null, firName: f ? f.name : BRUSH_UNLISTED_FIR };
  };

  const match = (id, key) => {
    if (!key) return true;
    const b = of(id);
    if (key === BRUSH_NONE) return !b;
    if (!b) return false;
    const [k, v] = key.split(":");
    return k === "f" ? String(b.fir) === v : k === "s" ? String(b.sec) === v : false;
  };
  const label = (key) => {
    if (!key) return "";
    if (key === BRUSH_NONE) return "未进建造界面";
    const [k, v] = key.split(":");
    if (k === "f") return fir.find((f) => String(f.id) === v)?.name || v;
    const f = firOfSec[v];
    return `${f ? f.name : BRUSH_UNLISTED_FIR} / ${secName[v] || v}`;
  };

  const tree = (ids) => {
    const cnt = new Map();
    let none = 0;
    for (const id of ids) { const b = of(id); if (!b) none++; else cnt.set(b.sec, (cnt.get(b.sec) || 0) + 1); }
    const groups = fir.map((f) => ({ key: `f:${f.id}`, name: f.name, belongs: f.belongs, n: f.sec.reduce((a, s) => a + (cnt.get(s) || 0), 0), secs: f.sec.map((s) => ({ key: `s:${s}`, name: secName[String(s)] || String(s), n: cnt.get(s) || 0 })) }));
    const orphan = Object.keys(secName).filter((s) => !(s in firOfSec)).map((s) => ({ key: `s:${s}`, name: secName[s], n: cnt.get(Number(s)) || 0 }));
    return { groups, orphan, none };
  };
  return { of, match, label, tree, source: brush?.source || null, problems: brush?.problems || [], count: Object.keys(items).length };
}


const LIST_BATCH = 120;

function listShown(total, prev, sig, step = LIST_BATCH) {
  const keep = prev && prev.sig === sig ? prev.shown : 0;
  return Math.min(total, Math.max(step, keep));
}

function listNext(total, shown, all, step = LIST_BATCH) {
  return all ? total : Math.min(total, shown + step);
}











const handheldWeight = (price, pref, alpha, k) => (price / pref) ** alpha * k;
const handheldUnit = (target, conv, ref) => target * conv / ref;
const INST_SHOP = 21;

const INST_GIFT_ITEM = 10011001;

const INST_TIERS = [
  { code: "basic", name: "平价", rarity: "N", cur: "星钱", unit: "分钟" },
  { code: "star", name: "精品·星钱档", rarity: "R", cur: "星钱", unit: "分钟" },
  { code: "salt", name: "精品·盐晶石档", rarity: "R", cur: "盐晶石", unit: "元" },
  { code: "lux", name: "轻奢", rarity: "SR", cur: "盐晶石", unit: "元" },
];
const INST_TOP = { name: "顶奢", rarity: "SSR", note: "暂不定价" };
const INST_TIER_NAMES = [...INST_TIERS.map((t) => t.name), INST_TOP.name];
const INST_RARITIES = ["N", "R", "SR", "SSR"];
const INST_CURS = ["星钱", "盐晶石"];
const INST_CUR_OF = { Coin: "星钱", Diamond: "盐晶石" };
const INST_PRICE_ID = { 星钱: "Coin", 盐晶石: "Diamond" };

const instCell = (name) => `inst-${name}`;
const instTierCell = (field, code) => `inst-${field}-${code}`; // field：target / ref / round
const instItemCell = (field, goods) => `inst-${field}-${goods}`; // field：k / rarity / cur

const isInstRoundCell = (key) => /^inst-round-(?:basic|star|salt|lux)$/.test(String(key));
function isInstrumentCell(key) {
  return isInstRoundCell(key) || /^inst-(?:alpha|pref|(?:target|ref)-(?:basic|star|salt|lux)|(?:k|rarity|cur)-\d+)$/.test(String(key));
}

function isRetiredNpcCell(key) {
  return /^npc(?:(?:Multiplier|Step)-(?:21|26)|Minutes-(?:21|26)-\d+|Music-.+)$/.test(String(key));
}
function instValueValid(key, v) {
  if (/^inst-rarity-/.test(key)) return INST_RARITIES.includes(v);
  if (/^inst-cur-/.test(key)) return INST_CURS.includes(v);
  if (isInstRoundCell(key)) return validPriceStep(v);
  if (key === instCell("alpha")) return typeof v === "number" && Number.isFinite(v) && v >= 0;
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

function instTierOf(rarity, cur) {
  return rarity === "N" ? "平价" : rarity === "R" ? (cur === "盐晶石" ? "精品·盐晶石档" : "精品·星钱档") : rarity === "SR" ? "轻奢" : rarity === "SSR" ? "顶奢" : "";
}

function instFamilies(rows, items) {
  const base = (row) => String(items?.[row.gainId]?.iconFile ?? "").replace(/\.png$/i, "").replace(/_\d+$/, "");
  const lead = new Map(), out = {};
  for (const row of rows) {
    const it = items?.[row.gainId] || {};
    const key = `${it.instrument ?? row.gainId}|${base(row) || row.gainId}`;
    if (!lead.has(key)) lead.set(key, row.goods);
    out[row.goods] = lead.get(key);
  }
  return out; // Goods → 首款 Goods
}

const instRoundingParams = () => INST_TIERS.map((t) => [instTierCell("round", t.code), { v: "", label: `乐器 · ${t.name} · 取整位数（${t.cur}）` }]);

function instPricingParams(shop, items, cfg) {
  const params = [
    [instCell("alpha"), { v: cfg.alpha, label: "乐器 · α 乐器价差指数" }],
    [instCell("pref"), { v: cfg.pref, label: "乐器 · P_ref 类别基准价（元）" }],
    ...instRoundingParams(),
  ];
  for (const t of INST_TIERS) {
    const d = cfg.tiers?.[t.code] || {};
    params.push([instTierCell("target", t.code), { v: d.target ?? "", label: `乐器 · ${t.name} · 目标值（${t.unit}）` }]);
    params.push([instTierCell("ref", t.code), { v: d.ref ?? 1, label: `乐器 · ${t.name} · 参照权重（冻结值）` }]);
  }
  for (const row of shop.rows) {
    const it = items?.[row.gainId] || {};
    params.push([instItemCell("k", row.goods), { v: "", label: `乐器 · ${row.name} · 乐器系数 k（空 = 1）` }]);
    params.push([instItemCell("rarity", row.goods), { v: it.rarity || "", label: `乐器 · ${row.name} · 定价稀有度` }]);
    params.push([instItemCell("cur", row.goods), { v: INST_CUR_OF[row.priceId] || "", label: `乐器 · ${row.name} · 售卖货币` }]);
  }
  return params;
}

const instNum = (v) => (v === "" || v == null ? NaN : Number(v));

function instCompute(shop, items, get) {
  const B2 = instNum(get("B2")), L2 = instNum(get("L2"));
  const alpha = instNum(get(instCell("alpha"))), Pref = instNum(get(instCell("pref")));
  const prices = [];
  for (let r = VEH_V2.priceFrom; r <= VEH_V2.priceTo; r++) { const v = instNum(get(`J${r}`)); if (Number.isFinite(v)) prices.push(v); }
  const tiers = INST_TIERS.map((t) => {
    const target = instNum(get(instTierCell("target", t.code))), ref = instNum(get(instTierCell("ref", t.code)));
    const roundKey = instTierCell("round", t.code), step = instNum(get(roundKey));
    const roundStep = instValueValid(roundKey, step) ? step : null;
    const conv = t.cur === "星钱" ? B2 : 1 / L2;
    return { ...t, target, ref, roundStep, conv, goal: target * conv, unitPrice: handheldUnit(target, conv, ref) };
  });
  const byName = new Map(tiers.map((t) => [t.name, t]));
  const fam = instFamilies(shop.rows, items);
  const seen = new Set();
  const rows = shop.rows.map((row) => {
    const it = items?.[row.gainId] || {};
    const lead = fam[row.goods];
    const pv = (f) => get(instItemCell(f, lead));
    const rarity = String(pv("rarity") || it.rarity || "");
    const curIn = String(pv("cur") || INST_CUR_OF[row.priceId] || "");
    const kIn = instNum(pv("k"));
    const k = Number.isFinite(kIn) && kIn > 0 ? kIn : 1;
    const D = instNum(it.rmb);
    const tier = instTierOf(rarity, curIn);
    const t = byName.get(tier);
    const w = Number.isFinite(D) && D > 0 && Pref > 0 && Number.isFinite(alpha) ? handheldWeight(D, Pref, alpha, k) : NaN;
    const typeKey = `${tier}\u0000${it.instrument ?? row.gainId}`;
    const flag = t && Number.isFinite(w) && !seen.has(typeKey) ? 1 : 0;
    if (tier) seen.add(typeKey);
    const cur = t ? t.cur : "";
    const raw = t && Number.isFinite(t.unitPrice) && Number.isFinite(w) ? t.unitPrice * w : NaN;
    let final = null;
    if (Number.isFinite(raw) && raw > 0) {
      if (t.roundStep != null) final = roundByPriceStep(raw, t.roundStep);
      else if (cur === "星钱") final = starRound(raw);
      else if (prices.length) final = sRoundSalt(raw, prices);
    }
    if(typeof pcTune==='function' && final!=null)final=pcTune('inst',tier,cur,row.goods,raw,final,cur==='星钱'?starRound(raw):prices.length?sRoundSalt(raw,prices):null,(v,useDefault)=>!useDefault&&t.roundStep!=null?roundByPriceStep(v,t.roundStep):cur==='星钱'?starRound(v):sRoundSalt(v,prices));
    const oldCur = INST_CUR_OF[row.priceId] || row.priceId;
    return { ...row, item: it, lead, follower: lead !== row.goods, rarity, curIn, k, kManual: Number.isFinite(kIn) && kIn > 0, D, w, tier, flag, cur, raw, final, oldCur,
      minutes: final != null && cur === "星钱" ? final / B2 : NaN, rmb: final != null && cur === "盐晶石" ? final * L2 : NaN };
  });
  const tierStats = {};
  for (const t of tiers) {
    const m = rows.filter((r) => r.tier === t.name && r.flag === 1);
    const live = m.length ? m.reduce((s, r) => s + r.w, 0) / m.length : NaN;
    const priced = m.filter((r) => r.final != null);
    const actual = priced.length ? priced.reduce((s, r) => s + r.final, 0) / priced.length : NaN;
    tierStats[t.name] = { ...t, live, actual, n: m.length, items: rows.filter((r) => r.tier === t.name).length };
  }

  const add = (o, cur, v) => { if (cur && Number.isFinite(v)) o[cur] = (o[cur] || 0) + v; return o; };
  const each = {}, buy = {}, full = {}, cfg = {};
  for (const r of rows) {
    const lim = Number(r.limit) > 0 ? Number(r.limit) : 1, gift = r.gainId === INST_GIFT_ITEM;
    if (r.final != null) { add(each, r.cur, r.final); if (!gift) add(buy, r.cur, r.final); add(full, r.cur, r.final * (gift ? lim - 1 : lim)); }
    add(cfg, r.oldCur, Number(r.price));
  }
  return { P: { alpha, Pref, B2, L2, prices }, tiers: tierStats, rows, sums: { each, buy, full, cfg }, complete: rows.every((r) => r.final != null) };
}

function instBudgetTarget(R, budgetStar) {
  const t = R.tiers["精品·星钱档"];
  if (!t || !(budgetStar > 0) || !(t.ref > 0) || !(R.P.B2 > 0)) return NaN;
  const sw = R.rows.filter((r) => r.tier === t.name && r.gainId !== INST_GIFT_ITEM && Number.isFinite(r.w)).reduce((s, r) => s + r.w, 0);
  return sw > 0 ? budgetStar * t.ref / sw / R.P.B2 : NaN;
}

function instPriceChanges(R) {
  return R.rows.filter((r) => r.final != null && (r.final !== Number(r.price) || r.cur !== r.oldCur)).map((r) => ({
    shop: r.shop, goods: r.goods, gain: r.gainId, gainType: r.gainType, name: r.name, tier: r.tier, rarity: r.rarity, w: r.w,
    cur: r.cur, priceId: INST_PRICE_ID[r.cur] || "", old: Number(r.price), oldCur: r.oldCur, oldPriceId: r.priceId, new: r.final,
    ...(r.cur === "星钱" ? { minutes: r.minutes } : { rmb: r.rmb }),
  }));
}




const isToyCell = key => /^toy-(price-310104|alpha|(target|ref|pref|round)-(use|gear)|(rmb|k)-\d+)$/.test(String(key));
function toyParams(shop) {
  const params = {};
  const add = (key, v, label) => { params['toy-' + key] = { v, label: '玩具店 · ' + label }; };
  add('alpha', shop.alpha, '价差指数 α');
  for (const t of shop.tiers) {
    add('round-' + t.code, '', t.name + '取整位数（星钱）');
    add('target-' + t.code, t.target, t.name + '每件分钟');
    add('pref-' + t.code, t.pref, t.name + '基准价（元）');
    add('ref-' + t.code, t.ref, t.name + '参照权重');
  }
  for (const r of shop.rows) {
    if (r.directPrice) {
      add('price-' + r.goods, r.other.price, r.name + '手填售价（星钱）');
      continue;
    }
    add('rmb-' + r.goods, r.rmb, r.name + '现实参考价（元）');
    add('k-' + r.goods, r.k, r.name + '功能系数 k');
  }
  return params;
}
function toyCompute(shop, get) {
  const B2 = Number(get('B2'));
  const value = key => {
    const v = get('toy-' + key);
    return typeof v === 'number' && Number.isFinite(v) && (v > 0 || (key === 'alpha' && v === 0)) ? v : NaN;
  };
  const alpha = value('alpha');
  const tiers = Object.fromEntries(shop.tiers.map(t => {
    const target = value('target-' + t.code), Pref = value('pref-' + t.code), ref = value('ref-' + t.code);
    const step = get('toy-round-' + t.code);
    const roundStep = step == null || step === '' ? null : step;
    return [t.code, { ...t, target, Pref, ref, roundStep, alpha, B2, cur: '星钱', unitPrice: B2 === 350 ? handheldUnit(target, B2, ref) : NaN }];
  }));
  const rows = shop.rows.map(r => {
    if (r.directPrice) {
      const price = value('price-' + r.goods);
      const final = B2 === 350 && Number.isSafeInteger(price) ? price : null;
      return { ...r, D:r.rmb, k:null, w:null, raw:null, final, tier:tiers[r.type].name,
        cur:'星钱', minutes:final == null ? null : final / B2 };
    }
    const t = tiers[r.type], D = value('rmb-' + r.goods), k = value('k-' + r.goods);
    const w = [D, k, alpha, t?.Pref].every(Number.isFinite) ? handheldWeight(D, t.Pref, alpha, k) : NaN;
    const raw = w * t?.unitPrice;
    const price = t?.roundStep == null ? starRound(raw) : roundByPriceStep(raw, t.roundStep);
    let final = Number.isSafeInteger(price) && price > 0 ? price : null;
    if(final!=null&&typeof pcTune==='function')final=pcTune('toy',t?.name,'星钱',r.goods,raw,final,null,v=>t.roundStep==null?starRound(v):roundByPriceStep(v,t.roundStep));
    return { ...r, D, k, w, raw, final, tier:t?.name, cur:'星钱', minutes: final == null ? null : final / B2 };
  });
  for (const t of Object.values(tiers)) {
    const group = rows.filter(r => r.type === t.code && !r.directPrice);
    t.live = group.reduce((s,r) => s + r.w, 0) / group.length;
  }
  const complete = rows.length > 0 && rows.every(r => r.final !== null);
  return { rows, tiers, complete };
}
function toyExport(shop, result) {
  const {shop:id, branch, stream, cl, marketDate, modelVersion} = shop;
  return result.rows.map(r => ({
    shop:id, branch, stream, cl, marketDate, modelVersion, status:'初估待确认',
    goods:r.goods, gain:r.gainId, gainType:'Item', name:r.name, tier:r.tier, rarity:r.rarity,
    old:r.price, oldPriceId:'Coin', priceId:'Coin', cur:r.cur, new:r.final, minutes:r.minutes,
    referenceCny:r.D, k:r.k, w:r.w, ...(r.directPrice ? {directPrice:true, roundStep:null} : {roundStep:result.tiers[r.type].roundStep}), ...(r.other ? {other:r.other} : {}),
  }));
}




































const FISH_SCENES = { Pool: "池塘", Ocean: "港口" };
const FISH_DEFAULTS = {
  base: 133.33, low: 50, high: 200, sec: 20, secGiant: 30, secSkilled: 14.6,
  bait: 20, ratio: 4, grid: 5, beta: 0.4, gamma: 0.15, giantPct: 30, junk: 1, premSR: 1, premSSR: 1, orderMult: 1.5,
  multSR: 15, multSSR: 40, rateStep: 5, baitEff: 80,
  probSRPool: 2, probSSRPool: 0.5, nSharePool: 70, probSROcean: 1, probSSROcean: 0.2, nShareOcean: 70, probSpread: 30, probSpreadNR: 30,
  junkShare: 5, weightTotal: 10000, func: 1.2, rod: 300, tankS: 200, tankM: 1100, tankL: 4000,
};

const FISH_SCENE_PARAMS = ["probSR", "probSSR", "nShare"];
const fishSceneKey = (k, scene) => `${k}${scene}`;

const isRetiredFishCell = (key) => ["fish-probSR", "fish-probSSR", "fish-nShare"].includes(String(key));
const fishSceneCells = (ks) => Object.keys(FISH_SCENES).flatMap((s) => ks.map((k) => `fish-${fishSceneKey(k, s)}`));
const isFishSceneProbCell = (key) => fishSceneCells(["probSR", "probSSR"]).includes(String(key));
const isFishSceneNShareCell = (key) => fishSceneCells(["nShare"]).includes(String(key));
const FISH_PARAM_LABELS = {
  base: "基准收益效率（星钱 / 分钟）", low: "期望区间下沿", high: "期望区间上沿",
  sec: "单竿秒数", secGiant: "巨型鱼单竿秒数", secSkilled: "熟练玩家单竿秒数",
  bait: "普通鱼饵买价", ratio: "买卖价比（鱼若上架：买价 ÷ 回收价）", grid: "取整粒度",
  beta: "耗时弹性 β（多久钓到 ^ β）", gamma: "现实物价弹性 γ（现实物价 ^ γ）", giantPct: "巨型鱼加价（%）", junk: "垃圾回收价",
  premSR: "SR 稀有溢价（倍，只加在 SR 鱼上）", premSSR: "SSR 稀有溢价（倍，只加在 SSR 鱼上）",
  orderMult: "邻里帮订单倍率（只给没有定难度的鱼；有难度的在邻里帮「难度与数量」改）",
  multSR: "SR 专精倍率（专精概率 ÷ 本身概率）", multSSR: "SSR 专精倍率", rateStep: "专精概率取整步长（%）", baitEff: "专精鱼饵收益目标（占基准 %）",
  probSRPool: "池塘 · SR 鱼的默认概率（%，每条可在表里单独改）", probSSRPool: "池塘 · SSR 鱼的默认概率（%，每条可在表里单独改）", nSharePool: "池塘 · N 鱼占 N + R 的比例（%）",
  probSROcean: "港口 · SR 鱼的默认概率（%，每条可在表里单独改）", probSSROcean: "港口 · SSR 鱼的默认概率（%，每条可在表里单独改）", nShareOcean: "港口 · N 鱼占 N + R 的比例（%）",
  probSpread: "SR、SSR 同档概率浮动范围（±%：同一钓鱼点同一稀有度内，现实物价最便宜的 × (1 + 范围)、最贵的 × (1 − 范围)；0 = 档内平分）",
  probSpreadNR: "N、R 同档概率浮动范围（±%：按现实钓获率分配，差距超出时等比例缩小到范围内；0 = 档内平分）",
  junkShare: "垃圾合计概率（%）", weightTotal: "每个场景的权重合计", func: "功能溢价（鱼竿、水族箱）", rod: "普通鱼竿买价",
  tankS: "小型水族箱现实物价（¥）", tankM: "中型水族箱现实物价（¥）", tankL: "大型水族箱现实物价（¥）",
};






const FISH_RMB = {
  河鲈: 180, 白条: 20, 草金鱼: 10, 鳑鲏: 25, 斗鱼: 150, 河豚: 200, 黄金锦鲤: 10000, 银龙鱼: 3000,
  鲣鱼: 120, 沙丁鱼: 12, 海鳗: 350, 鲱鱼: 50, 小丑鱼: 80, 带鱼: 600, 比目鱼: 220, 章鱼: 130, 海马: 250, 帝王鲑: 3500, 灯笼鱼: 1500, 大白鲨: 20000,
};
const FISH_RMB_BASIS = {
  河鲈: "图标：深褐带暗横纹的河鲈（五道黑）；游戏里 2.5～5 kg 的大个。养殖河鲈约 ¥50 / kg × 3.75 kg",
  白条: "图标：银蓝细长的白条（餐条）；约 ¥20 / kg × 1 kg。玩家认知是河里的小杂鱼",
  草金鱼: "图标：普通橙色草金鱼，没有花色；花鸟市场大规格一条约 ¥10",
  鳑鲏: "图标：蓝紫身、红眼、橙尾的婚姻色雄鱼；原生观赏鱼一条 ¥20～30",
  斗鱼: "图标：蓝粉白三色半月尾，品相接近赛级；普通半月 ¥50～100，精品 ¥200 以上",
  河豚: "图标：鼓气的黄色斑点河豚；养殖暗纹东方鲀约 ¥140 / kg × 1.4 kg，「拼死吃河豚」的名贵食材",
  鲣鱼: "图标：深蓝背银腹、金枪鱼体型；冰鲜鲣鱼约 ¥30 / kg × 4 kg",
  沙丁鱼: "图标：深灰紫细长小鱼；冰鲜约 ¥12 / kg × 1 kg。玩家认知是罐头鱼",
  海鳗: "图标：褐色带斑的长条海鳗；鲜海鳗约 ¥60 / kg × 5.75 kg（游戏里 L 体型、4～7.5 kg）",
  鲱鱼: "图标：灰绿背的鲱鱼；进口冰鲜约 ¥16 / kg × 3 kg。玩家认知是鲱鱼罐头",
  小丑鱼: "图标：橙白相间的公子小丑；人工繁殖大规格一条约 ¥80，《海底总动员》人气高",
  带鱼: "名字是带鱼，图标是皇带鱼（长条、红色背鳍）；没有商品市场，按深海稀见鱼估，描述也写「海底限量炫彩款」",
  比目鱼: "图标：褐黄扁平、底栖，接近多宝鱼；约 ¥70 / kg × 3.2 kg",
  章鱼: "图标：蓝色章鱼；鲜章鱼约 ¥70 / kg × 1.9 kg",
  海马: "图标：粉红条纹海马，游戏里重 0.2～0.7 kg 的大海马；活体观赏一条 ¥150～300",
  帝王鲑: "图标：国王鲑（奇努克），巨型 12～18 kg；批发 ¥220 / kg 以上，零售约 ¥250 / kg × 15 kg 后取整",
  黄金锦鲤: "图标：巨型金色锦鲤（山吹黄金），9～15 kg 的米级大鲤；大规格观赏锦鲤上万，描述写「见者财运滚滚来」",
  银龙鱼: "图标：银龙鱼（龙鱼里最便宜的一种），游戏里 10～16 kg 的特大个；80～90 cm 大规格约 ¥2,000～5,000",
  灯笼鱼: "名字是灯笼鱼，图标是头顶挂灯的红色深海鮟鱇（巨型 9～15 kg）；食用鮟鱇约 ¥50 / kg × 12 kg ≈ ¥600，深海怪鱼的稀见感再加价",
  大白鲨: "保护动物，没有商品市场；按玩家心中「最顶级的渔获」估，保持 ¥20,000",
};
const FISH_RMB_BY_RARITY = { N: 20, R: 30, SR: 100, SSR: 800 };



const FISH_REAL = {
  白条: 40, 河鲈: 20, 鳑鲏: 8, 草金鱼: 1,
  沙丁鱼: 30, 海鳗: 3, 鲣鱼: 1, 鲱鱼: 20, 比目鱼: 15, 小丑鱼: 0.1, 带鱼: 0.01,
};
const FISH_REAL_BASIS = {
  白条: "国内野钓最常见的小杂鱼，成群抢食；按四成估",
  河鲈: "欧洲淡水最常钓到的鱼之一；芬兰 2024 年休闲钓带走的渔获按重量约三成是河鲈，国内只有新疆等地有，折中按两成",
  鳑鲏: "池塘溪流里很常见；但只有几厘米、嘴小，普通钩难钓住，按兼获估",
  草金鱼: "人工养的观赏鱼；野外只有放生的，偶尔才钓到一条",
  沙丁鱼: "港口串钩的头号目标鱼；成群靠岸，一竿能上好几条",
  海鳗: "底栖夜行，夜钓才常见；英国岸钓访谈里康吉鳗占 0.6%，亚洲港口多一些，取 3",
  鲣鱼: "外洋洄游鱼，主要靠船钓；岸边只有黑潮沿岸偶尔钓到",
  鲱鱼: "北方港口的汛期鱼；来群时码头上成桶地钓，按季节折算两成",
  比目鱼: "港口沉底钓的常客；英国岸钓访谈里鲽类占 17%",
  小丑鱼: "热带珊瑚礁观赏鱼，住在海葵里不出来；几乎不咬钩",
  带鱼: "图标是皇带鱼，深海鱼；用鱼竿钓到的记录全世界屈指可数",
};
const FISH_REAL_OTHER = 10; // 没列到的新鱼
const fishRealDefault = (f) => FISH_REAL[f.name] ?? FISH_REAL_OTHER;
const fishRealCell = (id) => `fish-real-${id}`; // N、R 鱼的现实钓获率（%）
const isFishRealTier = (f) => !f.junk && (f.rarity === "N" || f.rarity === "R");
const fishRmbDefault = (f) => FISH_RMB[f.name] ?? FISH_RMB_BY_RARITY[f.rarity] ?? 20;

const fishParamCell = (k) => `fish-${k}`;
const fishPriceCell = (id) => `fish-price-${id}`;
const fishWeightCell = (id) => `fish-weight-${id}`; // 旧参数：权重已改为自动计算，不再读取
const fishProbCell = (id) => `fish-prob-${id}`; // 单条 SR、SSR 鱼的概率（%）
const fishRmbCell = (id) => `fish-rmb-${id}`;
const fishBaitPriceCell = (id) => `fish-baitPrice-${id}`;
const fishBaitRateCell = (id) => `fish-baitRate-${id}`;
const FISH_ROD_ANCHOR_CELL = "fish-rodAnchor";
const FISH_ROD_SALT_ANCHOR_CELL = "fish-rodAnchorSalt";

const fishRodCurCell = (id) => `fish-rodCur-${id}`;
const fishRodAnchorCell = (id, salt) => `fish-rodAnchor${salt ? "Salt" : "Star"}-${id}`;
const fishRodPriceCell = (id, salt) => `fish-rodPrice${salt ? "Salt" : "Star"}-${id}`;

const FISH_ROD_STAR_IDS = [10030006];
const fishRodSaltDefault = (r, i) => (i > 0 && !FISH_ROD_STAR_IDS.includes(r.id) ? 1 : 0);
const FISH_CUR_OF = { Coin: "星钱", Diamond: "盐晶石", CityCoin: "城市币" };
const FISH_CAT_RATE_CELL = "fish-catRate";
const FISH_CAT_FISH_CELL = "fish-catFish";


const FISH_CAT_RATE_PLAN = 15;
const isFishingCell = (key) => /^fish-/.test(String(key));
const isBaitTarget = (f) => !f.junk && (f.rarity === "SR" || f.rarity === "SSR");


function fishProbFactors(xs, rmbOf, spread) {
  const out = {}, n = xs.length;
  if (n < 2 || !(spread > 0)) { for (const f of xs) out[f.id] = 1; return out; }
  const sorted = [...xs].sort((a, b) => rmbOf(a) - rmbOf(b)), rank = {};
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && rmbOf(sorted[j + 1]) === rmbOf(sorted[i])) j++;
    for (let k = i; k <= j; k++) rank[sorted[k].id] = (i + j) / 2;
    i = j + 1;
  }
  for (const f of xs) out[f.id] = 1 + spread * (1 - 2 * rank[f.id] / (n - 1));
  return out;
}


function fishRealFactors(xs, realOf, spread) {
  const out = {}, n = xs.length, mean = xs.reduce((a, f) => a + realOf(f), 0) / n;
  if (n < 2 || !(spread > 0) || !(mean > 0)) { for (const f of xs) out[f.id] = 1; return out; }
  const far = Math.max(...xs.map((f) => Math.abs(realOf(f) / mean - 1)));
  for (const f of xs) out[f.id] = 1 + (realOf(f) / mean - 1) * (far > spread ? spread / far : 1);
  return out;
}



function fishProbPlan(F, P = FISH_DEFAULTS, probOf = () => null, rmbOf = fishRmbDefault, realOf = fishRealDefault) {
  const weights = {}, info = {}, T = P.weightTotal;
  for (const s of Object.keys(FISH_SCENES)) {
    const fs = F.fish.filter((f) => f.scenes.includes(s)), by = { N: [], R: [], SR: [], SSR: [], junk: [] };
    for (const f of fs) (f.junk ? by.junk : by[f.rarity] || by.N).push(f);
    const fac = {};
    for (const k of ["SR", "SSR"]) Object.assign(fac, fishProbFactors(by[k], rmbOf, (P.probSpread ?? 0) / 100));
    for (const k of ["N", "R"]) Object.assign(fac, fishRealFactors(by[k], realOf, (P.probSpreadNR ?? 0) / 100));
    const pJ = P.junkShare / 100;
    const rareP0 = (f) => P[fishSceneKey(f.rarity === "SSR" ? "probSSR" : "probSR", s)] / 100;
    const own = (f) => { const m = probOf(f); return m != null ? m / 100 : rareP0(f) * fac[f.id]; };
    const rare = [...by.SR, ...by.SSR].reduce((a, f) => a + own(f), 0);
    const rest = Math.max(0, 1 - pJ - rare);
    const nS = P[fishSceneKey("nShare", s)] / 100;
    const p0 = { N: by.N.length ? rest * nS / by.N.length : 0, R: by.R.length ? rest * (1 - nS) / by.R.length : 0, junk: by.junk.length ? pJ / by.junk.length : 0 };
    for (const [k, xs] of Object.entries(by)) for (const f of xs) {
      const isRare = k === "SR" || k === "SSR", base = isRare ? rareP0(f) : p0[k];
      const plan = isRare ? own(f) : k === "junk" ? base : base * fac[f.id];
      if (!(f.id in weights)) weights[f.id] = Math.max(1, Math.round(plan * T));
      if (k !== "junk") info[f.id] = { scene: s, tier: k, p0: base, factor: fac[f.id], plan, manual: isRare && probOf(f) != null };
    }

    const diff = T - fs.reduce((a, f) => a + weights[f.id], 0), ns = [...(by.N.length ? by.N : by.R)].sort((a, b) => fac[b.id] - fac[a.id]);
    for (let i = 0; i < Math.abs(diff) && ns.length; i++) weights[ns[i % ns.length].id] += Math.sign(diff);
  }
  return { weights, info };
}

const fishTierWeights = (F, P = FISH_DEFAULTS, probOf = () => null, rmbOf = fishRmbDefault, realOf = fishRealDefault) => fishProbPlan(F, P, probOf, rmbOf, realOf).weights;

function fishingParams(F) {
  const out = Object.entries(FISH_DEFAULTS).map(([k, v]) => [fishParamCell(k), { v, label: `钓鱼 · ${FISH_PARAM_LABELS[k]}` }]);
  out.push([FISH_ROD_ANCHOR_CELL, { v: "", label: "钓鱼 · 主题鱼竿对齐锚点（留空 = 精品·星钱低档配饰中位价）" }]);
  out.push([FISH_ROD_SALT_ANCHOR_CELL, { v: "", label: "钓鱼 · 主题鱼竿盐晶石方案对齐锚点（留空 = 精品·盐晶石档配饰中位价）" }]);
  (F.rods || []).forEach((r, i) => {
    out.push([fishRodCurCell(r.id), { v: fishRodSaltDefault(r, i), label: `钓鱼 · ${r.name} · 货币方案（1 = 盐晶石，0 = 星钱）` }]);
    for (const salt of [true, false]) {
      const cur = salt ? "盐晶石" : "星钱";
      if (salt || i > 0) out.push([fishRodAnchorCell(r.id, salt), { v: "", label: `钓鱼 · ${r.name} · ${cur}方案对齐锚点（留空 = 通用锚点）` }]);
      out.push([fishRodPriceCell(r.id, salt), { v: "", label: `钓鱼 · ${r.name} · ${cur}方案买价（留空 = 公式价）` }]);
    }
  });
  const boost = (F.boosts || [])[0];
  out.push([FISH_CAT_RATE_CELL, { v: boost ? FISH_CAT_RATE_PLAN : "", label: "钓鱼 · 变猫钓鱼 · 指定鱼概率 %（建议值；配置是 Buff.Effect 的 Rate）" }]);
  out.push([FISH_CAT_FISH_CELL, { v: boost ? boost.fish : "", label: "钓鱼 · 变猫钓鱼 · 指定鱼（Buff.Effect 的 Fish）" }]);
  for (const f of F.fish) {
    out.push([fishPriceCell(f.id), { v: "", label: `钓鱼 · ${f.name} · 回收价（留空 = 公式价）` }]);
    if (!f.junk && (f.rarity === "SR" || f.rarity === "SSR")) out.push([fishProbCell(f.id), { v: "", label: `钓鱼 · ${f.name} · 概率 %（留空 = ${f.rarity} 默认概率）` }]);
    if (!f.junk) out.push([fishRmbCell(f.id), { v: fishRmbDefault(f), label: `钓鱼 · ${f.name} · 现实物价参考（¥）` }]);
    if (isFishRealTier(f)) out.push([fishRealCell(f.id), { v: fishRealDefault(f), label: `钓鱼 · ${f.name} · 现实钓获率（%）` }]);
    if (isBaitTarget(f)) {
      out.push([fishBaitRateCell(f.id), { v: "", label: `钓鱼 · ${f.name}专精鱼饵 · 概率 %（留空 = 本身概率 × 倍率后取整）` }]);
      out.push([fishBaitPriceCell(f.id), { v: "", label: `钓鱼 · ${f.name}专精鱼饵 · 买价（留空 = 配平买价取整）` }]);
    } else if ((F.baits || []).some((b) => b.effect && !b.test && b.effect.fish === f.id)) {
      out.push([fishBaitRateCell(f.id), { v: "", label: `钓鱼 · ${f.name}专精鱼饵 · 概率 %（留空 = main 现配置）` }]);
      out.push([fishBaitPriceCell(f.id), { v: "", label: `钓鱼 · ${f.name}专精鱼饵 · 买价（留空 = main 现配置）` }]);
    }
  }
  return out;
}

function fishingValueValid(key, value) {
  if (!Number.isFinite(value)) return false;
  if (key.startsWith("fish-shopTank-")) return Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
  if (key === fishParamCell("grid") || key.startsWith("fish-weight-")) return Number.isSafeInteger(value) && value > 0;
  if (key.startsWith("fish-rodCur-")) return value === 0 || value === 1;
  if (key === FISH_CAT_FISH_CELL) return Number.isSafeInteger(value) && value > 0;
  if (key === FISH_CAT_RATE_CELL) return value >= 0 && value <= 100;
  if (key.startsWith("fish-baitRate-")) return value > 0 && value <= 100;
  if (key === fishParamCell("baitEff")) return value > 0 && value <= 200;
  if (isFishSceneProbCell(key) || key.startsWith("fish-prob-")) return value > 0 && value <= 20;
  if (key === fishParamCell("junkShare")) return value >= 0 && value <= 50;
  if (isFishSceneNShareCell(key)) return value > 0 && value < 100;
  if (key === fishParamCell("probSpread") || key === fishParamCell("probSpreadNR")) return value >= 0 && value <= 90;
  if (key.startsWith("fish-real-")) return value >= 0 && value <= 100;
  if (key === fishParamCell("weightTotal")) return Number.isSafeInteger(value) && value >= 100;
  if (["junk", "beta", "gamma", "giantPct"].some((k) => key === fishParamCell(k)) || key.startsWith("fish-price-")) return value >= 0;
  return value > 0;
}

function fishPrettyRound(x) {
  if (!Number.isFinite(x) || x <= 0) return null;
  const step = x < 1000 ? 50 : x < 5000 ? 100 : 500;
  return Math.max(step, Math.round(x / step) * step);
}

function fishSaltRound(x) {
  if (!Number.isFinite(x) || x <= 0) return null;
  const step = x < 100 ? 5 : x < 500 ? 10 : 50;
  return Math.max(step, Math.round(x / step + 1e-9) * step);
}

function fishPriceRound(x, grid = FISH_DEFAULTS.grid) {
  if (!Number.isFinite(x)) return null;
  const step = x < 100 ? grid : x < 500 ? grid * 2 : grid * 10;
  return Math.max(grid, Math.round(x / step + 1e-9) * step);
}

function fishCollectCasts(probs) {
  const ps = probs.filter((p) => p > 0), n = ps.length;
  if (!n || n > 16) return NaN;
  let e = 0;
  for (let m = 1; m < 1 << n; m++) {
    let s = 0, bits = 0;
    for (let i = 0; i < n; i++) if (m >> i & 1) { s += ps[i]; bits++; }
    e += (bits % 2 ? 1 : -1) / s;
  }
  return e;
}


function fishingCompute(F, get, ext = {}) {
  const P = {};
  for (const [k, d] of Object.entries(FISH_DEFAULTS)) {
    const key = fishParamCell(k), v = get(key);
    P[k] = v !== "" && v != null && fishingValueValid(key, Number(v)) ? Number(v) : d;
  }
  P.nShareByScene = Object.fromEntries(Object.keys(FISH_SCENES).map((s) => [s, P[fishSceneKey("nShare", s)]]));
  const over = (key) => { const v = get(key); return v !== "" && v != null && fishingValueValid(key, Number(v)) ? Number(v) : null; };

  const gx = Math.max(0, P.secGiant - P.sec);
  const tOf = (f) => (f.giant ? Math.max(P.sec, P.secGiant) : P.sec);
  const effOf = (price, f) => (price - P.bait) / (tOf(f) / 60);

  const probIn = (f) => (!f.junk && (f.rarity === "SR" || f.rarity === "SSR") ? over(fishProbCell(f.id)) : null);
  const rmbOf = (f) => (f.junk ? null : over(fishRmbCell(f.id)) ?? fishRmbDefault(f));
  const realOf = (f) => (isFishRealTier(f) ? over(fishRealCell(f.id)) ?? fishRealDefault(f) : null);
  const probPlan = fishProbPlan(F, P, probIn, rmbOf, realOf), tierW = probPlan.weights;
  const src = F.fish.map((f) => ({ ...f, cfgWeight: f.weight, weight: tierW[f.id], manualProb: probIn(f) != null, rmb: rmbOf(f), rmbBasis: f.junk ? "" : FISH_RMB_BASIS[f.name] || "", real: realOf(f), realBasis: isFishRealTier(f) ? FISH_REAL_BASIS[f.name] || "" : "", probPlan: probPlan.info[f.id] || null }));
  const tierOf = (f) => (f.junk ? "junk" : f.rarity);

  const scenes = {};
  for (const s of Object.keys(FISH_SCENES)) {
    const fs = src.filter((f) => f.scenes.includes(s));
    const tot = fs.reduce((a, f) => a + f.weight, 0);
    const prob = Object.fromEntries(fs.map((f) => [f.id, f.weight / tot]));
    const pGiant = fs.filter((f) => f.giant).reduce((a, f) => a + prob[f.id], 0);
    const tAvg = P.sec + gx * pGiant;
    scenes[s] = { key: s, name: FISH_SCENES[s], fs, tot, pGiant, tAvg, target: P.bait + P.base * tAvg / 60, prob, mins: Object.fromEntries(fs.map((f) => [f.id, tAvg / 60 / prob[f.id]])) };
  }

  const tiers = {};
  for (const S of Object.values(scenes)) for (const f of S.fs) if (!f.junk) (tiers[tierOf(f)] ||= { mins: [] }).mins.push(S.mins[f.id]);
  for (const g of Object.values(tiers)) g.m = g.mins.reduce((a, x) => a + x, 0) / g.mins.length;



  const giantOf = (f) => (f.giant ? 1 + P.giantPct / 100 : 1);
  const rAvg = {}, seenR = new Set();
  for (const S of Object.values(scenes)) for (const f of S.fs) if (!f.junk) { const key = tierOf(f); if (!seenR.has(f.id)) { seenR.add(f.id); (rAvg[key] ||= []).push(f.rmb ** P.gamma * giantOf(f)); } }
  for (const key of Object.keys(rAvg)) rAvg[key] = rAvg[key].reduce((a, x) => a + x, 0) / rAvg[key].length;

  const minsOf = (f) => (f.rarity === "SR" || f.rarity === "SSR" ? scenes[f.scenes[0]].mins[f.id] : tiers[tierOf(f)].m);


  const ORDER = ["N", "R", "SR", "SSR"].filter((x) => tiers[x]);


  const premOf = (x) => (x === "SR" ? P.premSR : x === "SSR" ? P.premSSR : 1);
  const centerOf = (k, x) => k * tiers[x].m ** P.beta * premOf(x);
  const bandOf = (k, x) => {
    const i = ORDER.indexOf(x), c = centerOf(k, x), ds = [];
    if (i > 0) { const a = centerOf(k, ORDER[i - 1]); ds.push((c - a) / (c + a)); }
    if (i < ORDER.length - 1) { const b = centerOf(k, ORDER[i + 1]); ds.push((b - c) / (b + c)); }
    return Math.max(0, (ds.length ? Math.min(...ds) : 1) - (k > 0 ? P.grid / c : 0));
  };
  const facRaw = Object.fromEntries(src.filter((f) => !f.junk).map((f) => [f.id, f.rmb ** P.gamma * giantOf(f) / rAvg[tierOf(f)]]));
  const spread = {};
  for (const f of src) if (!f.junk) { const key = tierOf(f); spread[key] = Math.max(spread[key] || 0, Math.abs(facRaw[f.id] - 1)); }
  const manual = Object.fromEntries(src.map((f) => [f.id, over(fishPriceCell(f.id))]));
  const build = (kGuess) => {
    const band = Object.fromEntries(ORDER.map((x) => [x, bandOf(kGuess, x)]));
    const val = Object.fromEntries(src.filter((f) => !f.junk).map((f) => {
      const key = tierOf(f), d = band[tierOf(f)], s = spread[key] > d ? d / spread[key] : 1;
      return [f.id, { v: minsOf(f) ** P.beta * (1 + (facRaw[f.id] - 1) * s), g: 0, squeeze: s, prem: premOf(key) }];
    }));

    let fixed = 0, vSum = 0, gSum = 0, nFree = 0;
    for (const S of Object.values(scenes)) {
      fixed -= S.target;
      for (const f of S.fs) {
        const pr = S.prob[f.id];
        if (f.junk) fixed += pr * (manual[f.id] ?? P.junk);
        else if (manual[f.id] != null) fixed += pr * manual[f.id];
        else { vSum += pr * val[f.id].v; gSum += pr * val[f.id].g; nFree++; }
      }
    }
    return { band, val, nFree, k0: vSum > 0 ? (-fixed - gSum) / vSum : NaN };
  };

  let B = build(0);
  B = build(B.k0 > 0 ? B.k0 : 0);
  const { val, nFree, k0, band } = B;
  const rounded = (k, f) => fishPriceRound(k * val[f.id].v * val[f.id].prem + val[f.id].g, P.grid);
  const roundedBase = (k, f) => fishPriceRound(k * val[f.id].v + val[f.id].g, P.grid);
  const devOf = (k) => Object.values(scenes).reduce((a, S) => a + (S.fs.reduce((e, f) => e + S.prob[f.id] * (f.junk ? manual[f.id] ?? P.junk : manual[f.id] ?? roundedBase(k, f)), 0) - S.target) ** 2, 0);

  let k = k0 > 0 ? k0 : 0, bestD = Infinity;
  if (k0 > 0) for (let i = 0; i <= 80; i++) for (const sign of i ? [-1, 1] : [1]) {
    const kc = k0 * (1 + sign * i / 1000), d = devOf(kc);
    if (d < bestD - 1e-9) { bestD = d; k = kc; }
  }
  const auto = Object.fromEntries(src.map((f) => [f.id, f.junk ? P.junk : k > 0 ? rounded(k, f) : P.grid]));
  for (const S of Object.values(scenes)) { S.k = k; S.k0 = k0; S.nFree = nFree; S.over = !(k0 > 0) && nFree > 0; }
  const tierInfo = Object.fromEntries(Object.entries(tiers).map(([t, g]) => [t, { mins: g.m, band: band[t], center: k > 0 ? centerOf(k, t) : NaN }]));

  const priceOf = {};
  const fish = src.map((f) => {
    const o = over(fishPriceCell(f.id));
    const price = o ?? auto[f.id];
    priceOf[f.id] = price;
    return { ...f, squeeze: val[f.id]?.squeeze ?? 1, auto: auto[f.id], price, manual: o != null, weightChanged: f.weight !== f.cfgWeight, t: tOf(f), eff: effOf(price, f), shelf: price * P.ratio };
  });
  for (const S of Object.values(scenes)) {
    let e = 0, inBand = 0, nW = 0, nSum = 0;
    for (const f of S.fs) {
      const p = S.prob[f.id], price = priceOf[f.id], eff = effOf(price, f);
      e += p * price;
      if (eff >= P.low && eff <= P.high) inBand += p;
      if (!f.junk && f.rarity === "N") { nW += f.weight; nSum += f.weight * price; }
    }
    S.e = e; S.inBand = inBand; S.nAvg = nW ? nSum / nW : NaN;
    S.eff = (e - P.bait) / (S.tAvg / 60);
    S.effSkilled = (e - P.bait) / ((P.secSkilled + gx * S.pGiant) / 60);
    S.dev = S.eff / P.base - 1;
    S.perHour = S.eff * 60;
    S.collectMin = fishCollectCasts(S.fs.filter((f) => !f.junk).map((f) => S.prob[f.id])) * S.tAvg / 60;
    S.collectCasts = S.collectMin * 60 / S.tAvg;

    const tierOfF = (f) => (f.junk ? "junk" : f.rarity);
    S.tiers = Object.fromEntries(["N", "R", "SR", "SSR", "junk"].map((t) => {
      const xs = S.fs.filter((f) => tierOfF(f) === t), p = xs.reduce((a, f) => a + S.prob[f.id], 0), ps = xs.map((f) => priceOf[f.id]);
      return [t, { n: xs.length, prob: p, anyMins: p > 0 ? S.tAvg / 60 / p : NaN, minPrice: ps.length ? Math.min(...ps) : NaN, maxPrice: ps.length ? Math.max(...ps) : NaN }];
    }));
  }



  const PROB_TIERS = ["N", "R", "SR", "SSR"];
  const probCheck = { spread: P.probSpread / 100, spreadNR: P.probSpreadNR / 100, range: [], invert: [], cross: [] };
  const extremes = (S, t) => {
    const xs = S.fs.filter((f) => !f.junk && f.rarity === t);
    if (!xs.length) return null;
    const lo = xs.reduce((a, f) => (S.prob[f.id] < S.prob[a.id] ? f : a)), hi = xs.reduce((a, f) => (S.prob[f.id] > S.prob[a.id] ? f : a));
    return { lo: { id: lo.id, name: lo.name, prob: S.prob[lo.id] }, hi: { id: hi.id, name: hi.name, prob: S.prob[hi.id] } };
  };
  for (const S of Object.values(scenes)) {
    for (const f of S.fs) {
      if (f.junk || !f.probPlan || !(f.probPlan.p0 > 0)) continue;
      const ratio = S.prob[f.id] / f.probPlan.p0, spread = isFishRealTier(f) ? probCheck.spreadNR : probCheck.spread;
      if (Math.abs(ratio - 1) > spread + 0.005) probCheck.range.push({ scene: S.key, id: f.id, name: f.name, tier: f.rarity, prob: S.prob[f.id], p0: f.probPlan.p0, ratio, spread, manual: f.probPlan.manual });
    }
    for (let i = 0; i + 1 < PROB_TIERS.length; i++) {
      const a = extremes(S, PROB_TIERS[i]), b = extremes(S, PROB_TIERS[i + 1]);
      if (a && b && a.lo.prob < b.hi.prob - 1e-12) probCheck.invert.push({ scene: S.key, lo: PROB_TIERS[i], hi: PROB_TIERS[i + 1], loFish: a.lo, hiFish: b.hi });
    }
  }
  for (const A of Object.values(scenes)) for (const B of Object.values(scenes)) {
    if (A === B) continue;
    for (let i = 0; i + 1 < PROB_TIERS.length; i++) {
      const a = extremes(A, PROB_TIERS[i]), b = extremes(B, PROB_TIERS[i + 1]);
      if (a && b && a.lo.prob < b.hi.prob - 1e-12) probCheck.cross.push({ loScene: A.key, hiScene: B.key, lo: PROB_TIERS[i], hi: PROB_TIERS[i + 1], loFish: a.lo, hiFish: b.hi });
    }
  }
  probCheck.ok = !probCheck.range.length && !probCheck.invert.length;
  for (const S of Object.values(scenes)) S.probOk = !probCheck.range.some((x) => x.scene === S.key) && !probCheck.invert.some((x) => x.scene === S.key);





  const payRate = Number(F.orderPayRate) || null, multOf = nbMultOf(get);
  const orderFish = fish.filter((f) => !f.junk).map((f) => {
    const fee = multOf.fee(f.id), plan = Math.max(P.grid, Math.round((f.price * multOf(f.id, P.orderMult) + fee) / P.grid) * P.grid);
    const cfg = f.orderCover !== "" && f.orderCover != null ? Number(f.orderCover) : f.recycle !== "" && payRate ? f.recycle * payRate : null;
    const perMin = (x) => (x - f.price) / (f.t / 60);
    return { id: f.id, name: f.name, rarity: f.rarity, scene: f.scenes[0], pool: !!f.orderPool, level: f.orderLevel ?? "", price: f.price, mult: multOf(f.id, P.orderMult), fee, plan, cfg,
      cfgFrom: f.orderCover !== "" && f.orderCover != null ? "覆盖价" : cfg != null ? `回收价 × ${payRate}` : "", effSell: f.eff, effOrder: effOf(plan, f),
      uplift: perMin(plan), upliftCfg: cfg != null ? perMin(cfg) : null };
  });
  const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : NaN);
  const orders = {
    payRate, fish: orderFish,
    tiers: ["N", "R", "SR", "SSR"].map((t) => { const g = orderFish.filter((o) => o.rarity === t), c = g.filter((o) => o.cfg != null);
      return { rarity: t, n: g.length, inPool: g.filter((o) => o.pool).length, price: mean(g.map((o) => o.price)), plan: mean(g.map((o) => o.plan)),
        extra: mean(g.map((o) => o.plan - o.price)), effSell: mean(g.map((o) => o.effSell)), effOrder: mean(g.map((o) => o.effOrder)), uplift: mean(g.map((o) => o.uplift)),
        cfg: c.length ? mean(c.map((o) => o.cfg)) : NaN, upliftCfg: c.length ? mean(c.map((o) => o.upliftCfg)) : NaN, cfgN: c.length }; }).filter((x) => x.n),

    scenes: Object.fromEntries(Object.values(scenes).map((S) => { const e = S.fs.reduce((a, f) => a + S.prob[f.id] * (f.junk ? priceOf[f.id] : orderFish.find((o) => o.id === f.id).plan), 0);
      return [S.key, { eff: (e - P.bait) / (S.tAvg / 60), gain: (e - S.e) / (S.tAvg / 60) }]; })),
  };



  const restOf = (S, targetId) => {
    const others = S.fs.filter((x) => x.id !== targetId), w = others.reduce((a, x) => a + S.prob[x.id], 0);
    if (!(w > 0)) return { e: 0, pGiant: 0 };
    return { e: others.reduce((a, x) => a + S.prob[x.id] * priceOf[x.id], 0) / w, pGiant: others.filter((x) => x.giant).reduce((a, x) => a + S.prob[x.id], 0) / w };
  };
  const baitUse = (f, rate, S) => { const r = restOf(S, f.id); const t = P.sec + gx * ((f.giant ? rate : 0) + (1 - rate) * r.pGiant); return { rest: r.e, t, e: rate * f.price + (1 - rate) * r.e }; };

  const cfgBait = new Map(F.baits.filter((b) => b.effect && !b.test).map((b) => [String(b.effect.fish), b]));

  const step = P.rateStep / 100, baitTarget = P.base * P.baitEff / 100;


  const restAll = (f, rate) => { const us = Object.values(scenes).map((S) => baitUse(f, rate, S)); return { e: us.reduce((a, u) => a + u.e, 0) / us.length, t: us.reduce((a, u) => a + u.t, 0) / us.length }; };
  const parityOf = (f) => {
    const S = scenes[f.scenes[0]];
    const baseProb = S.prob[f.id], mult = f.rarity === "SSR" ? P.multSSR : P.multSR;
    const rateRaw = baseProb * mult;
    const autoRate = Math.min(0.95, Math.max(step, Math.round(rateRaw / step + 1e-9) * step));
    const rateIn = over(fishBaitRateCell(f.id));
    const rate = rateIn != null ? rateIn / 100 : Math.round(autoRate * 1e6) / 1e6;
    const avg = restAll(f, rate);
    const parityPrice = avg.e - baitTarget * avg.t / 60;
    return { S, baseProb, mult, rateRaw, autoRate, rateIn, rate, parityPrice, eParity: avg.e, tParity: avg.t, autoPrice: Math.max(P.grid, Math.round(parityPrice / P.grid + 1e-9) * P.grid) };
  };

  const srTop = Math.max(0, ...fish.filter((f) => isBaitTarget(f) && f.rarity === "SR").map((f) => parityOf(f).autoPrice));
  const baits = fish.filter(isBaitTarget).map((f) => {
    const cfg = cfgBait.get(String(f.id)) || null;
    const { S, baseProb, mult, rateRaw, autoRate, rateIn, rate, parityPrice, eParity, tParity, autoPrice: raw } = parityOf(f);
    const floored = f.rarity === "SSR" && raw < srTop;
    const autoPrice = floored ? srTop : raw;
    const priceIn = over(fishBaitPriceCell(f.id));
    const price = priceIn ?? autoPrice;
    const use = (scene) => {
      const hit = f.scenes.includes(scene.key), u = baitUse(f, rate, scene);
      return { hit, e: u.e, t: u.t, rest: u.rest, eff: (u.e - price) / (u.t / 60) };
    };
    const own = use(S);
    return {
      fish: f, scene: S.key, cfg, baseProb, mult, rateRaw, autoRate, rate, manualRate: rateIn != null, boostX: rate / baseProb,
      parityPrice, eParity, tParity, autoPrice, floored, price, manualPrice: priceIn != null, eff: own.eff, target: baitTarget, dev: own.eff / baitTarget - 1, devBase: own.eff / P.base - 1,

      lossPerCast: (S.eff - own.eff) * own.t / 60, lossPerFish: rate > 0 ? (S.eff - own.eff) * own.t / 60 / rate : NaN,
      mins: rate > 0 ? own.t / 60 / rate : NaN, minsNormal: S.mins[f.id],
      recycle: null, byScene: Object.fromEntries(Object.values(scenes).map((sc) => [sc.key, use(sc)])),
    };
  });

  const lowBaits = fish.filter((f) => !f.junk && !isBaitTarget(f) && cfgBait.has(String(f.id))).map((f) => {
    const cfg = cfgBait.get(String(f.id)), S = scenes[f.scenes[0]], baseProb = S.prob[f.id];
    const rateIn = over(fishBaitRateCell(f.id)), priceIn = over(fishBaitPriceCell(f.id));
    const cfgRate = typeof pcBaitInput==='function'?pcBaitInput(fishBaitRateCell(f.id),Number(cfg.effect.rate),100):Number(cfg.effect.rate), rate = rateIn != null ? rateIn / 100 : cfgRate, cfgPrice = Number(cfg.price) > 0 ? Number(cfg.price) : null, price = priceIn ?? (typeof pcBaitInput==='function'?pcBaitInput(fishBaitPriceCell(f.id),cfgPrice,1):cfgPrice);
    const u = baitUse(f, rate, S), effOf = (x) => (price == null ? NaN : (x.e - price) / (x.t / 60)), eff = effOf(u), lossPerCast = (S.eff - eff) * u.t / 60;
    return { fish: f, scene: S.key, cfg, baseProb, cfgRate, rate, cfgPrice, price, manualRate: rateIn != null, manualPrice: priceIn != null, boostX: rate / baseProb, worse: rate <= baseProb,
      eff, lossPerCast, lossPerFish: rate > 0 ? lossPerCast / rate : NaN, mins: rate > 0 ? u.t / 60 / rate : NaN, minsNormal: S.mins[f.id],
      byScene: Object.fromEntries(Object.values(scenes).map((sc) => { const x = baitUse(f, rate, sc); return [sc.key, { hit: f.scenes.includes(sc.key), ...x, eff: effOf(x) }]; })) };
  });
  const lowBaitOf = Object.fromEntries(lowBaits.map((b) => [b.fish.id, b]));


  const baitOrderOf = (b, orderPrice) => {
    const u = baitUse(b.fish, b.rate, scenes[b.scene]);
    return ((b.rate * orderPrice + (1 - b.rate) * u.rest) - b.price) / (u.t / 60);
  };
  orders.bait = baits.map((b) => {
    const o = orderFish.find((x) => x.id === b.fish.id), S = scenes[b.scene];
    const eff = baitOrderOf(b, o.plan), effCfg = o.cfg != null ? baitOrderOf(b, o.cfg) : null;
    return { id: b.fish.id, name: b.fish.name, rarity: b.fish.rarity, rate: b.rate, baitPrice: b.price, mins: b.mins, effSell: b.eff, eff, effCfg,
      vsSell: eff - b.eff, vsNormal: eff - S.eff, vsNormalCfg: effCfg != null ? effCfg - S.eff : null, normal: S.eff };
  });



  const chaseOf = (f, S, orderPrice) => {
    const p = S.prob[f.id];
    const opts = [{ how: "普通鱼饵", eff: S.eff + p * (orderPrice - f.price) / (S.tAvg / 60), mins: S.mins[f.id], baitPrice: P.bait, rate: p }];
    const b = baitOf_(f.id), c = lowBaitOf[f.id];
    const sp = b ? { rate: b.rate, price: b.price, from: "本页" } : c && c.price > 0 ? { rate: c.rate, price: c.price, from: c.manualRate || c.manualPrice ? "本页" : "main 现配置" } : null;
    if (sp && sp.rate > 0) {
      const u = baitUse(f, sp.rate, S), t = u.t;
      opts.push({ how: "专精鱼饵", eff: (sp.rate * orderPrice + (1 - sp.rate) * u.rest - sp.price) / (t / 60), mins: t / 60 / sp.rate, baitPrice: sp.price, rate: sp.rate, from: sp.from });
    }
    const best = opts.reduce((a, o) => (o.eff > a.eff ? o : a));
    return { ...best, opts, selfPlay: S.eff, premium: best.eff - S.eff };
  };
  const baitById = new Map(baits.map((b) => [b.fish.id, b]));
  const baitOf_ = (id) => baitById.get(id) || null;
  for (const o of orders.fish) {
    const f = fish.find((x) => x.id === o.id), S = scenes[o.scene];
    o.chase = chaseOf(f, S, o.plan);
    o.chaseCfg = o.cfg != null ? chaseOf(f, S, o.cfg) : null;
    o.keep = o.plan - o.price; // 背包里已有这条鱼时，交单比卖小贩蛙多得
  }
  for (const t of orders.tiers) {
    const g = orders.fish.filter((o) => o.rarity === t.rarity), e = g.map((o) => o.chase.eff), c = g.filter((o) => o.chaseCfg);
    t.chase = { eff: mean(e), min: Math.min(...e), max: Math.max(...e), mins: mean(g.map((o) => o.chase.mins)), premium: mean(g.map((o) => o.chase.premium)),
      keep: mean(g.map((o) => o.keep)), effCfg: c.length ? mean(c.map((o) => o.chaseCfg.eff)) : NaN };
  }

  orders.gaps = orders.tiers.slice(1).map((t, i) => { const lo = orders.tiers[i];
    return { from: lo.rarity, to: t.rarity, meanGap: t.chase.eff - lo.chase.eff, edgeGap: t.chase.min - lo.chase.max }; });
  for (const t of orders.tiers) {
    const g = orders.bait.filter((x) => x.rarity === t.rarity), c = g.filter((x) => x.effCfg != null);
    t.bait = g.length ? { n: g.length, rate: mean(g.map((x) => x.rate)), mins: mean(g.map((x) => x.mins)), effSell: mean(g.map((x) => x.effSell)), eff: mean(g.map((x) => x.eff)),
      vsSell: mean(g.map((x) => x.vsSell)), vsNormal: mean(g.map((x) => x.vsNormal)), normal: mean(g.map((x) => x.normal)),
      effCfg: c.length ? mean(c.map((x) => x.effCfg)) : NaN, vsNormalCfg: c.length ? mean(c.map((x) => x.vsNormalCfg)) : NaN } : null;
  }
  const baitOf = Object.fromEntries(baits.map((b) => [b.fish.id, b]));

  const boostCfg = (F.boosts || [])[0] || null;
  const catFishIn = over(FISH_CAT_FISH_CELL), catRateIn = over(FISH_CAT_RATE_CELL);
  const catTarget = fish.find((f) => !f.junk && f.id === (catFishIn ?? boostCfg?.fish)) || fish.find((f) => !f.junk && f.id === boostCfg?.fish) || null;
  const catRate = (catRateIn ?? (boostCfg ? FISH_CAT_RATE_PLAN : 0)) / 100;
  let cat = null;
  if (catTarget && catRate > 0 && catRate < 1) {
    const S = scenes[catTarget.scenes[0]], p0 = S.prob[catTarget.id];
    const prob = Object.fromEntries(S.fs.map((f) => [f.id, f.id === catTarget.id ? catRate : S.prob[f.id] * (1 - catRate) / (1 - p0)]));
    const pGiant = S.fs.filter((f) => f.giant).reduce((a, f) => a + prob[f.id], 0);
    const tAvg = P.sec + gx * pGiant;
    const e = S.fs.reduce((a, f) => a + prob[f.id] * priceOf[f.id], 0);
    const eff = (e - P.bait) / (tAvg / 60);
    cat = {
      fish: catTarget, scene: S.key, rate: catRate, cfg: boostCfg, manualRate: Math.abs(catRate * 100 - FISH_CAT_RATE_PLAN) > 1e-9, cfgRate: boostCfg ? boostCfg.rate : null, manualFish: boostCfg ? catTarget.id !== boostCfg.fish : true,
      prob, mins: Object.fromEntries(S.fs.map((f) => [f.id, tAvg / 60 / prob[f.id]])), e, tAvg, eff, dev: eff / P.base - 1, extra: eff - S.eff,
      effSkilled: (e - P.bait) / ((P.secSkilled + gx * pGiant) / 60),

      potions: (boostCfg?.potions || []).map((x) => {
        const value = (eff - S.eff) * x.duration / 60, price = Number.isFinite(Number(x.price)) && x.price !== "" && x.price != null ? Number(x.price) : null;
        return { ...x, value, price, net: price == null ? null : value - price, effNet: price == null || !x.duration ? null : eff - price / (x.duration / 60) };
      }),
    };
  }

  const normalCfg = F.baits.find((b) => !b.effect) || null;
  const normal = { cfg: normalCfg, price: P.bait, recycle: null };

  const anchorIn = over(FISH_ROD_ANCHOR_CELL);
  const rodAnchor = anchorIn ?? (Number.isFinite(ext.rodAnchor) ? ext.rodAnchor : NaN);
  const saltIn = over(FISH_ROD_SALT_ANCHOR_CELL);
  const rodAnchorSalt = saltIn ?? (Number.isFinite(ext.rodAnchorSalt) ? ext.rodAnchorSalt : NaN);
  const rods = F.rods.map((r, i) => {
    const curCurrency = FISH_CUR_OF[r.priceId] || r.priceId || "星钱", base = i === 0;

    const plan = (isSalt) => {
      const own = base && !isSalt ? null : over(fishRodAnchorCell(r.id, isSalt));
      const fixed = base && !isSalt;
      const anchor = fixed ? NaN : own ?? (isSalt ? rodAnchorSalt : rodAnchor);
      const raw = fixed ? NaN : anchor * P.func;
      let auto = fixed ? P.rod : isSalt ? fishSaltRound(raw) : fishPrettyRound(raw);
      if(!fixed&&typeof pcTune==='function')auto=pcTune('fish','鱼竿',isSalt?'盐晶石':'星钱',r.id,anchor,auto,null,v=>isSalt?fishSaltRound(v*P.func):fishPrettyRound(v*P.func));
      const priceIn = over(fishRodPriceCell(r.id, isSalt));
      return { isSalt, currency: isSalt ? "盐晶石" : "星钱", fixed, anchor, raw, auto, price: priceIn ?? auto, manualAnchor: own != null, manualPrice: priceIn != null };
    };
    const isSalt = (over(fishRodCurCell(r.id)) ?? fishRodSaltDefault(r, i)) === 1;
    const star = plan(false), salt = plan(true), use = isSalt ? salt : star;
    return { ...r, base, curCurrency, ...use, star, salt, alt: isSalt ? star : salt };
  });

  const furn = ext.furn || {};
  const curve = (rmb) => furn.G * furn.K * furn.pref * (rmb / furn.pref) ** furn.alpha;
  const sizeKey = { 小型: "tankS", 中型: "tankM", 大型: "tankL" };
  const tanks = F.tanks.map((t) => {
    const k = sizeKey[t.size];
    const rmb = k ? P[k] : NaN, c = curve(rmb);
    const priceKey = k ? "fish-shopTank-" + k.slice(-1) : "";
    const auto = fishPrettyRound(c * P.func), override = priceKey ? over(priceKey) : null;
    return { ...t, rmb, curve: c, raw: c * P.func, priceKey, auto, manual: override!=null,
      price: override ?? auto, rmbCell: k ? fishParamCell(k) : "" };
  });

  const TIER_SEQ = ["N", "R", "SR", "SSR"], tierOverlap = [];
  for (let i = 0; i + 1 < TIER_SEQ.length; i++) {
    const lo = fish.filter((f) => !f.junk && f.rarity === TIER_SEQ[i]), hi = fish.filter((f) => !f.junk && f.rarity === TIER_SEQ[i + 1]);
    if (!lo.length || !hi.length) continue;
    const a = lo.reduce((m, f) => (f.price > m.price ? f : m)), b = hi.reduce((m, f) => (f.price < m.price ? f : m));
    if (a.price >= b.price) tierOverlap.push({ lo: TIER_SEQ[i], hi: TIER_SEQ[i + 1], loFish: a.name, loPrice: a.price, hiFish: b.name, hiPrice: b.price });
  }

  const [sLo, sHi] = Object.values(scenes);
  const sceneGap = sLo && sHi ? { from: sLo.key, to: sHi.key, diff: sHi.eff - sLo.eff, pct: sHi.eff / sLo.eff - 1 } : null;

  return { P, k, k0, nShareByScene: P.nShareByScene, sceneGap, tierOverlap, probCheck, tiers: tierInfo, tierWeights: tierW, scenes, fish, orders, baits, baitOf, lowBaits, lowBaitOf, cat, boostCfg, normal, rods, tanks, rodAnchor, rodAnchorManual: anchorIn != null, rodAnchorSalt, rodAnchorSaltManual: saltIn != null };
}

function fishingChanges(R) {
  const out = [];
  const add = (kind, id, name, field, old, val) => { if (val != null && Number.isFinite(val) && String(old ?? "") !== String(val)) out.push({ kind, id, name, field, old: old ?? "", new: val }); };

  const clearRecycle = (id, name, old) => { if (old != null && old !== "") out.push({ kind: "鱼饵", id, name, field: "回收价（鱼饵不可回收，清空）", old, new: "" }); };
  for (const f of R.fish) {
    add(f.junk ? "垃圾" : "鱼", f.id, f.name, "回收价", f.recycle, f.price);
    add(f.junk ? "垃圾" : "鱼", f.id, f.name, "权重", f.cfgWeight, f.weight);
  }
  if (R.normal.cfg) {
    add("鱼饵", R.normal.cfg.id, R.normal.cfg.name, "买价", R.normal.cfg.price, R.normal.price);
    clearRecycle(R.normal.cfg.id, R.normal.cfg.name, R.normal.cfg.recycle);
  }
  for (const b of R.baits) {
    const id = b.cfg?.id ?? `新增·${b.fish.id}`, name = b.cfg?.name ?? `${b.fish.name}专精鱼饵（未配置）`;
    add("鱼饵", id, name, "买价", b.cfg?.price, b.price);
    if (b.cfg) clearRecycle(id, name, b.cfg.recycle);
    add("鱼饵", id, name, "目标鱼概率 %", b.cfg ? Math.round(b.cfg.effect.rate * 1000) / 10 : "", Math.round(b.rate * 1000) / 10);
  }
  for (const b of R.lowBaits) {
    add("鱼饵", b.cfg.id, b.cfg.name, "买价", b.cfg.price, b.price);
    clearRecycle(b.cfg.id, b.cfg.name, b.cfg.recycle);
    add("鱼饵", b.cfg.id, b.cfg.name, "目标鱼概率 %", Math.round(b.cfgRate * 1000) / 10, Math.round(b.rate * 1000) / 10);
  }
  if (R.boostCfg && R.cat) {
    add("变猫加成", R.boostCfg.buff, R.boostCfg.name, "指定鱼概率 %", Math.round(R.boostCfg.rate * 1000) / 10, Math.round(R.cat.rate * 1000) / 10);
    add("变猫加成", R.boostCfg.buff, R.boostCfg.name, "指定鱼 ID", R.boostCfg.fish, R.cat.fish.id);
  }

  for (const r of R.rods) {
    const swap = r.currency !== r.curCurrency;
    if (swap) {
      out.push({ kind: "鱼竿", id: r.id, name: r.name, field: "货币", old: r.curCurrency, new: r.currency });
      if (Number.isFinite(r.price)) out.push({ kind: "鱼竿", id: r.id, name: r.name, field: `买价（${r.currency}）`, old: r.cur ?? "", new: r.price });
    } else add("鱼竿", r.id, r.name, "买价", r.cur, r.price);
  }
  for (const t of R.tanks) add("水族箱", t.id, t.name, "买价", t.cur, t.price);
  return out;
}


const FISH_PICKS = [
  { key: "scene", name: "钓鱼点", opts: Object.entries(FISH_SCENES), of: (f) => f.scenes },
  { key: "rar", name: "稀有度", opts: [["N", "N"], ["R", "R"], ["SR", "SR"], ["SSR", "SSR"], ["junk", "垃圾"]], of: (f) => [f.junk ? "junk" : f.rarity] },
  { key: "eff", name: "单件收益", opts: [["low", "低于区间"], ["mid", "区间内"], ["high", "高于区间"]], of: (f, c) => [f.eff > c.P.high ? "high" : f.eff < c.P.low ? "low" : "mid"] },
  { key: "mark", name: "标记", opts: [["giant", "巨型"], ["edited", "改过"]], of: (f, c) => [...(f.giant ? ["giant"] : []), ...(c.edited?.(f) ? ["edited"] : [])] },
];

const FISH_RAR_SEQ = ["N", "R", "SR", "SSR"];
const fishGap = (f) => (Number(f.recycle) > 0 ? Math.abs(f.price / Number(f.recycle) - 1) : Infinity);
const FISH_SORTS = [
  ["rmbAsc", "现实物价 从低到高", (f) => f.rmb, 1], ["rmbDesc", "现实物价 从高到低", (f) => f.rmb, -1],
  ["priceDesc", "回收价 从高到低", (f) => f.price, -1], ["priceAsc", "回收价 从低到高", (f) => f.price, 1],
  ["probDesc", "概率 从高到低（好钓在前）", (f, c) => c.probOf(f), -1], ["probAsc", "概率 从低到高（难钓在前）", (f, c) => c.probOf(f), 1],
  ["rarDesc", "稀有度 从高到低", (f) => FISH_RAR_SEQ.indexOf(f.rarity), -1], ["rarAsc", "稀有度 从低到高", (f) => FISH_RAR_SEQ.indexOf(f.rarity), 1],
  ["gapDesc", "与现配置回收价差距 从大到小", fishGap, -1],
];

const fishPicksOf = (picks) => Object.fromEntries(FISH_PICKS.map((g) => [g.key, g.opts.map(([v]) => v).filter((v) => Array.isArray(picks?.[g.key]) && picks[g.key].includes(v))]));

function fishPlanRows(fish, picks, sort, ctx) {
  const on = fishPicksOf(picks), [key, , val, dir] = FISH_SORTS.find(([k]) => k === sort) || FISH_SORTS[0];
  const passes = (f, g) => !on[g.key].length || g.of(f, ctx).some((v) => on[g.key].includes(v));
  const counts = Object.fromEntries(FISH_PICKS.map((g) => {
    const rest = fish.filter((f) => FISH_PICKS.every((x) => x === g || passes(f, x)));
    return [g.key, Object.fromEntries(g.opts.map(([v]) => [v, rest.filter((f) => g.of(f, ctx).includes(v)).length]))];
  }));
  const num = (f) => { const v = val(f, ctx); return Number.isNaN(v) ? 0 : v; };
  const cmp = (a, b) => { const x = num(a), y = num(b); return x === y ? 0 : (x < y ? -1 : 1) * dir; };
  const rows = fish.filter((f) => FISH_PICKS.every((g) => passes(f, g))).sort((a, b) =>
    (a.junk ? 1 : 0) - (b.junk ? 1 : 0) || (a.junk ? 0 : cmp(a, b) || a.rmb - b.rmb || FISH_RAR_SEQ.indexOf(a.rarity) - FISH_RAR_SEQ.indexOf(b.rarity)) || a.id - b.id);
  return { rows, sort: key, picks: on, counts };
}






































const PLANT_DEFAULTS = {
  base: 133.33, low: 50, high: 200, sowSec: 5, harvestSec: 5, overheadSec: 2, pullSec: 25,
  spread: 1.75, profitGrid: 1, vegShare: 60, seedVeg: 10, seedFlower: 20, seedGrid: 1, grid: 5, ratio: 4, lock: 1,
  poolAlpha: 0.4, tierGap: 5, breedChance: 0.2, musicSessionSec: 5, musicPlays: 3, musicShare: 50, musicGrow: 0.15, musicMut: 0.03, mutCap: 0.08,
  chainPrem: 1.2, cookSec: 3, cookAdd: 5, chainCrops: 3,
  orderMult: 1.5, box: 1000, boxMax: 20, logins: 4,
};
const RAR_RANK = { N: -1, R: 0, SR: 1, SSR: 2 };
const PLANT_PARAM_LABELS = {
  base: "基准收益效率（星钱 / 操作分钟）", low: "期望区间下沿", high: "期望区间上沿",
  sowSec: "播种一格（秒）", harvestSec: "收获一株（秒）", overheadSec: "每株摊销：买种、装备、走动（秒）", pullSec: "合作拔巨型作物（秒）",
  spread: "等待溢价幅度（最长 ÷ 最短等待作物的每操作分钟；1 = 不分长短）", profitGrid: "每株净赚取整（1 = 不取整，让每种等待时长都不同）", vegShare: "预期产出结构里蔬菜的占比（%）",
  seedVeg: "作物种子买价（统一价）", seedFlower: "花种子买价（统一价）", seedGrid: "稀有种子等效价取整粒度", lock: "用 2026-12-08 定稿价（1 = 用，0 = 全部按公式）", grid: "取整粒度（订单覆盖价等）", ratio: "种子买卖价比（种子回收价 = 买价 ÷ 比值；产物上架买价 11-27 起跟烹饪页作物倍率）",
  poolAlpha: "概率产出指数 α（价格 ∝ N ^ α，N = 平均要做几次才得到；与钓鱼一致）", tierGap: "同系高一档最低价至少比低一档最高价高（星钱）",
  breedChance: "成熟花每天奏乐一次的育种概率（CL 260101 配 0.2，跨日清零）", musicSessionSec: "奏乐一次的操作（秒；范围 buff 覆盖所有植物，摊到每株 = ÷ 种植箱格数；AI 推算）",
  musicPlays: "充分演奏时每株生长期奏乐次数（每阶段最多 1 次，共 3 个阶段）", musicShare: "充分演奏的玩家占比（%；其余不演奏，期望净收益按此加权）", musicGrow: "每次奏乐缩短总生长时长（比例）",
  musicMut: "每次奏乐增加变异概率", mutCap: "变异概率上限（用户 11-23 定 8%）",
  chainPrem: "复杂度溢价（种植 + 烹饪整条链的每操作分钟 = 基准 × 此值）", cookSec: "做一份菜的操作（秒，满批摊到每份；引用烹饪草案）", cookAdd: "旧草案烹饪每份统一加价（看数用；菜价以烹饪页为准）", chainCrops: "一份菜用几株作物（看数用）",
  orderMult: "邻里帮订单倍率（只给没有定难度的物品；有难度的在邻里帮「难度与数量」改）", box: "种植箱买价（用户 11-23 定按零力配置 1,000）", boxMax: "种植箱最多可买（个）", logins: "每天上线收菜次数（看数用）",
};


const PLANT_FINAL = {
  price: {
    10030: 33, 10060: 26, 10070: 30, 10080: 29, 10100: 29, 10110: 26,                                              // 番茄、土豆、玉米、胡萝卜、奶油莴笋、麦草
    102200205: 52, 102200405: 52, 102201104: 56, 102201204: 56, 102201304: 56, 102202104: 54, 102202304: 54, 102202404: 54, // 雏菊、百合、玫瑰
    10010: 16, 10020: 22, 10040: 20, 10090: 26, 20010: 29,                                                          // 棉花、辣椒、亚麻（未开放）、南瓜、爆爆胡椒
    102200105: 118, 102200505: 118, 102201404: 153, 102201504: 153, 102202204: 161, 102202504: 161,                // 杂交花 SR
    102201704: 238, 102202604: 249, 102200305: 220, 102201604: 286, 102201804: 492,                                // 杂交花 SSR
    10011: 216, 10021: 276, 10031: 176, 10041: 256, 10061: 161, 10071: 168, 10081: 137, 10091: 134, 10101: 131, 10111: 166, 20011: 143, // 巨型作物
  },
  seed: { 10010: 7, 10020: 9, 10040: 7, 10090: 7, 20010: 15 },
};
const PLANT_KINDS = ["雏菊", "玫瑰", "百合"];
const plantKind = (c) => (c.type === "flower" ? PLANT_KINDS.find((k) => String(c.plantName).includes(k)) || "花" : String(c.plantName).replace(/^巨型/, ""));

const plantParamCell = (k) => `plant-${k}`;
const plantPriceCell = (pid) => `plant-price-${pid}`;
const plantSeedCell = (pid) => `plant-seed-${pid}`;
const isPlantingCell = (key) => /^plant-/.test(String(key));

const isOpen = (c) => c.seedLv !== 99;
const onSaleIn = (info, shops) => !!info && (info.sale || []).some((s) => shops.includes(s.shop));
const isBase = (c) => !c.giant && !c.breed;

function plantingParams(D) {
  const out = Object.entries(PLANT_DEFAULTS).map(([k, v]) => [plantParamCell(k), { v, label: `种植 · ${PLANT_PARAM_LABELS[k]}` }]);
  for (const c of D.crops) {
    const nm = c.product?.name || c.plantName;
    out.push([plantPriceCell(c.plant), { v: "", label: `种植 · ${nm} · 回收价（留空 = 定稿价或公式价）` }]);
    if (isBase(c) && c.seed) out.push([plantSeedCell(c.plant), { v: "", label: `种植 · ${c.seed.name} · 买价（留空 = 统一价）` }]);
  }
  return out;
}

function plantingValueValid(key, value) {
  if (!Number.isFinite(value)) return false;
  if ([plantParamCell("grid"), plantParamCell("boxMax"), plantParamCell("logins")].includes(key)) return Number.isSafeInteger(value) && value > 0;
  if (key === plantParamCell("lock")) return value === 0 || value === 1;
  if (key === plantParamCell("vegShare")) return value > 0 && value < 100;
  if (key === plantParamCell("spread")) return value >= 1 && value <= 10;
  if (key === plantParamCell("profitGrid")) return Number.isSafeInteger(value) && value > 0;
  if (key === plantParamCell("poolAlpha")) return value >= 0 && value <= 2;
  if (key === plantParamCell("musicPlays")) return Number.isSafeInteger(value) && value >= 0 && value <= 3;
  if (key === plantParamCell("musicShare")) return value >= 0 && value <= 100;
  if (key === plantParamCell("seedGrid")) return Number.isSafeInteger(value) && value > 0;
  if ([plantParamCell("breedChance"), plantParamCell("mutCap")].includes(key)) return value > 0 && value <= 1;
  if ([plantParamCell("musicGrow"), plantParamCell("musicMut")].includes(key)) return value >= 0 && value < 0.34;
  if (key === plantParamCell("chainCrops")) return Number.isSafeInteger(value) && value > 0;
  if (["overheadSec", "cookAdd", "tierGap", "musicSessionSec"].some((k) => key === plantParamCell(k)) || key.startsWith("plant-price-") || key.startsWith("plant-seed-")) return value >= 0;
  return value > 0;
}

const rnd = (x, step) => Math.max(step, Math.round(x / step + 1e-9) * step);

const plantPriceRound = (x, grid = PLANT_DEFAULTS.grid) => (!Number.isFinite(x) ? null : rnd(x, x < 100 ? grid : x < 500 ? grid * 2 : grid * 10));
const mean = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : NaN);





const FLOWER_SHOP = {
  limit: 5,
  kinds: [
    { name: "雏菊", price: 60, fixed: 102200205, pool: [102200405] },
    { name: "玫瑰", price: 65, fixed: 102202104, pool: [102202304, 102202404] },
    { name: "百合", price: 70, fixed: 102201204, pool: [102201104, 102201304] },
  ],
};
function flowerOffer(id) {
  const kind = FLOWER_SHOP.kinds.find((k) => k.fixed === id || k.pool.includes(id));
  if (!kind) return null;
  const fixed = kind.fixed === id;
  return { shop: 52, price: kind.price, priceId: "Coin", daily: true, limit: FLOWER_SHOP.limit,
    fixed, rotation: fixed ? "每日必出" : "每日五选一", planned: true };
}

const PLANT_SHELF_K = 1.15, PLANT_SHELF_GRID = 10;
function plantShelf(price, k = PLANT_SHELF_K, grid = PLANT_SHELF_GRID) {
  if (!Number.isFinite(price) || !(k > 0) || !(grid > 0)) return null;
  return Math.max(Math.ceil(price * k / grid - 1e-9), Math.floor(price / grid + 1e-9) + 1) * grid;
}

function plantingCompute(D, get, ext = {}) {
  const shelfK = ext.shelfK > 0 ? ext.shelfK : PLANT_SHELF_K, shelfGrid = ext.shelfGrid > 0 ? ext.shelfGrid : PLANT_SHELF_GRID;
  const P = {};
  for (const [k, d] of Object.entries(PLANT_DEFAULTS)) {
    const key = plantParamCell(k), v = get(key);
    P[k] = v !== "" && v != null && plantingValueValid(key, Number(v)) ? Number(v) : d;
  }
  const over = (key) => { const v = get(key); return v !== "" && v != null && plantingValueValid(key, Number(v)) ? Number(v) : null; };
  const final = (kind, pid) => (P.lock === 1 ? PLANT_FINAL[kind][pid] ?? null : null); // 定稿价；null = 没有定稿，用公式价
  const opSec = P.sowSec + P.harvestSec + P.overheadSec, opMin = opSec / 60;
  const seedStep = P.seedGrid; // 只用于杂交花、巨型作物的种子等效价；种子回收价 = 买价 ÷ 买卖价比后向下取整（见汇总段）
  const byPlant = new Map(D.crops.map((c) => [c.plant, c]));

  const bases = D.crops.filter(isBase).map((c) => {
    const growMin = Math.max(1, c.growSec / 60);
    const seedSold = c.type === "flower" ? onSaleIn(c.seed, [52]) : onSaleIn(c.seed, [51]);
    const group = !isOpen(c) ? "closed" : c.type === "flower" ? (seedSold ? "flower" : "other") : seedSold ? "veg" : "other";
    const rar = c.product?.rarity || "R";
    return { c, growMin, group, rar, seedSold };
  });

  const giantOf = new Map();
  for (const g of D.crops.filter((x) => x.giant)) if (g.basePlant != null) giantOf.set(g.basePlant, g);
  const pullVal = rnd(P.base * P.pullSec / 60, P.profitGrid);
  const giantPriceOf = (cropPrice, mut, g) => {
    const n = g?.convert?.n || 3, split = n * cropPrice;
    const ratio = mut > 0 && mut < 1 ? ((1 - mut) / mut) ** P.poolAlpha : 0; // N 巨型 ÷ N 作物 = (1 / p) ÷ (1 / (1 − p))
    const prob = cropPrice * ratio;
    return { n, split, prob, ratio, auto: rnd(Math.max(split, prob) + pullVal, P.profitGrid), byProb: prob > split };
  };
  const mutExtraMin = (P.pullSec - P.harvestSec) / 60; // 变异那株用合作拔代替收获
  const musicPer = P.musicSessionSec / Math.max(1, P.boxMax); // 一次奏乐覆盖所有植物，摊到每株的秒数
  P.musicSec = musicPer; // 派生值（不是网页参数）：每株每次奏乐摊到的秒数，生活汇总页（life-summary.mjs）读这个
  const veg = bases.filter((b) => b.group === "veg"), fl = bases.filter((b) => b.group === "flower"), calibSet = [...veg, ...fl];

  const tMin = Math.min(...calibSet.map((b) => b.growMin)), tMax = Math.max(...calibSet.map((b) => b.growMin));
  const beta = tMax > tMin ? Math.log(P.spread) / Math.log(tMax / tMin) : 0;
  for (const b of bases) b.wait = b.growMin ** beta;
  const w = veg.length && fl.length ? P.vegShare / 100 : veg.length ? 1 : 0;
  const M = w * mean(veg.map((b) => b.wait)) + (1 - w) * (fl.length ? mean(fl.map((b) => b.wait)) : 0);
  const sh = P.musicShare / 100; // 充分演奏的玩家占比（用户 2026-11-23 深夜：不演奏 : 充分演奏 = 5 : 5）
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  const priceBase = (b, scale) => {






    const g = giantOf.get(b.c.plant), plays = P.musicPlays, m0 = b.c.mutation || 0;
    const mutLo = g ? r6(Math.min(P.mutCap, m0)) : 0, mutHi = g ? r6(Math.min(P.mutCap, m0 + P.musicMut * plays)) : 0;
    const opLo = opMin + mutLo * mutExtraMin;
    const opPlant = opMin + plays * musicPer / 60, opHi = opPlant + mutHi * mutExtraMin;
    const mixMut = (1 - sh) * mutLo + sh * mutHi, mixOpMin = (1 - sh) * opLo + sh * opHi;
    const seedAuto = final("seed", b.c.plant) ?? (b.c.type === "flower" ? P.seedFlower : P.seedVeg); // 同类种子一个价（用户 2026-12-08）
    const seedIn = over(plantSeedCell(b.c.plant));
    const seed = seedIn ?? seedAuto;
    const giantIn = g ? over(plantPriceCell(g.plant)) ?? final("price", g.plant) : null;

    const gainOf = (price) => (g ? (giantIn ?? giantPriceOf(price, mutHi, g).auto) - price : 0);

    const tgtEff = scale * P.base * b.wait / M;
    let profitRaw = tgtEff * mixOpMin;
    for (let i = 0; i < 40 && g; i++) profitRaw = tgtEff * mixOpMin - mixMut * gainOf(seed + profitRaw);
    const profitAuto = rnd(profitRaw, P.profitGrid);
    const formulaPrice = seed + profitAuto; // SR、SSR 标签不加溢价（用户 2026-11-23：溢价只看概率）
    const fin = final("price", b.c.plant), auto = fin ?? formulaPrice;
    const priceIn = over(plantPriceCell(b.c.plant));
    const price = priceIn ?? auto;
    const profit = price - seed, gain = gainOf(price);
    const lo = { plays: 0, mut: mutLo, opMin: opLo, mutEV: mutLo * gain, growAct: b.growMin };
    const hi = { plays, mut: mutHi, opMin: opHi, mutEV: mutHi * gain, growAct: b.growMin * Math.max(0, 1 - P.musicGrow * plays) };
    for (const s of [lo, hi]) { s.net = profit + s.mutEV; s.eff = s.net / s.opMin; }
    const mixEV = mixMut * gain, mixProfit = profit + mixEV;
    return { profitRaw, profitAuto, profit, seedAuto, seed, seedManual: seedIn != null, auto, formulaPrice, final: fin != null, price, manual: priceIn != null,

      lo, hi, mixMut, mixEV, mixProfit, mixOpMin, tgtEff, opPlant,

      plays, mut: mutHi, mutEV: hi.mutEV, expOpMin: opHi, expProfit: hi.net, growAct: hi.growAct,
      effBase: profit / opMin, eff: mixProfit / mixOpMin, waitFactor: b.wait / M };
  };

  const effOfScale = (s) => w * mean(veg.map((b) => priceBase(b, s).eff)) + (1 - w) * (fl.length ? mean(fl.map((b) => priceBase(b, s).eff)) : 0);
  let scale = 1, bestD = Infinity;
  for (let i = 0; i <= 300; i++) for (const sign of i ? [-1, 1] : [1]) {
    const s = 1 + sign * i / 1000, d = Math.abs(effOfScale(s) - P.base);
    if (d < bestD - 1e-9) { bestD = d; scale = s; }
  }
  const items = new Map();
  for (const b of bases) items.set(b.c.plant, { ...b, ...priceBase(b, scale) });



  const qOf = (c) => P.breedChance * c.breed.rate;
  const nMemo = new Map();
  const nOf = (pid) => {
    if (nMemo.has(pid)) return nMemo.get(pid);
    const c = byPlant.get(pid);
    const v = c?.breed ? 1 / qOf(c) + (1 / c.breed.rate + 1) / 2 * c.breed.parents.reduce((a, x) => a + nOf(x), 0) : 0;
    nMemo.set(pid, v);
    return v;
  };
  const depthOf = (pid) => { const c = byPlant.get(pid); return c?.breed ? 1 + Math.max(...c.breed.parents.map(depthOf)) : 0; };
  const rOfKind = {};
  for (const it of items.values()) if (it.c.type === "flower" && it.rar === "R" && it.group === "flower") (rOfKind[plantKind(it.c)] ||= []).push(it);
  const rankOf = (r) => RAR_RANK[r] ?? 1;
  const hybrids = D.crops.filter((x) => !x.giant && x.breed).map((c) => ({ c, N: nOf(c.plant), depth: depthOf(c.plant), rar: c.product?.rarity || "SR", kind: plantKind(c) }))
    .sort((a, b) => rankOf(a.rar) - rankOf(b.rar) || a.N - b.N || a.c.plant - b.c.plant);
  for (const h of hybrids) {
    const { c, N, kind, rar } = h, rs = rOfKind[kind] || [];
    const rPrice = mean(rs.map((x) => x.price)), rProfit = mean(rs.map((x) => x.profit)), rSeed = mean(rs.map((x) => x.seed));
    const ratio = N > 0 ? N ** P.poolAlpha : 1, formula = rnd(rPrice * ratio, P.profitGrid);

    const lower = [...items.values()].filter((x) => x.c.type === "flower" && plantKind(x.c) === kind && rankOf(x.rar) < rankOf(rar) && x.group !== "closed").map((x) => x.price);
    const floor = lower.length ? Math.max(...lower) + P.tierGap : 0;
    const formulaPrice = Math.max(formula, floor), fin = final("price", c.plant), auto = fin ?? formulaPrice;
    const priceIn = over(plantPriceCell(c.plant)), price = priceIn ?? auto;
    const seedEq = Math.max(rnd(rSeed, seedStep), rnd(price - rProfit, seedStep));


    const [pa, pb] = c.breed.parents.map((x) => items.get(x));
    const Dd = 1 / qOf(c), K = 1 / c.breed.rate;
    const T = (Dd * 2 * musicPer + K * 2 * opSec + opSec) / 60;
    const side = pa && pb ? K * (pa.price + pb.price) - ((K - 1) * (pa.seed + pb.seed) / 2 + (pa.seed + pb.seed)) : 0;
    items.set(c.plant, { c, kind, rar, N, depth: h.depth, rPrice, ratio, formula, floor, floored: priceIn == null && fin == null && floor > formula, auto, formulaPrice, final: fin != null, price, manual: priceIn != null,
      seed: seedEq, seedEq: true, profit: price - seedEq, eff: (price - seedEq) / opMin, growMin: c.growSec / 60, group: "hybrid", T, side,
      chase: { eff: (price + side) / T, T, side, D: Dd, K, days: Math.max(h.depth, N / Math.max(1, Math.floor(P.boxMax / 2))) } });
  }

  for (const c of D.crops.filter((x) => x.giant)) {
    const b = items.get(c.basePlant);
    const mut = b?.mut || 0;
    const G = b ? giantPriceOf(b.price, mut, c) : null;
    const n = c.convert?.n || null, nUse = G?.n ?? (n || 3);
    const formulaPrice = G ? G.auto : null, fin = final("price", c.plant), auto = fin ?? formulaPrice;
    const priceIn = over(plantPriceCell(c.plant)), price = priceIn ?? auto;

    const seedEq = b ? Math.max(rnd(b.seed, seedStep), rnd(price - b.profit - pullVal, seedStep)) : null;
    const mutMin = (P.sowSec + P.overheadSec + P.pullSec + (b?.plays || 0) * musicPer) / 60; // 变异那株：播种 + 奏乐 + 合作拔
    items.set(c.plant, { c, base: b, n, nUse, G, mut, mutLo: b?.lo?.mut ?? 0, mixMut: b?.mixMut ?? mut, noSource: !(mut > 0), auto, formulaPrice, final: fin != null, price, manual: priceIn != null, seed: seedEq, seedEq: true, group: "giant", pullVal,
      mutEff: b && price ? (price - b.seed) / mutMin : NaN,
      mutGain: b && price ? mut * (price - b.price) : NaN, // 充分演奏；不演奏 = mutLo × 同一差价
      mutGainMix: b && price ? (b.mixMut ?? mut) * (price - b.price) : NaN,

      chase: b && mut > 0 && price ? (() => { const T = (1 / mut) * b.opPlant + mutExtraMin, side = (1 / mut - 1) * b.profit; return { plants: 1 / mut, T, side, eff: (price - b.seed + side) / T }; })() : null });
  }

  const rows = [...items.values()], multOf = nbMultOf(get);
  for (const it of rows) {
    const p = it.c.product;
    it.flowerOffer = flowerOffer(p.id);
    it.shelf = it.flowerOffer?.price ?? (it.price != null ? plantShelf(it.price, shelfK, shelfGrid) : null);

    it.seedRecycle = it.seed != null ? Math.max(1, Math.floor(it.seed / P.ratio + 1e-9)) : null;

    it.order = p?.orderPool ? { level: p.orderLevel, on: p.orderOn, cover: p.orderCover, plan: multOf.pay(p.id) ?? (it.price != null ? rnd(it.price * multOf(p.id, P.orderMult), P.grid) : null) } : null;

    if (it.order) it.order.chaseEff = it.group === "hybrid" ? (it.order.plan + it.side) / it.T
      : it.group === "giant" ? (it.chase ? (it.order.plan - it.base.seed + it.chase.side) / it.chase.T : NaN)
      : (it.order.plan - it.seed) / opMin;
    if (it.group !== "giant" && it.group !== "hybrid") {
      const gm = it.growAct ?? it.growMin, perHour = 60 / Math.max(1, gm); // 奏乐后的实际生长时长
      const ep = it.expProfit ?? it.profit; // 含变异期望
      it.cont = { perHour, earnHour: P.boxMax * perHour * ep, opMinHour: P.boxMax * perHour * (it.expOpMin ?? opMin) };
      it.harvestsPerDay = Math.min(1440 / Math.max(1, gm), P.logins);
      it.perBoxDay = it.harvestsPerDay * ep;
    }
    it.band = it.eff > P.high ? "高于区间" : it.eff < P.low ? "低于区间" : "区间内";
  }
  const calib = { veg: mean(veg.map((b) => items.get(b.c.plant).eff)), flower: mean(fl.map((b) => items.get(b.c.plant).eff)) };
  calib.mixed = w * calib.veg + (1 - w) * (fl.length ? calib.flower : 0);
  calib.dev = calib.mixed / P.base - 1;
  const inBandOf = (xs) => (xs.length ? xs.filter((b) => { const e = items.get(b.c.plant).eff; return e >= P.low && e <= P.high; }).length / xs.length : NaN);
  calib.inBand = w * inBandOf(veg) + (1 - w) * (fl.length ? inBandOf(fl) : 0);
  const effs = calibSet.map((b) => items.get(b.c.plant).eff);
  calib.spreadReal = Math.max(...effs) / Math.min(...effs);

  const boxes = (D.boxes || []).map((b) => {
    const slots = (b.sale || []).filter((s) => s.shop === 54);
    const onSale = slots.length > 0;
    return { ...b, onSale, slotsSale: slots, total: slots.reduce((a, s) => a + (Number(s.limit) || 0), 0), price: onSale || b.layoutReference ? P.box : null, cur: onSale ? slots[0].price : "" };
  });
  const profits = veg.map((b) => items.get(b.c.plant).mixProfit); // 期望净收益（不演奏 : 充分演奏 = 5 : 5，含变异）
  const boxPayback = profits.length ? P.box / mean(profits) : NaN;

  const wheatGiant = rows.find((it) => it.group === "giant" && it.c.convert && it.base && it.c.convert.item !== it.base.c.product.id);
  const extra = wheatGiant ? [{ id: wheatGiant.c.convert.item, name: wheatGiant.c.convert.name, recycle: wheatGiant.c.convert.recycle, price: wheatGiant.base.price, from: wheatGiant.base.c.product.name }] : [];

  const plantable = calibSet.map((b) => items.get(b.c.plant));
  const dayOf = (it, n) => { const h = Math.min(1440 / Math.max(1, it.growAct ?? it.growMin), n); return { it, daily: P.boxMax * h * (it.expProfit ?? it.profit), opMin: P.boxMax * h * (it.expOpMin ?? opMin), harvests: h }; };
  const fullBox = {
    days: [1, 2, 3, 4, 6, 8].map((n) => { const xs = plantable.map((it) => dayOf(it, n)).sort((a, b) => b.daily - a.daily); return { n, best: xs[0], worst: xs[xs.length - 1] }; }),
    cont: plantable.map((it) => ({ it, earnHour: it.cont.earnHour, opMinHour: it.cont.opMinHour })).sort((a, b) => b.earnHour - a.earnHour)[0],
    invest: P.box * P.boxMax,

    boxes: [5, 10, 15, P.boxMax].filter((v, i, a) => v <= P.boxMax && a.indexOf(v) === i).map((nb) => ({ nb,
      d2: Math.max(...plantable.map((it) => dayOf(it, 2).daily)) * nb / P.boxMax,
      d4: Math.max(...plantable.map((it) => dayOf(it, 4).daily)) * nb / P.boxMax,
      hour: Math.max(...plantable.map((it) => it.cont.earnHour)) * nb / P.boxMax })),
  };


  const avgProfit = mean(veg.map((b) => items.get(b.c.plant).mixProfit)), cropSec = mean(veg.map((b) => items.get(b.c.plant).mixOpMin)) * 60;
  const chainMin = (P.chainCrops * cropSec + P.cookSec) / 60;
  const chainFull = { crops: P.chainCrops, sec: P.chainCrops * cropSec + P.cookSec, cookAdd: P.cookAdd, cropSec,
    effNow: (P.chainCrops * avgProfit + P.cookAdd) / chainMin, target: P.base * P.chainPrem,
    needAdd: P.base * P.chainPrem * chainMin - P.chainCrops * avgProfit, avgProfit,


    byCrops: [0, 1, 2, 3].map((n) => ({ crops: n, sec: n * cropSec + P.cookSec, needAdd: P.base * P.chainPrem * (n * cropSec + P.cookSec) / 60 - n * avgProfit })) };
  const effAll = plantable.map((it) => it.eff);
  const span = (xs) => ({ min: Math.min(...xs), max: Math.max(...xs) });
  const plantEff = { ...span(effAll),

    lo: { net: span(plantable.map((it) => it.lo.net)), eff: span(plantable.map((it) => it.lo.eff)), opSec: span(plantable.map((it) => it.lo.opMin * 60)) },
    hi: { net: span(plantable.map((it) => it.hi.net)), eff: span(plantable.map((it) => it.hi.eff)), opSec: span(plantable.map((it) => it.hi.opMin * 60)) },
    mix: { net: span(plantable.map((it) => it.mixProfit)), opSec: span(plantable.map((it) => it.mixOpMin * 60)) } };

  return { P, shelfK, shelfGrid, shelfFromCook: ext.shelfK > 0, opSec, opMin, seedStep, scale, M, w, beta, tMin, tMax, items: rows, byPlant: items, calib, boxes, boxPayback, extra, fullBox, chain: chainFull, plantEff, pullVal };
}

function plantingChanges(R) {
  const out = [];
  const add = (kind, id, name, field, old, val) => { if (val != null && val !== "" && String(old ?? "") !== String(val)) out.push({ kind, id, name, field, old: old ?? "", new: val }); };
  for (const it of R.items) {
    const p = it.c.product, s = it.c.seed;
    const kind = it.group === "giant" ? "巨型作物" : it.c.type === "flower" ? "花" : "作物";
    if (it.group === "closed") continue; // 未开放作物只给预留值，不进清单
    add(kind, p.id, p.name, "回收价", p.recycle, it.price);
    if (it.flowerOffer) {
      const slot = p.sale?.find((s) => s.shop === it.flowerOffer.shop);
      add(kind, p.id, p.name, "上架买价（Shop 52，基础色花束定价）", slot?.price, it.shelf);
      add(kind, p.id, p.name, "每日限购（Shop 52，每色）", slot?.limit, it.flowerOffer.limit);
      add(kind, p.id, p.name, "上架规则（Shop 52）", slot?.rotation, it.flowerOffer.rotation);
    } else {
      for (const x of p.sale || []) add(kind, p.id, p.name, `上架买价（Shop ${x.shop}，= 回收价 × ${R.shelfK}，向上取整；与烹饪页作物倍率一致）`, x.price, it.shelf);
    }

    if (it.order) add("订单覆盖价", p.id, p.name, `覆盖价（池等级 ${it.order.level}${it.order.on ? "" : "，停用中也配"}）`, it.order.cover, it.order.plan);
    if (s) {
      if (!it.seedEq) for (const x of s.sale || []) {
        add("种子", s.id, s.name, `买价（Shop ${x.shop}）`, x.price, it.seed);
        if (x.cond) add("种子", s.id, s.name, "解锁条件（CBT1 不设）", x.cond, "无");
        if (x.limit !== "" && x.limit != null) add("种子", s.id, s.name, "限购（CBT1 不限购）", x.limit, "不限");
      }
      add("种子", s.id, s.name, `回收价（= 买价 ÷ ${R.P.ratio}）`, s.recycle, it.seedRecycle);
    }
  }
  for (const x of R.extra) add("作物", x.id, x.name, `回收价（与${x.from}同价）`, x.recycle, x.price);
  for (const b of R.boxes) if (b.onSale) for (const s of b.slotsSale) add("种植箱", b.id, b.name, `买价（槽位 ${s.slot}）`, s.price, b.price);

  for (const b of R.boxes) if (b.recycle !== "" && b.recycle != null) out.push({ kind: "种植箱", id: b.id, name: b.name, field: "回收价（不可回收，VendorPrice 留空）", old: b.recycle, new: "" });
  return out;
}



const COOK_DEFAULTS = {
  base: 133.33, chainPrem: 1.2, batchSec: 15, batchSize: 5, grid: 5, ratio: 4,
  mat3: 1.1, mat4: 1.2, mat5: 1.3, rarR: 1.1, rarSR: 1.2, rarSSR: 1.3, capSingle: 1.3, capTotal: 1.5,
  orderMult: 1.5, baitPrice: 20, fishChain: 1, buyOnlyChain: 0, buyEffMin: 133.33,
  shelfCrop: 1.15, shelfFish: 1.2, shelfGrid: 10, limitCrop: 5, limitFood: 20, limitFish: 5, supplyPlan: 1,
  tier1: 10, tier2: 20, tier3: 30, lock: 1,
};
const COOK_RMB = {
  101020005: 1, 101020007: 2, 101020013: 2, 101020001: 3, 101020004: 3, 101020002: 8, 101020010: 8,
  101020009: 10, 101020006: 12, 101020003: 15, 101020012: 20, 101020008: 30, 101020011: 30,
};
const COOK_TIER = {
  101020002: 1, 101020010: 1, 101020005: 1, 101020007: 1, 101020001: 1,
  101020006: 2, 101020012: 2, 101020009: 2, 101020003: 2,
  101020008: 3, 101020011: 3, 101020004: 3, 101020013: 3,
};
const COOK_FINAL = {
  dish: {
    101030023: 30, 101030031: 60, 101030032: 70, 101030041: 90, 101030029: 110,                   // 只买料：松软叼鱼烧、春日咩咩、甜心蜗居、缤纷鲜果披萨、莓果花园派对
    101030037: 55, 101030007: 60, 101030030: 85, 101030036: 85, 101030001: 100, 101030033: 100,   // 甜心脆脆吐司、粒粒吐司、一口骨酥酥、酸甜虫虫杯、汪汪薯香堡、爪爪脆骨杯
    101030034: 110, 101030006: 130, 101030038: 145, 101030028: 165, 101030004: 100, 101030039: 120, // 咪咪小鱼杯、仰望星空、喵喵鲜香堡、猫草鱼汤、金色大地炖菜、青青蔬菜堡
    101030027: 130, 101030040: 130, 101030014: 125, 101030010: 140, 101030035: 150,               // 胡萝卜肉饼、焦香虫虫堡、小红帽田园杂煮、一仔派对披萨、斑斓花花杯
  },
  tool: { 101010001: 4700, 101010002: 1400, 101010003: 5500, 1000000490: 3300 },                   // 灶台、煮锅、烤箱、平底锅
};
const COOK_PARAM_LABELS = {
  base: "基准收益效率（星钱 / 操作分钟）", chainPrem: "复杂度溢价（种植 + 烹饪整条链 = 基准 × 此值；用户 11-23 同意 1.2）",
  batchSec: "做一批菜的操作（秒；动作 4.0～4.5 秒为代码实证，其余为 AI 假设，待实测）", batchSize: "一批份数（满批摊；MaxMake = 5）",
  grid: "菜回收价取整粒度", ratio: "买卖价比（回收价 = 买价 ÷ 比值）",
  mat3: "配方 3 种材料系数", mat4: "配方 4 种材料系数", mat5: "配方 5 种及以上材料系数",
  rarR: "菜品稀有度 R 系数", rarSR: "菜品稀有度 SR 系数", rarSSR: "菜品稀有度 SSR 系数",
  capSingle: "溢价单项上限（D-144）", capTotal: "溢价合计上限（D-144，含复杂度溢价）",
  orderMult: "订单收益效率加成（只给没有定难度的菜；有难度的在邻里帮「难度与数量」改）", baitPrice: "普通鱼饵买价（用户 11-23：20 星钱）",
  shelfCrop: "商店卖作物的买价倍率（× 回收价，向上取整；0 = 自动：全买原料做菜每操作分钟 > 买料下限的最大倍率）", shelfFish: "商店卖鱼的买价倍率（同上，0 = 自动）", shelfGrid: "作物、鱼上架买价取整粒度",
  tier1: "食材低档买价", tier2: "食材中档买价", tier3: "食材高档买价", lock: "菜、厨具用定稿价（含 12-11 鱼价联动；1 = 用，0 = 全部按公式）",
  buyEffMin: "买料做菜每操作分钟下限（用户 11-24：高于 133；严格大于此值）", limitCrop: "生活超市每种作物每天限购（个；用户 11-24：生活超市改每天刷新，用每日限购封顶买料收益）", limitFood: "生活超市每种基础食材每天限购（份；画板 11-24 改为每日 20）", limitFish: "生活超市每种普通鱼每天限购（条；画板 11-24 新增「部分普通鱼每日 5」）",
  supplyPlan: "供应口径（1 = 按画板生活超市：现在有卖的基础食材、作物、鱼都放进生活超市、每天刷新、按下面三个每天限购；0 = 按 main 现配置：生活超市每天、其它店按各自刷新，小贩蛙终身限购长期按 0）",
  fishChain: "鱼也加链溢价（1 = 加，0 = 不加；用户 11-23 定加）", buyOnlyChain: "只用买来材料的菜也享受链溢价（1 = 享受并四舍五入；0 = 不享受、向下取整；用户 11-23 定 0）",
};
const cookParamCell = (k) => `cook-${k}`;
const cookPriceCell = (id) => `cook-price-${id}`;   // 菜回收价手填
const cookBuyCell = (id) => `cook-buy-${id}`;       // 购买食材买价手填
const cookTierCell = (id) => `cook-tier-${id}`;     // 购买食材档位（1 低、2 中、3 高）
const cookToolCell = (id) => `cook-tool-${id}`;     // 厨具买价手填
const isCookingCell = (key) => /^cook-/.test(String(key));

const COOK_SHOP_ORDER = [41, 81];
const cookIsCrop = (m) => m.table === "Item_Plant";
const cookIsFish = (m) => m.table === "Item_Fish";

function cookingParams(D) {
  const out = Object.entries(COOK_DEFAULTS).map(([k, v]) => [cookParamCell(k), { v, label: `烹饪 · ${COOK_PARAM_LABELS[k]}` }]);
  for (const r of D.recipes) out.push([cookPriceCell(r.product), { v: "", label: `烹饪 · ${D.dishes[r.product]?.name || r.product} · 回收价（留空 = 定稿价或公式价）` }]);
  for (const m of Object.values(D.materials)) if (!cookIsCrop(m) && !cookIsFish(m)) {
    out.push([cookTierCell(m.id), { v: COOK_TIER[m.id] ?? 2, label: `烹饪 · ${m.name} · 价格档位（1 低、2 中、3 高）` }]);
    out.push([cookBuyCell(m.id), { v: "", label: `烹饪 · ${m.name} · 买价（留空 = 档位价）` }]);
  }
  for (const t of D.tools || []) out.push([cookToolCell(t.id), { v: "", label: `烹饪 · ${t.name} · 买价（留空 = 定稿价或回本公式价）` }]);
  return out;
}

function cookingValueValid(key, value) {
  if (!Number.isFinite(value)) return false;
  if ([cookParamCell("grid"), cookParamCell("batchSize"), cookParamCell("shelfGrid")].includes(key)) return Number.isSafeInteger(value) && value > 0;
  if ([cookParamCell("limitCrop"), cookParamCell("limitFood"), cookParamCell("limitFish")].includes(key)) return Number.isSafeInteger(value) && value >= 0;
  if ([cookParamCell("supplyPlan"), cookParamCell("lock")].includes(key)) return value === 0 || value === 1;
  if ([cookParamCell("fishChain"), cookParamCell("buyOnlyChain")].includes(key)) return value === 0 || value === 1;
  if (key.startsWith("cook-price-") || key.startsWith("cook-buy-") || key.startsWith("cook-tool-")) return value >= 0;
  if (key.startsWith("cook-tier-")) return [1, 2, 3].includes(value);
  if ([cookParamCell("capSingle"), cookParamCell("capTotal")].includes(key)) return value >= 1 && value <= 3;
  if ([cookParamCell("shelfCrop"), cookParamCell("shelfFish")].includes(key)) return value === 0 || (value > 1 && value <= 10);
  return value > 0;
}

const cookRnd = (x, step) => Math.max(step, Math.round(x / step + 1e-9) * step);
const cookPrettyRound = (x) => (!Number.isFinite(x) ? null : cookRnd(x, x < 1000 ? 50 : x < 5000 ? 100 : 500));
function cookBuyBase(m) {
  const coin = (m.sale || []).filter((s) => s.priceId === "Coin" && s.price !== "" && s.price != null);
  for (const sid of COOK_SHOP_ORDER) { const s = coin.find((x) => x.shop === sid); if (s) return { price: Number(s.price), shop: sid }; }
  return coin.length ? { price: Number(coin[0].price), shop: coin[0].shop } : { price: NaN, shop: null };
}
function cookingCompute(D, get, ext = {}) {
  const P = {};
  for (const [k, d] of Object.entries(COOK_DEFAULTS)) {
    const key = cookParamCell(k), v = get(key);
    P[k] = v !== "" && v != null && cookingValueValid(key, Number(v)) ? Number(v) : d;
  }
  if (P.capTotal < P.capSingle) P.capTotal = P.capSingle;
  const over = (key) => { const v = get(key); return v !== "" && v != null && cookingValueValid(key, Number(v)) ? Number(v) : null; };
  const final = (kind, id) => (P.lock === 1 ? COOK_FINAL[kind][id] ?? null : null); // 定稿价；null = 没有定稿，用公式价
  const cookSec = P.batchSec / P.batchSize, target = P.base * P.chainPrem;
  const crops = ext.crops || {}, fishes = ext.fish || {}, multOf = nbMultOf(get);
  const ingAll = Object.values(D.materials).filter((m) => !cookIsCrop(m) && !cookIsFish(m));
  const ingredients = ingAll.map((m) => {
    const b = cookBuyBase(m), o = over(cookBuyCell(m.id)), tier = over(cookTierCell(m.id)) ?? COOK_TIER[m.id] ?? 2;
    const auto = P[`tier${tier}`];
    const buy = o ?? auto;
    const recycle = Number.isFinite(buy) ? Math.max(1, Math.floor(buy / P.ratio + 1e-9)) : null;
    const used = D.recipes.filter((r) => r.materials.some((x) => x.id === m.id)).length;
    return { m, rmb: COOK_RMB[m.id] ?? null, tier, auto, buy, buyCfg: b.price, buyShop: b.shop, manual: o != null, recycle, used };
  }).sort((a, b) => b.used - a.used || a.m.id - b.m.id);
  const ingOf = new Map(ingredients.map((x) => [x.m.id, x]));
  const shelfOf = (price, k) => (Number.isFinite(price) ? Math.max(Math.ceil(price * k / P.shelfGrid - 1e-9), Math.floor(price / P.shelfGrid + 1e-9) + 1) * P.shelfGrid : NaN);
  const coinSlots = (m) => (m.sale || []).filter((s) => s.priceId === "Coin" && Number(s.limit) > 0);
  const soldNow = (m) => coinSlots(m).length > 0;
  const capOf = (kind) => (kind === "fish" ? P.limitFish : kind === "crop" ? P.limitCrop : P.limitFood);
  const matPrem = (n) => (n >= 5 ? P.mat5 : n === 4 ? P.mat4 : n === 3 ? P.mat3 : 1);
  const rarPrem = (r) => ({ R: P.rarR, SR: P.rarSR, SSR: P.rarSSR }[r] ?? 1);
  const dishes = D.recipes.map((r) => {
    const dish = D.dishes[r.product] || { id: r.product, name: String(r.product), rarity: "", recycle: "", sale: [] };
    const missing = [];
    const parts = r.materials.map((x) => {
      const m = D.materials[x.id] || { id: x.id, name: String(x.id), table: "" };
      if (cookIsCrop(m)) {
        const c = crops[x.id];
        if (!c) missing.push(m.name);
        return { kind: "crop", m, n: x.n, unit: c?.price ?? NaN, shelf: NaN, profit: c?.profit ?? NaN, opSec: c?.opSec ?? NaN, onSale: soldNow(m) };
      }
      if (cookIsFish(m)) {
        const f = fishes[x.id];
        if (!f) missing.push(m.name);
        return { kind: "fish", m, n: x.n, unit: f?.price ?? NaN, shelf: NaN, onSale: soldNow(m), sec: f?.sec ?? NaN, base: f?.base ?? NaN, bait: f?.bait ?? NaN };
      }
      const g = ingOf.get(x.id);
      return { kind: "buy", m, n: x.n, unit: g?.buy ?? NaN, shelf: g?.buy ?? NaN, onSale: Number.isFinite(g?.buy) };
    });
    const sum = (f) => parts.reduce((a, p) => a + f(p), 0);
    const cost = sum((p) => p.n * p.unit);
    const nCrops = sum((p) => (p.kind === "crop" ? p.n : 0));
    const cropSec = sum((p) => (p.kind === "crop" ? p.n * p.opSec : 0));
    const cropProfit = sum((p) => (p.kind === "crop" ? p.n * p.profit : 0));
    const nFish = sum((p) => (p.kind === "fish" ? p.n : 0));
    const fishSec = sum((p) => (p.kind === "fish" ? p.n * p.sec : 0));
    const fishProfit = sum((p) => (p.kind === "fish" ? p.n * (p.unit - p.bait) : 0));
    const buyOnly = nCrops === 0 && nFish === 0;
    const chainOn = !buyOnly || P.buyOnlyChain === 1;
    const nKinds = new Set(r.materials.map((x) => x.id)).size;
    const pm = Math.min(P.capSingle, matPrem(nKinds)), pr = Math.min(P.capSingle, rarPrem(dish.rarity));
    const prem = Math.min(P.capTotal, (chainOn ? P.chainPrem : 1) * pm * pr);
    const cropAdd = target * cropSec / 60 - cropProfit;
    const fishAdd = P.fishChain === 1 ? sum((p) => (p.kind === "fish" ? p.n * (P.chainPrem - 1) * p.base * p.sec / 60 : 0)) : 0;
    const cookAdd = P.base * prem * cookSec / 60;
    const add = cropAdd + fishAdd + cookAdd;
    const raw = cost + add;
    const buyNeed = Math.max(add, P.buyEffMin * cookSec / 60 + 1e-6);
    const formulaPrice = !Number.isFinite(raw) ? null : chainOn ? cookRnd(raw, P.grid) : Math.ceil((cost + buyNeed) / P.grid - 1e-9) * P.grid;
    const fin = final("dish", r.product), auto = fin ?? formulaPrice;
    const o = over(cookPriceCell(r.product));
    const price = o ?? auto;
    const realAdd = price - cost; // 取整后的实际加价
    const chainMin = (cropSec + fishSec + cookSec) / 60;
    const chainEff = (realAdd + cropProfit + fishProfit) / chainMin;
    const cookEff = realAdd / (cookSec / 60);
    const buyable = parts.every((p) => p.onSale), buyCost = null, buyProfit = null, buyEff = null;
    const chainNet = realAdd + cropProfit + fishProfit;
    const mult = multOf(dish.id, P.orderMult);
    const orderPlan = multOf.pay(dish.id) ?? (Number.isFinite(price) ? cookRnd(price * mult, P.grid) : null); // 不管现在在不在订单池都算，规划进池用（12-07）
    const order = dish.orderPool ? { level: dish.orderLevel, mult, on: dish.orderOn, cover: dish.orderCover, chainNet, plan: orderPlan } : null;
    return { r, dish, parts, cost, nCrops, nFish, cropSec, cropProfit, fishSec, fishProfit, buyOnly, chainOn, nKinds, pm, pr, prem, cropAdd, fishAdd, cookAdd, add, raw, auto, formulaPrice, final: fin != null, price, manual: o != null, realAdd,
      chainEff, chainDev: chainEff / target - 1, cookEff, buyable, buyCost, buyProfit, buyEff, order, orderPlan, missing, shelf: Number.isFinite(price) ? price * P.ratio : null };
  }).sort((a, b) => a.nCrops - b.nCrops || a.price - b.price || a.r.product - b.r.product);
  const thr = P.buyEffMin * cookSec / 60;
  const buyDishes = dishes.filter((x) => x.buyable && x.nCrops + x.nFish > 0 && Number.isFinite(x.price));
  const costAt = (x, kc, kf) => x.parts.reduce((a, p) => a + p.n * (p.kind === "crop" ? shelfOf(p.unit, kc) : p.kind === "fish" ? shelfOf(p.unit, kf) : p.unit), 0);
  const minProfitAt = (kc, kf) => (buyDishes.length ? Math.min(...buyDishes.map((x) => x.price - costAt(x, kc, kf))) : Infinity);
  const ok = (kc, kf) => minProfitAt(kc, kf) > thr + 1e-9;
  const maxRatio = (kind, other) => {
    let best = null;
    for (let i = 1; i <= 60; i++) {
      const k = Math.round((1 + 0.05 * i) * 100) / 100;
      if (ok(kind === "crop" ? k : other, kind === "fish" ? k : other)) best = k; else break;
    }
    return best;
  };
  const autoCrop = maxRatio("crop", 1), kc = P.shelfCrop || autoCrop || 1;
  const autoFish = maxRatio("fish", kc), kf = P.shelfFish || autoFish || 1;
  for (const x of dishes) {
    for (const p of x.parts) if (p.kind === "crop" || p.kind === "fish") p.shelf = shelfOf(p.unit, p.kind === "crop" ? kc : kf);
    else p.shelf = p.unit;
    x.buyable = x.parts.every((p) => p.onSale && Number.isFinite(p.shelf));
    x.buyCost = x.parts.reduce((a, p) => a + p.n * p.shelf, 0);
    x.buyProfit = x.buyable ? x.price - x.buyCost : null;
    x.buyEff = x.buyable ? x.buyProfit / (cookSec / 60) : null;
  }
  const shelves = Object.values(D.materials || {}).filter((m) => (cookIsCrop(m) || cookIsFish(m)) && soldNow(m)).map((m) => {
    const crop = cookIsCrop(m), src = crop ? crops[m.id] : fishes[m.id];
    const price = src?.price ?? NaN, shelf = shelfOf(price, crop ? kc : kf);
    return { m, kind: crop ? "crop" : "fish", price, shelf, ratio: shelf / price, orderCover: price * multOf(m.id, P.orderMult), slots: coinSlots(m).map((s) => ({ ...s, plan: P.supplyPlan === 1 || s.shop === 41 ? capOf(crop ? "crop" : "fish") : Number(s.limit), daily: P.supplyPlan === 1 || s.shop === 41 })),
      used: D.recipes.filter((r) => r.materials.some((x) => x.id === m.id)).length };
  }).sort((a, b) => (a.kind === b.kind ? a.m.id - b.m.id : a.kind === "crop" ? -1 : 1));
  const shelfCheck = buyDishes.length ? { minProfit: minProfitAt(kc, kf), thr, kc, kf, autoCrop, autoFish, manualCrop: !!P.shelfCrop, manualFish: !!P.shelfFish,
    pass: ok(kc, kf), n: buyDishes.length } : null;
  const BOX = { price: 1000, max: 20, profit: NaN, ...(ext.box || {}) };
  const cropDishes = dishes.filter((x) => x.nCrops > 0 && Number.isFinite(x.price));
  const extraPerCrop = cropDishes.length ? cropDishes.reduce((a, x) => a + (x.realAdd - x.fishAdd) / x.nCrops, 0) / cropDishes.length : NaN;
  const boxSet = BOX.price * BOX.max, paybackCrops = boxSet / BOX.profit;
  const toolSet = paybackCrops * extraPerCrop;
  const methodsOf = (t) => (t.method ? [t.method] : t.stove ? Object.entries(D.methods || {}).filter(([, m]) => m.needStove).map(([k]) => k) : []);
  const toolRows = (D.tools || []).map((t) => { const ms = methodsOf(t); return { t, methods: ms, dishes: D.recipes.filter((r) => ms.includes(r.method)).length }; });
  const units = toolRows.reduce((a, x) => a + x.dishes, 0);
  const tools = toolRows.map((x) => {
    const cfg = cookBuyBase(x.t).price, raw = units > 0 ? toolSet * x.dishes / units : NaN, formulaPrice = cookPrettyRound(raw), fin = final("tool", x.t.id), auto = fin ?? formulaPrice, o = over(cookToolCell(x.t.id));
    const price = o ?? auto;
    const perDish = cropDishes.filter((d) => x.methods.includes(d.r.method));
    const extra = perDish.length ? perDish.reduce((a, d) => a + (d.realAdd - d.fishAdd) / d.nCrops, 0) / perDish.length : NaN;
    return { ...x, cfg, raw, auto, formulaPrice, final: fin != null, price, manual: o != null, cond: (x.t.sale || [])[0]?.cond || "", payCrops: price / extra };
  });
  const toolTotal = tools.reduce((a, x) => a + (Number.isFinite(x.price) ? x.price : 0), 0);
  const paybackNow = toolTotal / extraPerCrop;
  const days = (BOX.days || []).filter((d) => Number.isFinite(d.harvests) && d.harvests > 0).map((d) => {
    const crops = BOX.max * d.harvests;
    return { n: d.n, harvests: d.harvests, name: d.name, crops, boxDays: paybackCrops / crops, toolDays: paybackNow / crops };
  });
  const perDay = (s, plan41) => {
    const lim = Number(s.limit);
    if (!(lim > 0) || s.priceId !== "Coin") return 0;
    if (s.shop === 41) return plan41;
    return s.refresh === "WeeklyRefresh" ? lim / 7 : s.refresh === "DailyRefresh" ? lim : 0;
  };
  const dailyOf = (m, kind) => (P.supplyPlan === 1 ? (soldNow(m) ? capOf(kind) : 0) : (m.sale || []).reduce((a, s) => a + perDay(s, capOf(kind)), 0));
  const daily = new Map();
  for (const g of ingredients) daily.set(g.m.id, dailyOf(g.m, "buy"));
  const limitPlan = (cropCap) => {
    const cap = new Map(daily);
    let left = cropCap, extraDay = 0, servings = 0;
    const used = [];
    const pool = cropDishes.filter((d) => !d.nFish).map((d) => ({ d, per: (d.realAdd - d.fishAdd) / d.nCrops })).sort((a, b) => b.per - a.per);
    for (const { d } of pool) {
      if (left <= 1e-9) break;
      const buys = d.parts.filter((p) => p.kind === "buy");
      const x = Math.min(left / d.nCrops, ...buys.map((p) => (cap.get(p.m.id) ?? 0) / p.n));
      if (!(x > 1e-9)) continue;
      for (const p of buys) cap.set(p.m.id, cap.get(p.m.id) - x * p.n);
      left -= x * d.nCrops; servings += x; extraDay += x * (d.realAdd - d.fishAdd);
      used.push({ name: d.dish.name, servings: x, crops: x * d.nCrops });
    }
    return { cropsDay: cropCap - left, servings, extraDay, used };
  };
  const limited = days.map((d) => { const p = limitPlan(d.crops); return { ...d, ...p, days: toolTotal / p.extraDay }; });
  const supply = ingredients.map((g) => ({ name: g.m.name, daily: daily.get(g.m.id) })).filter((x) => x.daily > 0);
  const dailyBuy = {};
  for (const g of ingredients) dailyBuy[g.m.id] = daily.get(g.m.id);
  for (const x of shelves) dailyBuy[x.m.id] = dailyOf(x.m, x.kind);
  const buyPlan = (() => {
    const cap = new Map(daily);
    for (const x of shelves) cap.set(x.m.id, dailyOf(x.m, x.kind));
    let profit = 0, servings = 0;
    const used = [];
    const pool = dishes.filter((x) => x.buyable && Number.isFinite(x.buyProfit) && x.buyProfit > 0).sort((a, b) => b.buyProfit - a.buyProfit);
    for (const x of pool) {
      const n = Math.min(...x.parts.map((p) => (cap.get(p.m.id) ?? 0) / p.n));
      if (!(n > 1e-9)) continue;
      for (const p of x.parts) cap.set(p.m.id, cap.get(p.m.id) - n * p.n);
      profit += n * x.buyProfit; servings += n;
      used.push({ name: x.dish.name, servings: n, profit: n * x.buyProfit });
    }
    return { profit, servings, used };
  })();
  const noBuy = cropDishes.filter((d) => !d.nFish && !d.parts.some((p) => p.kind === "buy")).map((d) => d.dish.name);
  const kitchen = { boxSet, boxPrice: BOX.price, boxMax: BOX.max, cropProfit: BOX.profit, paybackCrops, extraPerCrop, toolSet, toolTotal, paybackNow,
    days, limited, supply, noBuy, logins: BOX.logins, buyPlan, dailyBuy, supplyPlan: P.supplyPlan === 1,
    selfDay: limited.map((L) => ({ n: L.n, crops: L.crops, profit: L.crops * BOX.profit + L.extraDay })) };
  const byCrops = [0, 1, 2, 3, 4].map((n) => { const xs = dishes.filter((x) => x.nCrops === n); return { n, count: xs.length, add: xs.map((x) => x.add), chainEff: xs.map((x) => x.chainEff) }; }).filter((g) => g.count);
  const cookPart1 = P.base * Math.min(P.capTotal, P.chainPrem) * cookSec / 60; // 鱼饵用采集物做（方向 A，用户 11-23）：做菜部分按整条链算
  const bait = { price: P.baitPrice, maxMaterial: P.baitPrice - cookPart1, cookPart: cookPart1 };
  return { P, cookSec, target, ingredients, dishes, tools, kitchen, byCrops, bait, shelves, shelfCheck };
}
function cookingChanges(R) {
  const out = [];
  const add = (kind, id, name, field, old, val) => { if (val != null && val !== "" && Number.isFinite(Number(val)) && String(old ?? "") !== String(val)) out.push({ kind, id, name, field, old: old ?? "", new: val }); };
  for (const x of R.dishes) {
    const d = x.dish;
    add("菜品", d.id, d.name, "回收价（VendorPrice）", d.recycle, x.price);
    if (x.order) add("订单覆盖价", d.id, d.name, `覆盖价（池等级 ${x.order.level}${x.order.on ? "" : "，停用中也配"}；= 回收价 × ${x.order.mult}）`, x.order.cover, x.order.plan);
  }
  for (const g of R.ingredients) {
    add("购买食材", g.m.id, g.m.name, `回收价（= 买价 ÷ ${R.P.ratio}，向下取整）`, g.m.recycle, g.recycle);
    for (const s of g.m.sale || []) add("购买食材", g.m.id, g.m.name, `买价（Shop ${s.shop} 槽位 ${s.slot} · Goods ${s.goods}）`, s.price, g.buy);
  }
  for (const x of R.shelves || []) for (const s of x.slots) add(x.kind === "crop" ? "作物上架" : "鱼上架", x.m.id, x.m.name, `买价（Shop ${s.shop} 槽位 ${s.slot} · Goods ${s.goods}；= 回收价 × ${x.kind === "crop" ? R.shelfCheck?.kc : R.shelfCheck?.kf}${s.daily ? `；生活超市每天限购 ${s.plan}` : `；限购 ${s.plan}（不刷新）`}）`, s.price, x.shelf);
  for (const t of R.tools) for (const s of t.t.sale || []) add("厨具", t.t.id, t.t.name, `买价（Shop ${s.shop} 槽位 ${s.slot} · Goods ${s.goods}）`, s.price, t.price);
  return out;
}
function cookingExtFrom(plantR, fishR) {
  const crops = {}, fish = {};
  for (const x of plantR?.items || []) {
    const id = x.c?.product?.id;
    if (!id || x.group === "giant" || x.group === "hybrid") continue;
    crops[id] = { name: x.c.product.name, price: x.price, shelf: x.shelf,
      profit: Number.isFinite(x.mixProfit) ? x.mixProfit : x.profit, opSec: Number.isFinite(x.mixOpMin) ? x.mixOpMin * 60 : (plantR.opSec ?? NaN) };
  }
  const PP = plantR?.P || {};
  const days = (plantR?.fullBox?.days || []).map((d) => ({ n: d.n, harvests: d.best?.harvests ?? NaN, name: d.best?.it?.c?.product?.name || "" }));
  const box = { price: PP.box ?? 1000, max: PP.boxMax ?? 20, profit: plantR?.chain?.avgProfit ?? NaN, days, logins: PP.logins ?? 4 };
  const FP = fishR?.P || {};
  for (const f of fishR?.fish || []) fish[f.id] = { name: f.name, price: f.price, shelf: f.shelf, bait: FP.bait ?? 20, base: FP.base ?? 133.33,
    sec: f.giant ? Math.max(FP.sec ?? 20, FP.secGiant ?? 30) : FP.sec ?? 20 }; // 每钓到一条的单竿秒数（钓鱼页口径）
  return { crops, fish, box };
}














const LIFE_DEFAULTS = {
  activeMinutes: 10, seedCap: 99, // 生活总览：操作时间单独计；种子每种每日限购（架构文档生活画板）
  minutes: 60, runs: 2000, seed: 20261123,
  baitCap: 99, // 普通鱼饵每天能买几个（main 钓具店每日刷新、限购 99；0 = 不限）
  boxes: 20, // 种植格数（家园 8 级买满）

  treeN: 15, treeSec: 4, rockN: 9, rockSec: 4, trashN: 19.8, trashSec: 15, fluffN: 3, fluffSec: 10,
};
const LIFE_PARAM_LABELS = {
  activeMinutes: "每天操作（分钟）", seedCap: "每种种子每天可买（粒）",
  minutes: "每天玩多久（分钟）", runs: "模拟次数（天）", seed: "随机种子",
  baitCap: "普通鱼饵每天可买（个，0 = 不限）", boxes: "种植格数",
  treeN: "砍树每天次数（每天上线 1 次 = 5 棵 × 3）", treeSec: "砍树一次（秒）", rockN: "采矿每天次数（每天上线 1 次 = 3 块 × 3）", rockSec: "采矿一次（秒）",
  trashN: "垃圾桶每天能翻（个，日均）", trashSec: "翻一个垃圾桶（秒，含走位）", fluffN: "薅绒毛团每天（个）", fluffSec: "薅一个绒毛团（秒）",
};

const LIFE_GATHER = [
  { key: "tree", name: "砍树", n: "treeN", sec: "treeSec", drops: [{ name: "软木材", p: 0.7, price: 5 }, { name: "硬木材", p: 0.3, price: 15 }] },
  { key: "rock", name: "采矿", n: "rockN", sec: "rockSec", drops: [{ name: "沙石", p: 0.6, price: 5 }, { name: "铁矿", p: 0.35, price: 15 }, { name: "铜矿", p: 0.05, price: 20 }] },
  { key: "trash", name: "翻垃圾桶", n: "trashN", sec: "trashSec", drops: [{ name: "塑料", p: 0.4, price: 35 }, { name: "玻璃", p: 0.2, price: 40 }, { name: "狗毛球", p: 0.03, price: 120 }, { name: "猫毛球", p: 0.03, price: 120 }, { name: "鹦鹉毛球", p: 0.03, price: 120 }, { name: "垃圾话（无产出）", p: 0.31, price: 0 }] },
  { key: "fluff", name: "薅绒毛团", n: "fluffN", sec: "fluffSec", drops: [{ name: "绒毛团", p: 1, price: 20 }] },
];

const lifeParamCell = (k) => `life-${k}`;
const isLifeCell = (key) => /^life-/.test(String(key));
function lifeSummaryParams() {
  return Object.entries(LIFE_DEFAULTS).map(([k, v]) => [lifeParamCell(k), { v, label: `生活汇总 · ${LIFE_PARAM_LABELS[k]}` }]);
}
function lifeValueValid(key, value) {
  if (!Number.isFinite(value)) return false;
  if (key === lifeParamCell("activeMinutes")) return value > 0 && value <= 1440;
  if (key === lifeParamCell("seedCap")) return Number.isSafeInteger(value) && value >= 0;
  if ([lifeParamCell("runs"), lifeParamCell("seed"), lifeParamCell("boxes")].includes(key)) return Number.isSafeInteger(value) && value > 0 && (key !== lifeParamCell("runs") || value <= 20000);
  if (key === lifeParamCell("baitCap")) return Number.isSafeInteger(value) && value >= 0;
  if (key === lifeParamCell("minutes")) return value > 0 && value <= 1440;
  return value >= 0;
}
function lifeParams(get) {
  const P = {};
  for (const [k, d] of Object.entries(LIFE_DEFAULTS)) {
    const key = lifeParamCell(k), v = get(key);
    P[k] = v !== "" && v != null && lifeValueValid(key, Number(v)) ? Number(v) : d;
  }
  return P;
}

function lifeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function lifeQuantiles(xs) {
  const a = [...xs].sort((x, y) => x - y), q = (p) => (a.length ? a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))] : NaN);
  return { mean: a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN, p10: q(0.1), p50: q(0.5), p90: q(0.9), min: a[0], max: a[a.length - 1] };
}
const binom = (rng, n, p) => { let k = 0; for (let i = 0; i < n; i++) if (rng() < p) k++; return k; };


function lifeFishing(FR, P) {
  const sec = FR.P.sec, secGiant = Math.max(FR.P.sec, FR.P.secGiant), bait = FR.normal?.price ?? FR.P.bait;
  const priceOf = Object.fromEntries(FR.fish.map((f) => [f.id, f.price]));
  const T = P.minutes * 60, cap = P.baitCap > 0 ? P.baitCap : Infinity;
  return Object.values(FR.scenes).map((S, si) => {
    const casts = Math.min(cap, T / S.tAvg); // 期望竿数（时间内能甩几竿，鱼饵限购时取小）
    const net = casts * (S.e - bait), opMin = casts * S.tAvg / 60;

    const ids = S.fs.map((f) => f.id), cum = [], fsById = Object.fromEntries(S.fs.map((f) => [f.id, f]));
    let acc = 0;
    for (const id of ids) { acc += S.prob[id]; cum.push(acc); }
    const rng = lifeRng(P.seed + 101 * (si + 1)), nets = [], rare = { SR: 0, SSR: 0 };
    for (let r = 0; r < P.runs; r++) {
      let t = 0, n = 0, v = 0, gotSR = false, gotSSR = false;
      while (n < cap) {
        const x = rng() * acc; let i = 0;
        while (i < cum.length - 1 && x > cum[i]) i++;
        const f = fsById[ids[i]], dt = f.giant ? secGiant : sec;
        if (t + dt > T) break;
        t += dt; n++; v += priceOf[f.id] - bait;
        if (!f.junk && f.rarity === "SR") gotSR = true;
        if (!f.junk && f.rarity === "SSR") gotSSR = true;
      }
      nets.push(v); if (gotSR) rare.SR++; if (gotSSR) rare.SSR++;
    }
    return { key: S.key, name: S.name, sec, secGiant, casts, net, opMin, idleMin: P.minutes - opMin, perOpMin: opMin > 0 ? net / opMin : NaN, eff: S.eff, bait, baitLimited: Number.isFinite(cap) && cap < T / S.tAvg,
      sim: lifeQuantiles(nets), pSR: rare.SR / P.runs, pSSR: rare.SSR / P.runs };
  });
}



function lifePlanting(PR, P, cook = null) {
  const Q = PR.P, N = P.boxes, M = P.minutes;
  const giantPrice = new Map(PR.items.filter((it) => it.group === "giant" && it.base && it.price != null).map((it) => [it.c.basePlant, it.price]));
  const crops = PR.items.filter((it) => it.group === "veg" || it.group === "flower");
  const opSec = Q.sowSec + Q.harvestSec + Q.overheadSec, extraPull = Math.max(0, Q.pullSec - Q.harvestSec);
  const info = crops.map((it) => {
    const gp = giantPrice.get(it.c.plant), mutNight = gp != null ? Math.min(Q.mutCap, it.c.mutation || 0) : 0;
    return { it, id: it.c.product?.id, name: it.c.product.name, gp, grow: it.growMin, growAct: it.growAct ?? it.growMin,

      onProfit: it.expProfit ?? it.profit, onMut: it.mut || 0, onOpSec: (it.expOpMin ?? PR.opMin) * 60, musicSec: (it.plays || 0) * Q.musicSec,

      nightProfit: it.profit + (gp != null ? mutNight * (gp - it.price) : 0), nightMut: mutNight, nightOpSec: opSec + mutNight * extraPull };
  });
  const nightOk = (b) => b.grow <= 1440 - M; // 下线到第二天上线前要熟

  const plan = (a, b) => {
    const batchMin = N * (opSec + (a ? a.onMut * extraPull : 0)) / 60, musicMin = a ? N * a.musicSec / 60 : 0;
    const cycle = a ? Math.max(a.growAct, batchMin + musicMin) : Infinity;
    const k = a ? Math.max(0, Math.floor((M - batchMin) / cycle)) : 0; // 开局那批之后能收几轮在线作物
    if (a && k === 0) return null;
    let daily = N * b.nightProfit + (a ? k * N * a.onProfit : 0);
    let opMin = Math.min(M, N * b.nightOpSec / 60 + (a ? k * (batchMin + musicMin) : 0));
    let ck = null;
    if (cook) {

      const units = new Map();
      const put = (x, n) => units.set(x.id, (units.get(x.id) || 0) + n);
      put(b, N * (1 - b.nightMut));
      if (a) put(a, k * N * (1 - a.onMut));
      ck = cook(units, M - opMin);
      daily += ck.add; opMin = Math.min(M, opMin + ck.sec / 60);
    }
    return { a, b, k, cycle, batchMin, musicMin, daily, opMin, ck };
  };
  const plans = [];
  for (const b of info.filter(nightOk)) {
    plans.push(plan(null, b));
    for (const a of info) { const p = plan(a, b); if (p) plans.push(p); }
  }
  plans.sort((x, y) => y.daily - x.daily);
  const best = plans[0] || null, nightOnly = plans.filter((p) => !p.a)[0] || null;

  const seen = new Set(), top = plans.filter((p) => { const k = p.a ? p.a.it.c.plant : "night"; if (seen.has(k)) return false; seen.add(k); return true; });

  const simOf = (p, seedAdd) => {
    if (!p) return null;
    const rng = lifeRng(P.seed + seedAdd), xs = [];
    for (let r = 0; r < P.runs; r++) {
      const one = (x, mut) => { const m = x.gp != null ? binom(rng, N, mut) : 0; return N * x.it.profit + m * ((x.gp ?? 0) - x.it.price); };
      let v = one(p.b, p.b.nightMut) + (p.ck?.add ?? 0); // 做菜份数被食材卡住，按期望计
      if (p.a) for (let j = 0; j < p.k; j++) v += one(p.a, p.a.onMut);
      xs.push(v);
    }
    return lifeQuantiles(xs);
  };

  const byBoxes = P.noGrowth ? [] : [...new Set([5, 10, 15, 20, N])].sort((x, y) => x - y).map((n) => {
    const R2 = n === N ? { best } : { best: lifePlanting(PR, { ...P, boxes: n, runs: 0, noGrowth: true }, cook).best };
    return { n, daily: R2.best?.daily ?? NaN, a: R2.best?.a?.name || "", b: R2.best?.b?.name || "", k: R2.best?.k ?? 0, opMin: R2.best?.opMin ?? NaN };
  });
  return { N, best, nightOnly, plans: top.slice(0, 8), sim: P.runs ? simOf(best, 303) : null, simNight: P.runs ? simOf(nightOnly, 404) : null, byBoxes, crops: info.length };
}

function lifeGathering(P) {
  const rng = lifeRng(P.seed + 505);
  const acts = LIFE_GATHER.map((g) => {
    const n = P[g.n], sec = P[g.sec], e = g.drops.reduce((a, d) => a + d.p * d.price, 0);
    return { ...g, count: n, secEach: sec, e, net: n * e, opMin: n * sec / 60 };
  });
  let opMin = acts.reduce((a, x) => a + x.opMin, 0);
  const scale = opMin > P.minutes ? P.minutes / opMin : 1; // 每日次数做不完时按时间比例缩
  for (const x of acts) { x.net *= scale; x.opMin *= scale; }
  opMin = Math.min(opMin, P.minutes);
  const net = acts.reduce((a, x) => a + x.net, 0);
  const xs = [];
  for (let r = 0; r < P.runs; r++) {
    let v = 0;
    for (const x of acts) {
      const whole = Math.floor(x.count * scale), n = whole + (rng() < x.count * scale - whole ? 1 : 0);
      for (let i = 0; i < n; i++) {
        let u = rng(), d = x.drops[x.drops.length - 1];
        for (const dd of x.drops) { if (u < dd.p) { d = dd; break; } u -= dd.p; }
        v += d.price;
      }
    }
    xs.push(v);
  }
  return { acts, net, opMin, idleMin: P.minutes - opMin, perOpMin: opMin > 0 ? net / opMin : NaN, scaled: scale < 1, sim: P.runs ? lifeQuantiles(xs) : null };
}





function lifeIngredientDaily(m) {
  let d = 0, any = false;
  for (const s of m?.sale || []) {
    if (s.priceId && s.priceId !== "Coin") continue;
    if (s.limit === "" || s.limit == null) return { daily: Infinity };
    const lim = Number(s.limit);
    if (!(lim > 0)) continue;
    any = true;
    const r = String(s.refresh || "");
    if (/Weekly/i.test(r)) d += lim / 7;
    else if (/Daily/i.test(r)) d += lim;
  }
  return { daily: any ? d : 0 };
}

function lifeCookGreedy(cands, value, units, stock, timeSec, cookSec, buyAll = false) {
  units = new Map(units); stock = new Map(stock);
  let add = 0, sec = 0; const made = [];
  for (const x of cands) {
    let n = cookSec > 0 ? (timeSec - sec) / cookSec : Infinity, bind = "时间";
    for (const p of x.parts) {
      const have = p.kind === "crop" && !buyAll ? units.get(p.m.id) ?? 0 : stock.get(p.m.id) ?? 0;
      if (have / p.n < n) { n = have / p.n; bind = p.m.name || String(p.m.id); }
    }
    if (!(n > 1e-9) || !Number.isFinite(n)) continue;
    for (const p of x.parts) {
      const mp = p.kind === "crop" && !buyAll ? units : stock;
      if (mp.has(p.m.id)) mp.set(p.m.id, mp.get(p.m.id) - n * p.n);
    }
    add += n * value(x); sec += n * cookSec;
    made.push({ dish: x.dish.name, n, each: value(x), bind });
  }
  const bind = made.length ? made[made.length - 1].bind : "";
  return { add, sec, made, bind };
}


function lifeCooking(CR, PR, P) {
  const cookSec = CR.cookSec, T = P.minutes * 60, K = CR.kitchen || {};
  const fromCook = !!K.dailyBuy && typeof K.dailyBuy === "object";
  const mats = new Map();
  for (const x of CR.dishes || []) for (const p of x.parts) if (!mats.has(p.m.id)) mats.set(p.m.id, { m: p.m, kind: p.kind });
  const dailyOf = (id, m) => (fromCook ? Number(K.dailyBuy[id] ?? 0) : lifeIngredientDaily(m).daily);
  const daily = new Map([...mats].filter(([, v]) => v.kind === "buy").map(([id, v]) => [id, dailyOf(id, v.m)]));
  const shop = new Map([...mats].map(([id, v]) => [id, v.kind === "buy" ? daily.get(id) : fromCook ? Number(K.dailyBuy[id] ?? 0) : 0]));
  const noFish = (x) => !x.parts.some((p) => p.kind === "fish");
  const chainC = (CR.dishes || []).filter((x) => x.nCrops > 0 && noFish(x) && Number.isFinite(x.realAdd) && x.realAdd > 0).sort((a, b) => b.realAdd - a.realAdd);
  const buyC = (CR.dishes || []).filter((x) => x.buyable && Number.isFinite(x.buyProfit) && x.buyProfit > 0).sort((a, b) => b.buyProfit - a.buyProfit);
  const cook = (units, leftMin) => lifeCookGreedy(chainC.filter((x) => x.parts.every((p) => p.kind !== "crop" || units.has(p.m.id))), (x) => x.realAdd, units, daily, Math.max(0, leftMin) * 60, cookSec);
  const chain = lifePlanting(PR, P, cook);
  const g = lifeCookGreedy(buyC, (x) => x.buyProfit, new Map(), shop, T, cookSec, true);
  const noLimit = buyC[0] ? { dish: buyC[0].dish.name, profit: buyC[0].buyProfit, net: T / cookSec * buyC[0].buyProfit } : null;
  const buyOnly = { net: g.add, opMin: g.sec / 60, made: g.made, bind: g.bind, noLimit, perOpMin: g.sec > 0 ? g.add / (g.sec / 60) : buyC[0] ? buyC[0].buyProfit / (cookSec / 60) : NaN };
  const kindName = { buy: "食材", crop: "作物", fish: "鱼" };
  const supply = [...mats.values()].filter((v) => v.kind === "buy" || (shop.get(v.m.id) ?? 0) > 0)
    .map((v) => ({ id: v.m.id, name: v.m.name, kind: kindName[v.kind], daily: shop.get(v.m.id) ?? 0, sale: (v.m.sale || []).filter((s) => !s.priceId || s.priceId === "Coin") }))
    .sort((a, b) => (a.kind === b.kind ? a.daily - b.daily || a.id - b.id : a.kind === "食材" ? -1 : b.kind === "食材" ? 1 : a.kind < b.kind ? -1 : 1));
  return { cookSec, chain, buyOnly, supply, supplyPlan: fromCook ? !!K.supplyPlan : false, fromCook };
}



const LIFE_BOARD = [
  { key: "fish", name: "钓鱼", band: [40, 2000], tier: "中", rand: "强", goal: "追求种类" },
  { key: "veg", name: "种植 · 种食材", band: [80, 800], tier: "低", rand: "中", goal: "追求完成烹饪后赚钱" },
  { key: "flower", name: "种植 · 种花", band: [80, 800], tier: "中", rand: "强", goal: "追求种类" },
  { key: "chain", name: "烹饪 · 整条链", band: [120, 180], tier: "高", rand: "弱", goal: "追求赚钱" },
  { key: "buy", name: "烹饪 · 购买食材", band: null, tier: "最高", rand: "弱", goal: "追求赚钱；每日限量" },
];
const LIFE_TIER = { 低: 1, 中: 2, 高: 3, 最高: 4 };
const lifeSpan = (xs) => { const a = xs.filter(Number.isFinite); return a.length ? { min: Math.min(...a), max: Math.max(...a), mean: a.reduce((s, x) => s + x, 0) / a.length, n: a.length } : null; };

function lifeBandCheck(sp, band) {
  if (!band) return { pass: null, text: "画板没给区间" };
  if (!sp) return { pass: null, text: "没有数据" };
  const [lo, hi] = band, out = [];
  const detail = (n) => Number(n.toPrecision(10)).toLocaleString("zh-CN", { maximumFractionDigits: 8 });
  const gap = (n) => n < 0.01 ? "小于 0.01%" : `${Number(n.toFixed(2))}%`;
  if (sp.min < lo) out.push(`最低 ${detail(sp.min)} < 下限 ${detail(lo)}，差 ${gap((1 - sp.min / lo) * 100)}`);
  if (sp.max > hi) out.push(`最高 ${detail(sp.max)} > 上限 ${detail(hi)}，差 ${gap((sp.max / hi - 1) * 100)}`);
  return { pass: out.length === 0, text: out.length ? out.join("；") : "通过" };
}
function lifePositioning(L, FR, PR, CR) {
  const P = L.P;
  const fishEff = (FR.fish || []).filter((f) => !f.junk && Number.isFinite(f.eff)).map((f) => f.eff);
  const sceneEff = Object.values(FR.scenes || {}).map((S) => S.eff);
  const itemsOf = (g) => (PR.items || []).filter((it) => it.group === g && Number.isFinite(it.eff)).map((it) => it.eff);
  const dishes = CR?.dishes || [];
  const chainEff = dishes.filter((x) => x.nCrops + x.nFish > 0 && Number.isFinite(x.chainEff)).map((x) => x.chainEff);
  const buyEff = dishes.filter((x) => x.buyable && Number.isFinite(x.buyEff)).map((x) => x.buyEff);

  const only = (drop) => lifePlanting({ ...PR, items: (PR.items || []).filter((it) => it.group !== drop) }, { ...P, noGrowth: true });
  const vegOnly = only("flower"), flowerOnly = only("veg");
  const fishRows = L.fishing, cb = L.cooking?.chain.best, co = L.cooking?.buyOnly;
  const meanOf = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : NaN);
  const spread = (s) => (s && Number.isFinite(s.mean) && s.mean > 0 ? (s.p90 - s.p10) / s.mean : NaN);
  const vals = {
    fish: { item: lifeSpan(fishEff), avg: meanOf(sceneEff), avgNote: "各场景期望", daily: meanOf(fishRows.map((s) => s.net)), dailyNote: `${fishRows.length} 个场景平均`, spread: meanOf(fishRows.map((s) => spread(s.sim))) },
    veg: { item: lifeSpan(itemsOf("veg")), avg: lifeSpan(itemsOf("veg"))?.mean, avgNote: "蔬菜平均", daily: vegOnly.best?.daily, dailyNote: vegOnly.best ? `只种蔬菜、不做菜：${vegOnly.best.a ? `在线 ${vegOnly.best.a.name}，` : ""}过夜 ${vegOnly.best.b.name}` : "", spread: spread(vegOnly.sim) },
    flower: { item: lifeSpan(itemsOf("flower")), avg: lifeSpan(itemsOf("flower"))?.mean, avgNote: "花平均", daily: flowerOnly.best?.daily, dailyNote: flowerOnly.best ? `只种花：${flowerOnly.best.a ? `在线 ${flowerOnly.best.a.name}，` : ""}过夜 ${flowerOnly.best.b.name}` : "", spread: spread(flowerOnly.sim) },
    chain: { item: lifeSpan(chainEff), avg: lifeSpan(chainEff)?.mean, avgNote: "含作物或鱼的菜平均", daily: cb?.daily, dailyNote: "种的作物做成菜（含种植）", spread: spread(L.cooking?.chain.sim) },
    buy: { item: lifeSpan(buyEff), avg: lifeSpan(buyEff)?.mean, avgNote: "能全买齐的菜平均", daily: co?.net, dailyNote: co ? `每天能买到的量做完（${Math.round(co.opMin * 10) / 10} 分钟）` : "", spread: 0 },
  };
  const rows = LIFE_BOARD.map((b) => ({ ...b, ...vals[b.key], band: b.band, bandCheck: lifeBandCheck(vals[b.key].item, b.band) }));

  for (const r of rows) {
    const lower = rows.filter((x) => LIFE_TIER[x.tier] < LIFE_TIER[r.tier] && Number.isFinite(x.avg));
    const top = lower.reduce((a, x) => (a && a.avg >= x.avg ? a : x), null);
    r.tierCheck = !Number.isFinite(r.avg) ? { pass: null, text: "没有数据" } : !top ? { pass: true, text: "最低档" }
      : r.avg > top.avg ? { pass: true, text: `通过（高于${top.name} ${Math.round((r.avg / top.avg - 1) * 100)}%）` }
      : { pass: false, text: `低于${top.name}（${top.tier}档）${Math.round((1 - r.avg / top.avg) * 100)}%` };
  }
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));

  const checks = [];
  if (Number.isFinite(cb?.daily) && Number.isFinite(flowerOnly.best?.daily)) {
    const d = cb.daily / flowerOnly.best.daily - 1;
    checks.push({ name: "种食材「追求完成烹饪后赚钱」", want: "种的作物做成菜每天 > 只种花每天", got: `${Math.round(cb.daily)} 对 ${Math.round(flowerOnly.best.daily)}`, pass: d > 0, text: d > 0 ? `通过（高 ${Math.round(d * 100)}%）` : `低于只种花 ${Math.round(-d * 100)}%` });
  }
  if (Number.isFinite(co?.net) && Number.isFinite(cb?.daily) && cb.daily > 0) {
    const r = co.net / cb.daily;
    checks.push({ name: "购买食材烹饪「每日限量」", want: "买料做菜每天 < 整条链每天", got: `${Math.round(co.net)} 对 ${Math.round(cb.daily)}（${Math.round(r * 100)}%）`, pass: r < 1, text: r < 1 ? `通过（占整条链 ${Math.round(r * 100)}%）` : `高于整条链 ${Math.round((r - 1) * 100)}%` });
  }
  return { rows, byKey, checks };
}


function lifeSummaryCompute(FR, PR, get, CR = null) {
  const P = lifeParams(get);
  const fishing = lifeFishing(FR, P), planting = lifePlanting(PR, P), gathering = lifeGathering(P);
  const cooking = CR ? lifeCooking(CR, PR, P) : null, cb = cooking?.chain.best, co = cooking?.buyOnly;
  const det = (v) => ({ mean: v, p10: v, p50: v, p90: v, min: v, max: v });
  const full = (FR.P.base ?? 133.33) * P.minutes; // 60 分钟全部按基准收益效率操作的上限
  const rows = [
    ...fishing.map((s) => ({ key: `fish-${s.key}`, name: `钓鱼 · ${s.name}`, net: s.net, sim: s.sim, opMin: s.opMin, idleMin: s.idleMin, limit: s.baitLimited ? `普通鱼饵每天限购 ${P.baitCap} 个，约 ${Math.round(s.opMin)} 分钟用完` : "时间" })),
    planting.best && { key: "plant", name: "种植", net: planting.best.daily, sim: planting.sim, opMin: planting.best.opMin, idleMin: P.minutes - planting.best.opMin, limit: `${P.boxes} 格与生长时长` },
    cb && { key: "cook-chain", name: "烹饪 · 种的作物做成菜", net: cb.daily, sim: cooking.chain.sim, opMin: cb.opMin, idleMin: P.minutes - cb.opMin, limit: `含种植，比只种多 ${Math.round(cb.daily - (planting.best?.daily ?? 0))}；做菜卡在${cb.ck?.bind ? `${cb.ck.bind}${cb.ck.bind === "时间" ? "" : "限购"}` : "没有能做的菜"}` },
    co && { key: "cook-buy", name: "烹饪 · 只买材料做菜", net: co.net, sim: det(co.net), opMin: co.opMin, idleMin: P.minutes - co.opMin, limit: co.bind ? `${co.bind}${co.bind === "时间" ? "" : "每天限购"}` : "每天买不到材料" },
    { key: "gather", name: "采集（草案价）", net: gathering.net, sim: gathering.sim, opMin: gathering.opMin, idleMin: gathering.idleMin, limit: gathering.scaled ? "时间" : "每日次数上限" },
  ].filter(Boolean).map((r) => ({ ...r, perOpMin: r.opMin > 0 ? r.net / r.opMin : NaN, perMin: r.net / P.minutes, ofFull: r.net / full }));
  const out = { P, full, fishing, planting, gathering, cooking, rows };
  out.position = lifePositioning(out, FR, PR, CR);
  return out;
}



function lifeMaximize(c, constraints) {
  const n = c.length, cs = constraints.filter(r => r.b !== Infinity), m = cs.length, end = n + m;
  if (c.some(v => !Number.isFinite(v)) || cs.some(r => !Number.isFinite(r.b) || r.b < 0 || r.a.length !== n || r.a.some(v => !Number.isFinite(v)))) throw new Error('生活模型缺少有效输入');
  const tab = cs.map((r, i) => [...r.a, ...Array.from({length:m}, (_, j) => +(i === j)), r.b]);
  tab.push([...c.map(v => -v), ...Array(m + 1).fill(0)]);
  const basis = cs.map((_, i) => n + i), eps = 1e-9;
  for (let step = 0; step < 20000; step++) {
    const col = tab[m].findIndex((v, j) => j < end && v < -eps);
    if (col < 0) {
      const x = Array(n).fill(0);
      basis.forEach((j, i) => { if (j < n) x[j] = Math.max(0, tab[i][end]); });
      for (const r of cs) if (r.a.reduce((s, v, j) => s + v * x[j], 0) > r.b + 1e-6 * Math.max(1, r.b)) throw new Error('生活模型约束复核失败');
      return {x, value:c.reduce((s, v, j) => s + v * x[j], 0)};
    }
    let row = -1, ratio = Infinity;
    for (let i = 0; i < m; i++) if (tab[i][col] > eps) {
      const q = tab[i][end] / tab[i][col];
      if (q < ratio - eps || (Math.abs(q - ratio) <= eps && (row < 0 || basis[i] < basis[row]))) { row = i; ratio = q; }
    }
    if (row < 0) throw new Error('生活模型缺少产能上限');
    const pivot = tab[row][col];
    for (let j = 0; j <= end; j++) tab[row][j] /= pivot;
    for (let i = 0; i <= m; i++) if (i !== row) {
      const mult = tab[i][col];
      if (Math.abs(mult) < 1e-14) continue;
      for (let j = 0; j <= end; j++) tab[i][j] -= mult * tab[row][j];
    }
    basis[row] = col;
  }
  throw new Error('生活模型未收敛');
}

const lifeRange = xs => {
  xs = xs.filter(Number.isFinite);
  return xs.length ? {min:Math.min(...xs), max:Math.max(...xs)} : null;
};
const lifePositive = v => Number.isFinite(v) && v > 0;
const lifeDailyStock = (CR, p) => CR?.kitchen?.dailyBuy ? Number(CR.kitchen.dailyBuy[p.m.id] ?? 0) : lifeIngredientDaily(p.m).daily;

function lifeOverviewParams(get) {
  return Object.fromEntries(Object.entries(LIFE_DEFAULTS).map(([k, d]) => {
    const v = get(lifeParamCell(k));
    return [k, v !== '' && v != null && lifeValueValid(lifeParamCell(k), Number(v)) ? Number(v) : d];
  }));
}

function lifeProductionOptions(PR, P, group) {
  return (PR.items || []).filter(it => it.group === group).flatMap(it => {
    const normal = it.lo || {net:it.profit, opMin:PR.opMin, mut:0, growAct:it.growMin};
    const music = it.hi || {net:it.expProfit, opMin:it.expOpMin, mut:it.mut, growAct:it.growAct};
    return [normal, music].flatMap((v, i) => {
      const extraMusic = i ? (it.plays || 0) * ((PR.P.musicSessionSec ?? PR.P.musicSec * P.boxes) / P.boxes - (PR.P.musicSec || 0)) / 60 : 0;
      const opMin = v.opMin + extraMusic;
      if (!lifePositive(opMin) || !Number.isFinite(v.net) || !Number.isFinite(v.growAct) || v.growAct < 0 || !it.c.product?.id) return [];
      return [{kind:'plant', it, name:it.c.product.name, id:String(it.c.product.id), seed:String(it.c.plant), net:v.net, opMin,
        normal:1 - (v.mut || 0), grow:v.growAct, land:v.growAct + (PR.P.sowSec + PR.P.harvestSec + PR.P.overheadSec) / 60, music:!!i}];
    });
  });
}

function lifeProductionPlan(PR, CR, P, group, minutes, cooking = false) {
  const plants = lifeProductionOptions(PR, P, group);
  const dishes = cooking ? (CR?.dishes || []).filter(x => x.nCrops > 0 && !x.parts.some(p => p.kind === 'fish') && x.parts.every(p => p.kind !== 'crop' || plants.some(v => v.id === String(p.m.id))) && Number.isFinite(x.realAdd)).map(x => ({kind:'dish', name:x.dish.name, dish:x, net:x.realAdd, opMin:CR.cookSec / 60})) : [];
  const vars = [...plants, ...dishes];
  if (!plants.length) return null;
  const cs = [
    {a:vars.map(v => v.opMin), b:minutes},
    {a:vars.map(v => v.land || 0), b:P.boxes * 1440},
  ];
  for (const seed of new Set(plants.map(v => v.seed))) cs.push({a:vars.map(v => +(v.seed === seed)), b:P.seedCap});
  if (cooking) {
    for (const id of new Set(plants.map(v => v.id))) cs.push({a:vars.map(v => v.kind === 'plant' ? (v.id === id ? -v.normal : 0) : v.dish.parts.filter(p => p.kind === 'crop' && String(p.m.id) === id).reduce((s, p) => s + p.n, 0)), b:0});
    const stock = new Map(dishes.flatMap(v => v.dish.parts.filter(p => p.kind === 'buy').map(p => [String(p.m.id), p])));
    for (const [id, p] of stock) cs.push({a:vars.map(v => v.kind === 'dish' ? v.dish.parts.filter(p => p.kind === 'buy' && String(p.m.id) === id).reduce((s, p) => s + p.n, 0) : 0), b:lifeDailyStock(CR, p)});
  }
  const solved = lifeMaximize(vars.map(v => v.net), cs), selected = vars.map((v, i) => ({...v, n:solved.x[i]})).filter(v => v.n > 1e-7);
  const opMin = selected.reduce((s, v) => s + v.n * v.opMin, 0), land = selected.reduce((s, v) => s + v.n * (v.land || 0), 0);
  const grown = selected.filter(v => v.kind === 'plant'), nPlants = grown.reduce((s, v) => s + v.n, 0);

  const span = nPlants > 0 ? land / Math.min(P.boxes, nPlants) : 0;
  return {net:solved.value, opMin, waitMin:Math.max(0, span - opMin), selected, land,
    plan:grown.map(v => `${v.name}×${Math.round(v.n * 10) / 10}${v.music ? '（奏乐）' : ''}`).join('、')};
}

function lifeBuyPlan(CR, minutes) {
  if (!CR || !lifePositive(CR.cookSec)) return null;
  const ds = CR.dishes.filter(x => x.buyable && Number.isFinite(x.buyProfit));
  if (!ds.length) return {net:0, opMin:0, waitMin:0, selected:[]};
  const cs = [{a:ds.map(() => CR.cookSec / 60), b:minutes}];
  const stock = new Map(ds.flatMap(x => x.parts.map(p => [String(p.m.id), p])));
  for (const [id, p] of stock) cs.push({a:ds.map(x => x.parts.filter(p => String(p.m.id) === id).reduce((s, p) => s + p.n, 0)), b:lifeDailyStock(CR, p)});
  const sol = lifeMaximize(ds.map(x => x.buyProfit), cs), selected = ds.map((dish, i) => ({dish, n:sol.x[i]})).filter(x => x.n > 1e-7);
  return {net:sol.value, opMin:selected.reduce((s, x) => s + x.n * CR.cookSec / 60, 0), waitMin:0, selected};
}

function lifeChainRange(PR, CR, P) {
  const opts = lifeProductionOptions(PR, P, 'veg'), efficiencies = opts.map(v => v.net / v.opMin);
  for (const x of CR.dishes.filter(x => x.nCrops > 0 && !x.parts.some(p => p.kind === 'fish'))) {
    let combos = [{net:x.realAdd, op:CR.cookSec / 60}];
    for (const p of x.parts.filter(p => p.kind === 'crop')) {
      const variants = opts.filter(v => v.id === String(p.m.id) && v.normal > 0);
      combos = combos.flatMap(c => variants.map(v => ({net:c.net + p.n / v.normal * v.net, op:c.op + p.n / v.normal * v.opMin})));
    }
    efficiencies.push(...combos.map(c => c.net / c.op));
  }
  return lifeRange(efficiencies);
}

function lifeOverviewCompute(FR, PR, get, CR) {
  const P = lifeOverviewParams(get), rows = [];
  const add = (key, name, now, cap, range, controls, detail = '') => rows.push({key, name, now, cap, range, controls, detail, eff:now?.opMin > 0 ? now.net / now.opMin : NaN});
  for (const S of Object.values(FR.scenes || {})) {
    const profit = S.e - (FR.normal?.price ?? FR.P.bait), baitCap = P.baitCap > 0 ? P.baitCap : Infinity;
    const one = minutes => { const n = profit > 0 && S.tAvg > 0 ? Math.min(baitCap, minutes * 60 / S.tAvg) : 0; return {net:n * profit, opMin:n * S.tAvg / 60, waitMin:0}; };
    const range = lifeRange(S.fs.filter(f => !f.junk).map(f => FR.fish.find(x => x.id === f.id)?.eff));
    add(`fish-${S.key}`, `钓鱼 · ${S.name}`, one(P.activeMinutes), one(1440), range, 'fish');
  }
  for (const [group, name] of [['veg','种植 · 食材'],['flower','种植 · 花']]) {
    const opts = lifeProductionOptions(PR, P, group);
    add(group, name, lifeProductionPlan(PR, CR, P, group, P.activeMinutes), lifeProductionPlan(PR, CR, P, group, 1440), lifeRange(opts.map(v => v.net / v.opMin)), 'plant');
  }
  if (CR) {
    add('chain', '种植 → 烹饪', lifeProductionPlan(PR, CR, P, 'veg', P.activeMinutes, true), lifeProductionPlan(PR, CR, P, 'veg', 1440, true), lifeChainRange(PR, CR, P), 'chain', '含种植；余料回收');
    add('buy', '买料 → 烹饪', lifeBuyPlan(CR, P.activeMinutes), lifeBuyPlan(CR, 1440), lifeRange(CR.dishes.filter(x => x.buyable).map(x => x.buyEff)), 'cook', CR.kitchen?.supplyPlan ? '画板每日供应' : '现配置每日供应');
  }
  for (const g of LIFE_GATHER) {
    const e = g.drops.reduce((s, d) => s + d.p * d.price, 0), sec = P[g.sec];
    const one = minutes => { const n = Math.min(P[g.n], sec > 0 ? minutes * 60 / sec : Infinity); return {net:n * e, opMin:n * sec / 60, waitMin:0}; };
    add(g.key, `采集 · ${g.name}`, one(P.activeMinutes), one(1440), sec > 0 ? lifeRange(g.drops.map(d => d.price * 60 / sec)) : null, g.key, '草案回收价');
  }
  return {P, rows, flows:lifeTypicalFlows(FR, PR, CR)};
}


function lifeTypicalFlows(FR, PR, CR) {
  const flows = [];
  const crops = new Map((PR.items || []).filter(it => it.group === 'veg').map(it => [String(it.c.product?.id), it]));
  const ds = (CR?.dishes || []).filter(x => x.nCrops > 0 && !x.parts.some(p => p.kind === 'fish') && x.parts.every(p => p.kind !== 'crop' || crops.has(String(p.m.id))) && Number.isFinite(x.price));
  ds.sort((a, b) => +(b.dish.name.includes('薯香')) - +(a.dish.name.includes('薯香')) || a.nCrops - b.nCrops || a.parts.length - b.parts.length || a.dish.id - b.dish.id);
  const x = ds.find(x => x.order?.on) || ds[0];
  if (x) {
    const ps = x.parts.filter(p => p.kind === 'crop'), bs = x.parts.filter(p => p.kind === 'buy');
    const seedCost = ps.reduce((s, p) => s + p.n * crops.get(String(p.m.id)).seed, 0), matCost = bs.reduce((s, p) => s + p.n * p.unit, 0);
    const cropMin = ps.reduce((s, p) => s + p.n * (PR.P.sowSec + PR.P.harvestSec + PR.P.overheadSec) / 60, 0), grow = Math.max(...ps.map(p => crops.get(String(p.m.id)).growMin));
    const order = x.order?.on && Number.isFinite(x.order.plan) ? x.order.plan : null;
    flows.push({key:'grow-cook', title:`自产食材 · ${x.dish.name}`, note:'一份 · 正常收成 · 不奏乐', steps:[
      {title:'买种子', lines:ps.map(p => ({label:`${p.m.name}种子 × ${p.n}`, value:crops.get(String(p.m.id)).seed * p.n})), cost:seedCost},
      {title:'种植 · 收获', operation:cropMin, wait:grow, text:ps.map(p => `${p.m.name} × ${p.n}`).join('、')},
      {title:'买配料 · 烹饪', lines:bs.map(p => ({label:`${p.m.name} × ${p.n}`, value:p.n * p.unit})), cost:matCost, operation:CR.cookSec / 60},
    ], product:x.dish.name, cost:seedCost + matCost, sell:x.price, order});
    if (x.buyable && Number.isFinite(x.buyCost)) flows.push({key:'buy-cook', title:`买齐材料 · ${x.dish.name}`, note:'同一配方 · 一份', steps:[
      {title:'买齐材料', lines:x.parts.map(p => ({label:`${p.m.name} × ${p.n}`, value:p.n * p.shelf})), cost:x.buyCost},
      {title:'烹饪', operation:CR.cookSec / 60, text:`${x.dish.name} × 1`},
    ], product:x.dish.name, cost:x.buyCost, sell:x.price, order});
  }
  const S = Object.values(FR.scenes || {})[0];
  if (S) {
    const candidates = S.fs.filter(f => !f.junk && (S.prob[f.id] || 0) > 0).map(f => ({f, o:FR.orders?.fish.find(o => o.id === f.id)})).filter(v => v.o?.pool);
    candidates.sort((a, b) => S.prob[b.f.id] - S.prob[a.f.id] || a.f.id - b.f.id);
    const v = candidates[0];
    if (v) {
      const f = FR.fish.find(f => f.id === v.f.id), p = S.prob[f.id], n = 1 / p, cost = n * (FR.normal?.price ?? FR.P.bait), side = (S.e - p * f.price) / p;
      flows.push({key:'fish-order', title:`钓鱼接单 · ${f.name}`, note:'普通鱼饵 · 期望值', steps:[
        {title:'买普通鱼饵', cost, text:`约 ${Math.round(n * 10) / 10} 个`},
        {title:`${S.name}钓鱼`, operation:n * S.tAvg / 60, text:`钓到 ${f.name} × 1`},
        {title:'其它渔获回收', income:side, text:'追单时顺带钓到的鱼'},
      ], product:f.name, cost, side, sell:f.price, order:v.o.plan});
    }
  }
  return flows;
}














const FROG_SHOPS = [81, 82, 83];
const FROG_CBT1_LIMIT = 999;

const FROG_PLAN = {
  102101310: { sell: "remove", why: "限购 0，已经买不到；教学作物只卖种子（王晔 11-24）", src: "种植（麦草）", main: "露娜线自种 2 株" },
  102100806: { sell: "remove", why: "限购 0，已经买不到；教学作物只卖种子（王晔 11-24）", src: "种植；邦邦限购 0", main: "金条线自种 2 株" },
  102100706: { sell: "remove", why: "邦邦每日在卖；不是任务商品也不是基础道具", src: "邦邦每日 5、种植", main: "" },
  102100606: { sell: "remove", why: "邦邦每日在卖；不是任务商品也不是基础道具", src: "邦邦每日 5、种植", main: "" },
  102101006: { sell: "remove", why: "邦邦每日在卖；不是任务商品也不是基础道具", src: "邦邦每日 5、种植", main: "金条线试做奖励 2 个" },
  101020001: { sell: "remove", why: "邦邦每日在卖；不是任务商品也不是基础道具", src: "邦邦每日 5（规划 20）", main: "" },
  101020002: { sell: "remove", why: "邦邦每日在卖；任务指定去邦邦买", src: "邦邦每日 5（规划 20）", main: "两条线第 26 步在邦邦买 2 份" },
  101020003: { sell: "remove", why: "邦邦每日在卖；没有任何配方用", src: "邦邦每日 5（规划 20）", main: "" },

  102100306: { sell: "remove", why: "任务不需要；不是任务商品也不是基础道具（用户 11-27 删除，取代 03 §17.3 的保留）", src: "种植；邦邦规划撤出", main: "" },
  105000000: { sell: "remove", why: "任务不需要；不是任务商品也不是基础道具（用户 11-27 删除）", src: "钓鱼；邦邦规划每日 5", main: "" },
  105000007: { sell: "remove", why: "任务不需要；不是任务商品也不是基础道具（用户 11-27 删除）", src: "钓鱼；邦邦规划每日 5", main: "" },
  105000002: { sell: "remove", why: "任务不需要（露娜线试做奖励直接给 2 个）；不是任务商品也不是基础道具（用户 11-27 删除）", src: "钓鱼", main: "露娜线试做奖励 2 个" },

  104010011: { sell: "remove", why: "12-08 下架（CL 293198）；槽位保留，关闭显示和购买", src: "砍树", main: "" },
  104010032: { sell: "remove", why: "12-08 下架（CL 293198）；槽位保留，关闭显示和购买", src: "垃圾桶、冶炼", main: "" },
  10020004: { sell: "keep", limit: FROG_CBT1_LIMIT, why: "偶像玩法消耗礼物，赠送可提升粉丝值。CBT1 终身 999", src: "玩具店（weekly）", main: "",
    rec: { plan: "yes", keepCur: true, cat: "基础道具", group: "其它", why: "可在偶像玩法中赠送消耗，沿用回收价 5 星钱，低于买价 10 星钱" } },
};

const FROG_SELL_TEXT = { keep: "保留", remove: "删除", tbd: "待确认" };

function frogApplyToTag(id, plan, notes) {
  const P = FROG_PLAN[id];
  if (!P) return plan;
  if (P.sell === "remove") { notes.push("小贩蛙不卖"); return plan.filter((s) => !FROG_SHOPS.includes(s.shop)); }
  if (P.sell === "keep" && P.limit != null) {
    return plan.map((s) => FROG_SHOPS.includes(s.shop) ? { ...s, limit: P.limit, daily: false, weekly: false, planned: true } : s);
  }
  if (P.sell === "tbd") notes.push("小贩蛙保留与否待确认");
  return plan;
}

function frogApplyToRec(id, C, it) {
  const R = FROG_PLAN[id]?.rec;
  if (!R) return C;
  const price = R.keepCur ? it.vp : (R.price ?? C.price);
  const order = R.orderShop && price != null ? { coverPlan: price * 6, coverRule: "当日商店类物品：回收价 × 6（4 × 1.5，架构文档 rev 3708）" } : {};
  return { ...C, rec: R.plan, price, why: R.why, ...order, ...(R.cat ? { cat: R.cat } : {}), ...(R.group ? { group: R.group } : {}) };
}

function frogVendorCompute(T, L) {
  const rows = [];
  for (const [sid, it] of Object.entries(T.items || {})) {
    const id = Number(sid);
    for (const s of (it.sale || []).filter((x) => FROG_SHOPS.includes(x.shop))) {
      const P = FROG_PLAN[id] || { sell: "tbd", why: "本页没有决定，需补充", src: "", main: "" };
      const tag = L?.byId?.get(id) || null;
      const planLimit = P.sell === "remove" ? 0 : (P.limit ?? s.limit);
      const tagSlot = tag?.sell?.plan?.find((x) => x.shop === s.shop && x.slot === s.slot);
      const planPrice = P.sell === "remove" ? null : (P.price ?? tagSlot?.price ?? s.price);
      const recPlan = tag?.rec?.plan ?? "na", recCur = it.vp ?? null, recNew = tag?.rec?.price ?? null;
      const warn = [], open = s.open !== false;
      if (P.sell === "remove" && open && s.limit > 0) warn.push("规划下架，现配置还在卖");
      if (P.sell === "keep" && !open) warn.push("规划在卖，现配置槽位已关闭");
      if (P.sell !== "remove" && planLimit > 0 && planPrice != null) {
        if (it.pool?.on) {
          const pay = it.cover ?? (it.vp != null && T.payRate ? it.vp * T.payRate : null), payPlan = tag?.ord?.coverPlan ?? null;
          if (pay != null && pay > planPrice) warn.push(`现配置：买 ${planPrice} 交邻里帮得 ${pay}${it.cover == null ? "（没有覆盖价，按回收价 × 倍率）" : ""}，每件赚 ${pay - planPrice}，限购 ${planLimit}`);
          if (payPlan != null) warn.push(`规划订单价 ${payPlan}（${tag.ord.coverRule}）：买 ${planPrice} 交单每件${payPlan >= planPrice ? `赚 ${payPlan - planPrice}` : `亏 ${planPrice - payPlan}`}`);
        }
        const rv = recNew ?? recCur;
        if (recPlan === "yes" && rv != null && rv >= planPrice) warn.push(`回收 ${rv} ≥ 买价 ${planPrice}，买了直接卖不亏`);
      }
      if (P.sell === "keep" && tag?.rec?.diff) warn.push(tag.rec.diff);
      rows.push({ id, name: it.name, t: it.t, rar: it.rar, shop: s.shop, slot: s.slot, goods: s.goods,
        cur: { limit: s.limit, price: s.price, refresh: s.refresh || "", open }, plan: { sell: P.sell, limit: planLimit, price: planPrice, why: P.why },
        src: P.src, main: P.main, rec: { plan: recPlan, cur: recCur, price: recNew, why: tag?.why || "" }, pool: it.pool || null, cover: it.cover ?? null, tag, warn });
    }
  }
  rows.sort((a, b) => a.shop - b.shop || a.slot - b.slot);
  const count = (k) => rows.filter((r) => r.plan.sell === k).length;
  return { rows, keep: count("keep"), remove: count("remove"), tbd: count("tbd"), warned: rows.filter((r) => r.warn.length) };
}



const FROG_CUR = { Coin: "星钱" };
function frogTabsCompute(tabs, priceOf = () => null) {
  const out = (tabs || []).map((t) => {
    const slots = t.slots.map((s) => ({ ...s, chance: s.pick === "RandomEqual" ? 1 / s.goods.length : 1, goods: s.goods.map((g) => {
      const p = priceOf(g.id), plan = p && p.final > 0 ? p.final : null, cur = FROG_CUR[g.priceId] || g.priceId, warn = [];
      if (plan != null && (plan !== g.price || (p.cur && p.cur !== cur))) warn.push(`方案价 ${plan} ${p.cur || ""}，现配置 ${g.price} ${cur}`);
      if (g.vp != null && g.vp >= g.price) warn.push(`回收 ${g.vp} ≥ 买价 ${g.price}`);
      return { ...g, cur, plan, warn };
    }) }));
    const open = slots.filter((s) => s.open), goods = open.flatMap((s) => s.goods), prices = goods.map((g) => g.price);
    return { ...t, slots, openSlots: open.length, closed: slots.filter((s) => !s.open), goods, min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null };
  });
  const all = out.flatMap((t) => t.goods);
  const ids = all.map((g) => g.id);
  return { tabs: out, warned: all.filter((g) => g.warn.length), dup: [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))] };
}














const NB_ORDER_RULE = { payRate: 1.5, shopMult: 6, buyLimit: 2.5, docRev: 3716 };
const SHOP_CATS = new Set(["购买食材", "种子", "花种"]);


const NB_STORY_ERRANDS = [
  { id: 2010, title: "好朋友，赶紧和好吧·一", route: "松果 → 邦邦",
    itemId: 102101000, item: "奶油莴笋种子", quantity: 3, unitPay: 60, oldUnitPay: 3,
    buySec: 10, travelSec: 16, deliverSec: 19 },
];


const NB_WEEKLY_STORY = [
  [2001, "给一仔的谢礼·一", [["麦草", 45, 1]]],
  [2002, "给一仔的谢礼·二", [["奶油莴笋", 50, 1], ["土豆", 45, 1]]],
  [2003, "给一仔的谢礼·三", [["玉米", 55, 1], ["胡萝卜", 50, 1]]],
  [2004, "酸涩风味·一", [["白色雏菊花束", 90, 1]]],
  [2005, "酸涩风味·二", [["黄色百合花束", 105, 1]]],
  [2006, "酸涩风味·三", [["红色玫瑰花束", 95, 1]]],
  [2007, "要美丽也要美味·一", [["沙丁鱼", 80, 1]]],
  [2008, "要美丽也要美味·二", [["河鲈", 100, 1], ["白条", 80, 1]]],
  [2009, "要美丽也要美味·三", [["猫草鱼汤", 300, 1]]],
  ...NB_STORY_ERRANDS.map((r) => [r.id, r.title, [[r.item, r.unitPay, r.quantity]], r.oldUnitPay * r.quantity]),
  [2011, "好朋友，赶紧和好吧·二", [["鲱鱼", 135, 1]]],
  [2012, "好朋友，赶紧和好吧·三", [["莓果花园派对", 120, 1]]],
  [2013, "呼噜噜毛，吓不着·一", [["猫草鱼汤", 300, 1]]],
  [2014, "呼噜噜毛，吓不着·二", [["咪咪小鱼杯", 145, 1]]],
  [2015, "呼噜噜毛，吓不着·三", [["咪咪小鱼杯", 145, 1], ["猫草鱼汤", 300, 1]]],
  [2016, "风水宝地·一", [["草金鱼", 125, 3]]],
  [2017, "风水宝地·二", [["小丑鱼", 145, 1], ["斗鱼", 395, 1]]],
  [2018, "风水宝地·三", [["河豚", 530, 1], ["章鱼", 505, 1]]],
  [2019, "追光者·一", [["粉色玫瑰花束", 95, 1], ["白色玫瑰花束", 95, 1]]],
  [2020, "追光者·二", [["缤纷鲜果披萨", 100, 1]]],
  [2021, "要好好吃饭哦·一", [["玉米", 55, 1], ["胡萝卜", 50, 1]]],
  [2022, "要好好吃饭哦·二", [["金色大地炖菜", 165, 1]]],
  [2023, "热心市民的感谢", [["仰望星空", 190, 1]]],
  [2024, "市民的“感谢”", [["玉米", 55, 1], ["胡萝卜", 50, 1], ["奶油莴笋", 50, 1]]],
  [2025, "附赠一天好心情", [["黄色雏菊花束", 90, 1]]],
  [2026, "演出前的准备", [["酸甜虫虫杯", 120, 1]]],
  [2027, "商业妙计", [["草金鱼", 125, 3]]],
  [2028, "饿、饿……", [["粒粒吐司", 95, 1]]],
  [2029, "传说中的食材", [["河豚", 530, 1]]],
  [2030, "魔法来自？", [["白色雏菊花束", 90, 1], ["黄色雏菊花束", 90, 1]]],
  [2031, "工作、工作……", [["胡萝卜", 50, 3]]],
  [2032, "明亮、明亮……", [["胡萝卜", 50, 3]]],
];

function nbWeeklyStoryComparison() {
  return NB_WEEKLY_STORY.map(([id, title, items, before]) => {
    const pay = items.reduce((sum, [, price, count]) => sum + price * count, 0);
    return { id, title, items, before: before ?? pay, pay, delta: pay - (before ?? pay) };
  });
}

function nbStoryErrands(plant) {
  return NB_STORY_ERRANDS.map((r) => {
    const unitCost = plant?.items?.find((x) => Number(x.c?.seed?.id) === r.itemId)?.seed;
    const cost = Number.isFinite(unitCost) && unitCost >= 0 ? unitCost * r.quantity : null;
    const pay = r.quantity * r.unitPay, net = cost == null ? null : pay - cost;
    const seconds = r.buySec + r.travelSec + r.deliverSec;
    return { ...r, unitCost: cost == null ? null : unitCost, pay, cost, net, seconds,
      eff: net == null || seconds <= 0 ? null : net * 60 / seconds };
  });
}

function nbIncomeComparison(plant, income) {
  const days = [1, 7, 14, 30].flatMap((day) => {
    const p = income.days[day - 1]?.players?.normal;
    if (!p || ![p.min, p.eff, p.pay].every(Number.isFinite) || p.min <= 0) return [];
    const net = p.min * p.eff;
    return [{ day, pay: p.pay, cost: p.pay - net, net, seconds: p.min * 60, eff: p.eff }];
  });
  return [...nbStoryErrands(plant), ...days];
}

function nbIsShopItem(r, frogPlan = {}) {
  return SHOP_CATS.has(r.cat) || !!frogPlan[r.id]?.rec?.orderShop;
}

function nbPay(cover, vp, rate) {
  if (cover != null) return { pay: cover, from: "覆盖价" };
  if (vp == null || !(vp > 0)) return { pay: null, from: "没有回收价", err: true };
  const x = vp * rate;
  return Number.isInteger(Math.round(x * 1e6) / 1e6) ? { pay: Math.round(x), from: `回收价 × ${rate}` } : { pay: null, from: `回收价 × ${rate} = ${Math.round(x * 100) / 100}，不是整数`, err: true };
}

function nbOrderPool(T, L, frogPlan = {}) {
  const R = NB_ORDER_RULE, rows = [];
  for (const r of L?.rows || []) {
    const p = r.ord.pool;
    if (!p) continue;
    const it = T.items?.[r.id] || {};
    const vpCur = r.rec.cur ?? null, vpPlan = r.rec.price ?? vpCur;
    const cur = nbPay(r.ord.cover, vpCur, T.payRate);
    const shop = nbIsShopItem(r, frogPlan);
    let plan, rule, coverPlan = null;
    if (["no", "remove"].includes(r.ord.plan)) { plan = { pay: null, from: "规划移出订单池" }; rule = "移出"; }
    else {
      coverPlan = shop ? (vpPlan != null ? vpPlan * R.shopMult : null) : r.ord.coverPlan;
      rule = shop ? `当日商店类：回收价 × ${R.shopMult}` : (r.ord.coverRule || "回收价 × 1.5");
      plan = coverPlan != null ? { pay: coverPlan, from: "覆盖价" } : nbPay(null, vpPlan, R.payRate);
      if (r.ord.plan === "check") plan = { ...plan, from: `${plan.from}（待核实）` };
    }

    const buys = (r.sell?.plan || []).map((s) => s.price).filter((x) => Number.isFinite(x));
    const buy = buys.length ? Math.min(...buys) : null;
    const warn = [];
    if (cur.err && p.on) warn.push(`现配置生成订单会报错：${cur.from}`);
    if (plan.err) warn.push(`规划倍率 ${R.payRate} 下会报错：${plan.from}，须配覆盖价`);
    if (buy != null && plan.pay != null && plan.pay > buy * R.buyLimit + 1e-9) warn.push(`店里 ${buy} 买来交单得 ${plan.pay}，超过买价 × ${R.buyLimit}${r.ord.fee > 0 ? `（含跑腿费 ${r.ord.fee}；用户 2026-12-23：鱼可以超过）` : ""}`);
    rows.push({ id: r.id, name: r.name, rar: r.rar, cat: r.cat, group: r.group, level: p.level, on: p.on, shop,
      vpCur, vpPlan, coverCur: r.ord.cover, cur, rule, coverPlan, plan, buy, warn, flowerOffer: r.sell?.plan?.find((s) => s.rotation),
      change: cur.pay !== plan.pay });
  }
  rows.sort((a, b) => (a.level ?? 99) - (b.level ?? 99) || a.id - b.id);
  const on = rows.filter((x) => x.on);
  return { rows, rule: R, payRateCur: T.payRate, changed: rows.filter((x) => x.change).length, warned: rows.filter((x) => x.warn.length).length,
    errCur: on.filter((x) => x.cur.err).length, onCount: on.length };
}






const LIFE_TAG_NPC = { 生活超市: "邦邦", 园艺商店: "松果", 商贩: "小贩蛙", 钓具店: "来财", 神秘商店: "女蛙" };
const LIFE_BANGBANG = { shop: 41, crops: [102100606, 102100706, 102101006], fish: [105000007, 105000000], drop: [102100306], pending: [102100906],
  cropLimit: 5, fishLimit: 5, foodLimit: 20, toolLimit: 1 };
const LIFE_PROCESS_PRICE = {
  104020001: 45, 104020002: 45, 104020003: 50, 104020004: 40, 104020005: 55, 104020006: 135, 104020007: 25, 104020008: 45,
  104020009: 85, 104020010: 215, 104020011: 50, 104020012: 225,
  100020009: 145, 100020010: 150, 100020011: 155, 100020012: 710, 100020013: 740, 100020014: 745, 100020015: 1415, 100020016: 1475, 100020017: 1485,
};
const TEACH_CROPS = [102100806, 102101310]; // 胡萝卜、麦草：种植教学材料，只卖种子（王晔 11-24）
const r5 = (x) => (Number.isFinite(x) ? Math.max(5, Math.round(x / 5) * 5) : null);
const npcOf = (T, shop) => { const g = T.shopGroups?.[shop] || T.shops?.[shop]?.name || String(shop); return LIFE_TAG_NPC[g] || g; };
const limitText = (s) => s.rotation ? `${s.rotation} · 限 ${s.limit} 次 · ${s.price} 星钱` : (s.daily ? `每日 ${s.limit}` : s.weekly ? `每周 ${s.limit}` : `终身 ${s.limit}`);
const nbK = (x) => String(Math.round(x * 100) / 100);
function lifeTagClassify(id, it, x) {
  const mult = x.mult ?? 1.5;
  const n = it.name || "", s = String(id), t = it.t, flower = s.startsWith("1022");
  const P = (cat, group, rec, ord, extra = {}) => ({ cat, group, rec, ord, ...extra });
  if (t === "Item_Plant") {
    if (n.includes("种植箱")) return P("种植箱", "种植", "no", "no", { why: "用户 11-23「种植箱设定成不可回收」" });
    if (n.includes("种子") && n.startsWith("巨型")) return P("巨型种子", "种植", "no", "no", { why: "变异产物，只用来种出巨型作物" });
    if (n.includes("种子") && x.seed?.group === "closed") return P("种子", "种植", "later", "no", { why: "未开放作物的种子：CBT1 不售，开放后再配" });
    if (n.includes("种子")) return P(flower ? "花种" : "种子", "种植", n.includes("神秘") ? "tbd" : "yes", "no", { why: "一级原料：回收价 = 买价 ÷ 4 向下取整、最少 1；店里买来就能交，不进订单", price: x.seed?.seedRecycle });
    if (n.includes("植株")) return P("植株", "种植", "no", "no", { why: "种植中间态；回收后可重种刷变异（05 R8 待核实）" });
    if (n.includes("花束")) return P("花束", "种植", "yes", "yes", { cover: "mult", price: x.plant?.price });
    if (n.startsWith("巨型")) return P("巨型作物", "种植", "check", "check", { cover: "mult", price: x.plant?.price, why: "等「回收后重种刷变异」核实（05 R8、Q11）" });
    if (x.drop) return P("收获掉落道具", "种植", "no", "no", { why: "GardenerPlant.DropPropId，收获表现用，不进背包" });
    if (s.startsWith("1029")) return P("测试店物品", "其它", "na", "no", { why: "只在测试店 27 卖" });
    if (id === 102101306) return P("作物", "种植", "yes", "no", { why: "小麦种子收获的是麦草，小麦没有来源；订单用麦草（用户 2026-12-07）" });
    if (x.plant && x.plant.group !== "closed") return P("作物", "种植", "yes", "yes", { cover: "mult", price: x.plant.price, why: TEACH_CROPS.includes(id) ? "教学作物，只卖种子；订单鼓励自种" : "" });
    return P("作物", "种植", "later", "no", { why: "未开放：CBT1 种子不售" });
  }
  if (t === "Item_Fish") {
    if (s.startsWith("1051")) return P("鱼饵", "钓鱼", "no", "no", { why: "D-201 用户确认不可回收" });
    return P("鱼", "钓鱼", "yes", "yes", { cover: "mult", price: x.fish?.price });
  }
  if (t === "Item_Recycle") return P("钓鱼垃圾", "钓鱼", "yes", "no", { price: 1, why: "钓鱼页定 1 星钱；进订单会塞出低价单" });
  if (t === "Item_Food") {
    if (s.startsWith("10101") || n === "平底锅") return P("厨具", "烹饪", "no", "no", { why: "用户 11-23 厨具不设回收价" });
    if (s.startsWith("10102")) return P("购买食材", "烹饪", "yes", "no", { price: x.ing?.recycle, why: "一级原料：回收价 = 买价 ÷ 4；店里买来就能交，不进订单" });
    if (s.startsWith("10103")) {
      const d = x.dish;
      if (!d) return P("饮品", "其它", "tbd", "no", { why: "可食用饮品，产出途径未取证" });
      return P(d.buyOnly ? "菜（纯买料）" : "菜", "烹饪", "yes", "yes", { cover: "mult", price: d.price, why: d.buyOnly ? "要先买料再做菜" : "" });
    }
    return P("招待摆件", "其它", "na", "no", { why: "WelcomeAmenity 摆件，不是烹饪产物" });
  }
  if (t === "Item_Gather") {
    if (n.includes("斧")) return P("工具", "采集加工", "no", "no", { why: "工具" });
    if (n === "匠心") return P("匠心", "采集加工", "tbd", "no", { why: "没有任何消耗途径，先问系统策划" });
    const proc = LIFE_PROCESS_PRICE[id] != null;
    return P(proc ? "加工材料" : "采集原料", "采集加工", "yes", "later", { cover: "mult", why: `${proc ? "加工" : "采集"}没有开放，订单先停用，开放后再进（用户 2026-12-07）`, price: proc ? LIFE_PROCESS_PRICE[id] : x.gather,
      coverRule: proc ? "回收价 + 0.5 × 整条链净赚（原料全自采，约等于 × 1.5）" : "回收价 × 1.5" });
  }
  if (t === "Item_Resource") {
    if (/变身药水/.test(n) && LIFE_PROCESS_PRICE[id] != null) return P("自制变身药水", "采集加工", "yes", "no", { price: LIFE_PROCESS_PRICE[id], why: "用户 2026-11-27「邻里帮删除变身药水订单」；店售同款要先处理（85、86 页签，05 Q10）" });
    if (/变身药水/.test(n)) return P("店售变身药水", "其它", "na", "no", { why: "只能买，不是生活产物" });
    return P("非生活物品", "其它", "na", "remove", { why: "不是生活产物，不该在生活订单池" });
  }
  if (t === "Item_Handhelds") return n.includes("鱼竿") ? P("鱼竿", "钓鱼", "no", "no", { why: "工具：限购 1，误卖后买不回来（用户 11-20 外观与功能类口径）" })
    : P("杂货", "其它", "na", "no", { why: "小贩蛙杂货，不是生活产物，本轮不定" });
  if (t === "Item_Building") return n.includes("水族箱") ? P("水族箱", "钓鱼", "no", "no", { why: "容器：不回收、不进订单" })
    : P("园艺摆件", "其它", "na", "no", { why: "园艺商店卖的摆件，回收归家具口径（05 Q3），本轮不定" });
  return P("其它", "其它", "na", "no", {});
}

function lifeTagsCompute(T, ctx = {}) {
  const PR = ctx.plant, FR = ctx.fish, CR = ctx.cook;
  const plantBy = new Map((PR?.items || []).filter((i) => i.c?.product).map((i) => [i.c.product.id, i]));
  const seedBy = new Map((PR?.items || []).filter((i) => i.c?.seed?.id).map((i) => [i.c.seed.id, i]));
  const fishBy = new Map((FR?.fish || []).map((f) => [f.id, f]));
  const dishBy = new Map((CR?.dishes || []).map((x) => [x.dish.id, x]));
  const ingBy = new Map((CR?.ingredients || []).map((g) => [g.m.id, g]));
  const gatherBy = new Map(LIFE_GATHER.flatMap((g) => g.drops).map((d) => [d.name, d.price]));
  const drops = new Set(T.dropProps || []);
  const B = LIFE_BANGBANG, multOf = ctx.multOf || nbMultOf();
  const rows = [];
  for (const [sid, it] of Object.entries(T.items || {})) {
    const id = Number(sid);
    const mult = multOf(id, 1.5);
    const C = frogApplyToRec(id, lifeTagClassify(id, it, { mult, plant: plantBy.get(id), seed: seedBy.get(id), fish: fishBy.get(id), dish: dishBy.get(id), ing: ingBy.get(id), gather: gatherBy.get(it.name), drop: drops.has(id) }), it);
    const slots = (it.sale || []).filter((s) => s.open !== false).map((s) => ({ ...s, npc: npcOf(T, s.shop), daily: s.refresh === "DailyRefresh", weekly: s.refresh === "WeeklyRefresh" }));
    const cur = slots.filter((s) => s.limit > 0), dead = slots.filter((s) => !(s.limit > 0));
    let plan = cur.map((s) => ({ ...s }));
    const sellNote = [];
    const setBB = (limit) => { const old = plan.find((s) => s.shop === B.shop); plan = plan.filter((s) => s.shop !== B.shop); plan.push({ shop: B.shop, npc: npcOf(T, B.shop), limit, daily: true, planned: true, price: old?.price ?? null }); };
    if (B.crops.includes(id)) setBB(B.cropLimit);
    if (B.fish.includes(id)) setBB(B.fishLimit);
    if (C.cat === "购买食材") setBB(B.foodLimit);
    if (C.cat === "厨具" && cur.some((s) => s.shop === B.shop)) setBB(B.toolLimit);
    if (B.drop.includes(id)) { plan = plan.filter((s) => s.shop !== B.shop); sellNote.push("邦邦规划撤出（用番茄的菜都还要胡萝卜）"); }
    if (B.pending.includes(id)) sellNote.push("邦邦卖南瓜不在规划内，留不留交种植会话确认");
    if (TEACH_CROPS.includes(id)) sellNote.push("教学作物，只卖种子");
    const offer = flowerOffer(id);
    if (offer) {
      plan = plan.filter((s) => s.shop !== offer.shop);
      plan.push({ ...offer, npc: npcOf(T, offer.shop) });
      sellNote.push(`基础色花束 · ${offer.rotation}，上架当天限购 ${offer.limit} 次`);
      const old = cur.find((s) => s.shop === offer.shop);
      if (old && old.price !== offer.price) sellNote.push(`花束售价 ${old.price} → ${offer.price}`);
    }
    plan = frogApplyToTag(id, plan, sellNote);
    plan.sort((a, b) => a.shop - b.shop);
    const key = (s) => `${s.npc}|${s.limit}|${offer ? [s.rotation, s.price].join("/") : ""}|${s.daily ? "d" : s.weekly ? "w" : "l"}`;
    const curKeys = new Set(cur.map(key)), planKeys = new Set(plan.map(key));
    const sellDiff = [...plan.filter((s) => !curKeys.has(key(s))).map((s) => `规划 ${s.npc} ${limitText(s)}`), ...cur.filter((s) => !planKeys.has(key(s))).map((s) => `现配置 ${s.npc} ${limitText(s)}`)];
    const recCur = it.vp != null && it.vp > 0;
    const recDiff = (C.rec === "yes" && !recCur) ? "规划可回收，现配置没有回收价" : (C.rec === "no" && recCur) ? `规划不可回收，现配置回收价 ${it.vp}` : "";
    const recPlanPrice = C.rec === "yes" ? (Number.isFinite(C.price) ? C.price : null) : null;
    const pool = it.pool, payFinal = multOf.pay?.(id) ?? null; // 单件定稿订单价（邻里帮 NB_PAY）
    const fee = C.cover === "mult" ? multOf.fee?.(id) ?? 0 : 0; // 鱼订单跑腿费（每条，邻里帮 NB_FISH_FEE）
    const coverPlan = payFinal ?? C.coverPlan ?? (C.cover === "mult" && Number.isFinite(C.price) ? r5(C.price * mult + fee) : null);
    const ordWarn = [];
    if (pool && it.cover == null) ordWarn.push(pool.on ? `在池、没有覆盖价：按回收价 × ${T.payRate ?? "?"} 结算${it.vp != null ? `（每件 ${it.vp * (T.payRate || 0)}）` : "，生成订单会报错"}` : "停用、没有覆盖价：启用即按倍率结算或报错");
    if (pool && ["no", "remove"].includes(C.ord)) ordWarn.push("规划不进邻里帮，现在在订单池");
    if (pool?.on && C.ord === "later") ordWarn.push("来源没有开放，建议先停用");
    if (pool && ["yes", "later"].includes(C.ord) && coverPlan != null && it.cover != null && it.cover !== coverPlan) ordWarn.push(`覆盖价 现 ${it.cover} → 建议 ${coverPlan}`);
    rows.push({ id, name: it.name, rar: it.rar, cat: C.cat, group: C.group, why: C.why || "",
      sell: { plan, cur, dead, diff: sellDiff, note: sellNote },
      rec: { plan: C.rec, cur: recCur ? it.vp : null, price: recPlanPrice, diff: recDiff },
      ord: { plan: C.ord, pool: pool || null, cover: it.cover ?? null, coverPlan, fee, coverRule: payFinal != null ? "定稿订单价：交单净赚保持不变（用户 2026-12-08）" : C.coverRule || (C.cover === "mult" ? `回收价 × ${nbK(mult)}${fee ? ` + 跑腿费 ${fee}` : ""}` : ""), warn: ordWarn } });
  }
  for (const m of T.poolMissing || []) rows.push({ id: m.id, name: m.name, rar: "", cat: "已删除物品", group: "其它", why: "物品表已删除",
    sell: { plan: [], cur: [], dead: [], diff: [], note: [] }, rec: { plan: "na", cur: null, price: null, diff: "" },
    ord: { plan: "remove", pool: { level: m.level, on: m.on }, cover: m.cover, coverPlan: null, coverRule: "", warn: [`物品表已删除，规划移出订单池${m.cover == null ? "；没有覆盖价，启用即报错" : ""}`] } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const flagged = rows.filter((r) => r.sell.diff.length || r.rec.diff || r.ord.warn.length);
  return { rows, byId, flagged, payRate: T.payRate };
}

const LIFE_TAG_REC_TEXT = { yes: "可回收", no: "不可回收", check: "回收待核实", tbd: "回收待确认", later: "开放后再配", na: "不在本轮" };
const LIFE_TAG_ORD_TEXT = { yes: "可进邻里帮", no: "不进邻里帮", check: "邻里帮待核实", tbd: "邻里帮待确认", later: "开放后再进邻里帮", remove: "移出邻里帮", na: "不在本轮" };
function lifeTagSellText(row) {
  if (!row.sell.plan.length) return "不售";
  return [...new Set(row.sell.plan.map((s) => s.npc))].join("、");
}
function lifeTagText(row) {
  return `${lifeTagSellText(row)}/${LIFE_TAG_REC_TEXT[row.rec.plan] || row.rec.plan}/${LIFE_TAG_ORD_TEXT[row.ord.plan] || row.ord.plan}`;
}



const RECIPE_PLAN = {
  101030037: { shop: 100 }, 101030014: { shop: 100 }, 101030010: { shop: 200 }, 101030041: { shop: 200 }, // 甜心脆脆吐司、小红帽田园杂煮、一仔派对披萨、缤纷鲜果披萨
  101030007: { tool: "平底锅" }, 101030027: { tool: "平底锅" }, // 粒粒吐司、胡萝卜肉饼
  101030004: { tool: "煮锅" }, 101030028: { tool: "煮锅" }, // 金色大地炖菜、猫草鱼汤
  101030006: { tool: "烤箱" }, 101030029: { tool: "烤箱" }, // 仰望星空、莓果花园派对
};
const RECIPE_TOOL = { CookStirFry: "平底锅", CookBoil: "煮锅", CookCrafting: "烤箱" };
const RECIPE_CBT1_COMPANIONS = [100103, 100201, 100204, 100402, 100505]; // 露娜、金条、小笼包、苦呱、香草：CBT1 只投放这 5 只（张可婧 2026-12-06），自定义萌友没有菜谱
const RECIPE_LINE = { 1013502: "首位萌友是金条", 1013503: "首位萌友是露娜" };

function recipeSources(id, cfg) {
  const plan = RECIPE_PLAN[id] || {}, out = [], shop = cfg?.商店 || [], solo = shop.filter((s) => !s.with), gift = shop.filter((s) => s.with);
  const add = (kind, on, text) => out.push({ kind, on, text });
  if (cfg?.萌友好感?.length) {
    const who = (cfg.好感萌友 || []).filter((x) => RECIPE_CBT1_COMPANIONS.includes(Number(x.id)));
    add("aff", true, `萌友好感${who.length ? `（${who.map((x) => `${x.name} ${x.level} 级`).join("、")}）` : ""}`);
  }
  if (cfg?.任务?.length) add("quest", true, `烹饪支线（${cfg.任务.map((l) => RECIPE_LINE[l] || l).join("、")}）`);
  for (const s of solo) add("shop", true, `邦邦卖 ${s.price ?? "—"}${plan.shop && s.price !== plan.shop ? `，规划 ${plan.shop}` : ""}`);
  if (plan.shop && !solo.length) add("shop", false, `邦邦卖 ${plan.shop}`);
  for (const s of gift) add("tool", true, `买${s.with}附带`);
  if (plan.tool && !gift.length) add("tool", false, `买${plan.tool}附带`);
  return out;
}
const recipeSourceText = (list) => list.map((s) => `${s.text}${s.on ? "" : "（未配）"}`).join("、");

const recipeEarly = (id, cfg) => recipeSources(id, cfg).some((s) => s.kind !== "aff");


const recipeCond = (id) => `IsMakerRecipeUnlock(${id})`;













const NB_RARITY_CAP = { N: 3, R: 5, SR: 7, SSR: 10 };
const NB_DISH_CAP = 6, NB_DISH_CAP_CELL = "nb-dishcap";
const NB_LEVEL_ITEMS = {
  1: [101030023, 102100606, 102101310, 102100806, 102101006, 105000007, 105000001], // 松软叼鱼烧、土豆、麦草、胡萝卜、奶油莴笋、沙丁鱼、白条
  2: [101030031, 101030032, 101030033, 101030007, 101030037, 101030029, 101030041, 105000000, 105000006, 105000008, 102100706, 102100306], // 春日咩咩、甜心蜗居、爪爪脆骨杯、粒粒吐司、甜心脆脆吐司、莓果花园派对、缤纷鲜果披萨、河鲈、鲣鱼、海鳗、玉米、番茄
  3: [101030036, 101030001, 101030034, 101030030, 101030004, 102200205, 102200405, 105000002, 105000003], // 酸甜虫虫杯、汪汪薯香堡、咪咪小鱼杯、一口骨酥酥、金色大地炖菜、白色雏菊、黄色雏菊、草金鱼、鳑鲏
  4: [101030039, 101030040, 101030006, 101030014, 102201104, 102201204, 102201304, 105000009, 105000010], // 青青蔬菜堡、焦香虫虫堡、仰望星空、小红帽田园杂煮、白色百合、黄色百合、绿色百合、鲱鱼、小丑鱼
  5: [101030027, 101030038, 101030010, 102202104, 102202304, 102202404, 105000012, 105000011], // 胡萝卜肉饼、喵喵鲜香堡、一仔派对披萨、红色玫瑰、粉色玫瑰、白色玫瑰、比目鱼、带鱼
  6: [101030035, 101030028, 102200105, 102200505, 102201404, 102201504, 105000004, 105000005], // 斑斓花花杯、猫草鱼汤、粉色雏菊、蓝色雏菊、粉色百合、蓝色百合、斗鱼、河豚
  7: [102202204, 102202504, 102101007, 102100807, 102100607, 102100707, 102100307, 105000013, 105000014], // 黄色玫瑰、紫色玫瑰、巨型奶油莴笋、巨型胡萝卜、巨型土豆、巨型玉米、巨型番茄、章鱼、海马
  8: [102200305, 102201704, 102202604, 105010001, 105010000], // 紫色雏菊、橙色虎斑百合、黑色玫瑰、银龙鱼、黄金锦鲤
  9: [102201604, 105000015, 105010002], // 紫色百合、帝王鲑、灯笼鱼
  10: [102201804, 105010003], // 暗红虎斑百合、大白鲨
};
const NB_LEVEL_BY_ID = new Map(Object.entries(NB_LEVEL_ITEMS).flatMap(([level, ids]) => ids.map((id) => [id, Number(level)])));
const nbIsDish = (id) => String(id).startsWith("10103");
const nbLevelOf = (id, dishCap = NB_DISH_CAP) => { const level = NB_LEVEL_BY_ID.get(Number(id)) ?? null; return level != null && nbIsDish(id) ? Math.min(level, dishCap) : level; };

const NB_PLAYS = ["种植", "烹饪", "钓鱼"];
const nbPlayOf = (r) => (r.cat === "鱼" ? "钓鱼" : r.cat === "菜" ? "烹饪" : "种植");

const NB_SOURCE_AT = "2026-12-07";
const NB_WHEAT = 102101306, NB_GIANT_WHEAT = 102101307;
const NB_SMALL = "翻垃圾桶、家园清扫、萌友「管家」，量少";
const NB_SOURCE_NOTE = {
  104010011: "没有采集点，小贩蛙 12-08 已下架", 104010012: "没有来源", 104010021: "没有来源", 104010022: "没有来源", 104010023: "没有来源",
  104010031: NB_SMALL, 104010032: NB_SMALL, 104010033: "变羊薅毛团小概率开出", 104010034: NB_SMALL, 104010035: NB_SMALL, 104010036: NB_SMALL,
  104020006: "没有来源，图纸拿不到", 104020010: "没有来源，图纸拿不到", 104020011: "雏菊花束转换，目前没有用途", 104020012: "紫色雏菊花束转换，目前没有用途",
};
const NB_STATUS_TEXT = { in: "建议进池", later: "来源开放后再进", no: "不进" };
const NB_CHANGES = ["停用", "启用", "新增", "改难度", "改条件"];
const NB_ACTIONS = [...NB_CHANGES, "保留", "保持停用", "不加"];

function nbSourceOf(r, x = {}) {
  const later = (source, why) => ({ status: "later", source, why });
  if (r.cat === "自制变身药水") return { status: "no", source: "加工未开放，自制不了", why: "用户 2026-11-27：「邻里帮删除变身药水订单」" };
  if (r.cat === "采集原料") return later(NB_SOURCE_NOTE[r.id] || "采集没有开放", "用户 2026-11-27：采集玩法不上线；一次最多要好几个，靠零散掉落凑不齐");
  if (r.cat === "加工材料") return later(NB_SOURCE_NOTE[r.id] || "图纸拿不到，只有萌友「管家」少量产出", "用户 2026-11-27：加工玩法不上线");
  if (r.cat === "鱼") return x.fish ? { status: "in", source: "钓鱼", why: "" } : later("出现权重为 0，钓不到", "开放后再进");
  if (r.cat.startsWith("菜")) {
    const from = recipeSources(r.id, x.recipe);
    return from.length ? { status: "in", source: `菜谱：${recipeSourceText(from)}`, why: from.some((s) => s.on) ? "学会菜谱后才会抽到" : "学会菜谱后才会抽到；菜谱途径还没配，配好前不会有人抽到" } : later("学不到菜谱", "菜谱有来源后再开");
  }
  if (r.id === NB_WHEAT) return { status: "no", source: "没有来源", why: "小麦种子收获的是麦草，订单用麦草" };
  const p = x.plant;
  if (r.cat === "巨型作物") {
    if (p?.base?.group !== "veg" || !(p.mut > 0)) return later("对应作物的种子没有在售，或不会变异", "开放后再进");
    if (r.id === NB_GIANT_WHEAT) return later("播种时 1% 变异", "等实机核实「收回成熟植株再种、重新判定变异」后再加");
    return { status: "in", source: "播种时 1% 变异，奏乐可提高", why: "保留现状；「收回成熟植株再种、重新判定变异」待实机核实" };
  }
  if (p?.flowerOffer) return { status: "in", source: `自己种或园艺商店购买（${p.flowerOffer.rotation}）`, why: "" };
  if (p?.group === "veg" || p?.group === "flower") return { status: "in", source: "种子在售，自己种", why: "" };
  if (p?.group === "hybrid") return { status: "in", source: `自己杂交，平均要 ${Math.round(p.N)} 对·天`, why: "" };
  return later("种子没有在售", "开放后再进");
}










const NB_COND_AT = "2026-12-13";
const NB_ROD = "HasObtainedItem(10030002)||HasObtainedItem(10030004)||HasObtainedItem(10030005)||HasObtainedItem(10030006)"; // 有过鱼竿，沿用每日任务 1014
const NB_PLANTER = 102000102; // 轻奢种植箱，只在松果 Shop 54 卖
const NB_LV15 = "CitizenLv()>=15"; // 用户 12-13 Q1「用市民等级」：充分活跃玩家第 4 天到 Lv15，玩得慢的简单期跟着变长
const NB_LV7 = "CitizenLv()>=7"; // 规划第 2 天开始时到 Lv7（第 1 天是 Lv1～6）
const NB_SEA_COND = `(${NB_ROD})&&${NB_LV7}`; // 港口的鱼：有鱼竿且到第 2 天
const NB_FARM_LINE = "QuestIsLineFinish(1013502)||QuestIsLineFinish(1013503)"; // 完成烹饪种植支线（金条版或露娜版），沿用模块「萌友需求-饱腹」的写法
const NB_FARM_LV15 = `(${NB_FARM_LINE})&&${NB_LV15}`; // 慢的种植物品：完成支线且到第 4 天
const nbDishCond = (id) => `${recipeCond(id)}&&(${NB_FARM_LINE})`; // 菜：学会并试成，且完成支线







const NB_FIXED_AT = "2026-12-24";
const NB_LT15 = "CitizenLv()<15", NB_GE7 = "CitizenLv()>=7", NB_GE15 = "CitizenLv()>=15";
const NB_FIXED_FISH = [
  [1036, 105000001, 1, NB_LT15, "小满", "上货好累，想吃白条补补喵~"], [1037, 105000007, 1, NB_LT15, "沃尔特", "牌局下酒菜，就认沙丁鱼！"], [1038, 105000006, 1, NB_LT15, "某市民", "今晚吊高汤，就差一条鲣鱼！"],
  [1039, 105000000, 1, NB_LT15, "某市民", "想吃清蒸河鲈，想了好久啦~"], [1040, 105000008, 1, NB_LT15, "某市民", "呜呜……好想吃烤海鳗……"], // 白条、沙丁鱼、鲣鱼、河鲈、海鳗：市民 15 级前
  [1041, 105000002, 1, NB_GE7, "克莱恩", "店里鱼缸缺草金鱼，客人爱看！"], [1042, 105000003, 1, NB_GE7, "摩卡", "吧台的小鱼缸，想添一尾鳑鲏~"], [1043, 105000009, 1, NB_GE7, "嘎嘎酷", "写歌卡壳，想吃鲱鱼提提神嘎~"],
  [1044, 105000012, 1, "CitizenLv()>=8", "嘟嘟", "听说吃比目鱼皮肤好，来一条~"], // 草金鱼、鳑鲏、鲱鱼、比目鱼：市民 7（比目鱼 8）级起一直有
  [1045, 105000010, 1, NB_GE15, "某市民", "新买的鱼缸，就等小丑鱼入住~"], [1046, 105000011, 1, NB_GE15, "某市民", "馋红烧带鱼了，麻烦快一点！"], [1047, 105000004, 1, NB_GE15, "小满", "想养一尾斗鱼，保证只看不吃喵~"],
  [1048, 105000005, 1, NB_GE15, "沃尔特", "恩怨局的彩头，就定河豚了！"], // 小丑鱼、带鱼、斗鱼、河豚：市民 15 级起，接替前 5 种
].map(([order, id, n, cond, who, desc]) => ({ order, id, n, cond, who, desc }));
const NB_FIXED_IDS = new Set(NB_FIXED_FISH.map((x) => x.id));

const NB_RESIDENT_ROWS = [{ day: 0, rows: 9 }, { day: 1, rows: 11 }];
const NB_FIXED_COND = "FALSE"; // 这 13 种鱼在随机池里的刷出条件
const NB_QUICK_CROP = new Set([102100606, 102101310, 102100806, 102101006]); // 土豆、麦草 15 分钟，胡萝卜、奶油莴笋 30 分钟
const NB_LATE_FARM = new Set([102100706, 102100306, // 玉米（1 小时）、番茄（2 小时）
  102200205, 102200405, 102201104, 102201204, 102201304, 102202104, 102202304, 102202404, 102200105, 102200505, 102201404, 102201504]); // 产品等级 3～6 的花（6～12 小时或只能育种）
const nbIsFarm = (id) => /^102[12]/.test(String(id)); // 作物、巨型作物 1021…，花 1022…
function nbPlanCond(id, cat) {
  id = Number(id);
  if (String(id).startsWith("10103")) return { plan: nbDishCond(id), why: "完成烹饪种植支线（规划第 2 天），且学会并试成这道菜后才派" };
  if (NB_FIXED_IDS.has(id)) { const xs = NB_FIXED_FISH.filter((x) => x.id === id); // 16 号 v4 里这 13 种鱼的鱼竿、市民等级条件由固定订单的解锁条件取代
    return { plan: NB_FIXED_COND, why: `不进随机池，改由固定鱼订单派发：${xs.map((x) => `订单 ${x.order} 要 ${x.n} 条`).join("、")}（用户 ${NB_FIXED_AT}）` }; }
  if (NB_QUICK_CROP.has(id)) return { plan: NB_FARM_LINE, why: "完成烹饪种植支线（规划第 2 天）后才派：15～30 分钟能收" };
  if (NB_LATE_FARM.has(id)) return { plan: NB_FARM_LV15, why: "完成烹饪种植支线且 Lv15（规划第 4 天）起才派：要等 1～12 小时或只能育种" };
  if (nbIsFarm(id)) return { plan: NB_FARM_LINE, why: "完成烹饪种植支线后才派；产品等级 7 以上，Lv18（规划第 5 天）起才进池" };
  return { plan: null, why: "" }; // 产品等级 7 以上的鱼（Lv18 起）与停用物品：不改
}
const nbNorm = (s) => String(s).replace(/\s/g, "").replace(/^true$/i, "TRUE").replace(/^false$/i, "FALSE");
const nbCondOf = (id, cat, cur) => { const { plan, why } = cat ? nbPlanCond(id, cat) : { plan: null, why: "" }; return { plan, why, cur: cur ?? null, diff: plan != null && cur != null && nbNorm(cur) !== nbNorm(plan) }; };

function nbCandidates(L, ctx = {}) {
  const plantBy = new Map((ctx.plant?.items || []).filter((i) => i.c?.product).map((i) => [i.c.product.id, i]));
  const fishBy = new Map((ctx.fish?.orders?.fish || []).map((f) => [f.id, f]));
  const rows = [], dishCap = ctx.dishCap ?? NB_DISH_CAP;
  for (const r of L?.rows || []) {
    const cand = ["作物", "巨型作物", "花束", "鱼", "菜", "菜（纯买料）", "采集原料", "加工材料", "自制变身药水"].includes(r.cat);
    if (!cand && !r.ord.pool) continue;
    const plant = plantBy.get(r.id), opened = r.cat !== "作物" || r.id === NB_WHEAT || plant?.group === "veg" || r.ord.pool;
    if (!opened) continue; // 没开放、也不在订单池的作物（棉花、亚麻等）不列，与资源标记「未开放」一致
    const S = cand ? nbSourceOf(r, { plant, fish: fishBy.get(r.id), recipe: ctx.recipes?.[r.id] }) : { status: "no", source: "不是生活产物", why: r.why };
    const pool = r.ord.pool, level = S.status === "in" ? nbLevelOf(r.id, dishCap) : null, dish = r.cat.startsWith("菜");
    const cond = S.status === "in" ? nbCondOf(r.id, dish ? "菜" : r.cat, pool && ctx.pool?.[r.id]?.cond) : nbCondOf(r.id, null);
    const action = S.status === "in" ? (!pool ? "新增" : !pool.on ? "启用" : pool.level !== level ? "改难度" : cond.diff ? "改条件" : "保留") : pool?.on ? "停用" : pool ? "保持停用" : "不加";
    const buys = (plant?.flowerOffer ? r.sell?.plan || [] : r.sell?.cur || []).filter((s) => s.priceId === "Coin" && Number.isFinite(s.price));
    const buy = buys.length ? buys.reduce((a, b) => (b.price < a.price ? b : a)) : null;
    rows.push({ id: r.id, name: r.name, rar: r.rar, cat: dish ? "菜" : r.cat, buyOnly: r.cat === "菜（纯买料）", tag: r, pool, ...S, level, cap: dish && r.rar === "N" ? dishCap : NB_RARITY_CAP[r.rar] ?? null,
      action, change: NB_CHANGES.includes(action), cond, buy, rec: r.rec.price ?? r.rec.cur, cover: r.ord.cover, payPlan: r.ord.coverPlan, byOrder: NB_FIXED_IDS.has(r.id) }); // byOrder：由固定鱼订单派发，不进随机池
  }
  const count = (f) => rows.filter(f).length;
  return { rows, dishCap, inPool: rows.filter((r) => r.status === "in"), noLevel: rows.filter((r) => r.status === "in" && r.level == null), overCap: rows.filter((r) => r.level != null && r.cap != null && r.level > r.cap),
    onNow: count((r) => r.pool?.on), byStatus: Object.fromEntries(Object.keys(NB_STATUS_TEXT).map((k) => [k, count((r) => r.status === k)])),
    byAction: Object.fromEntries(NB_ACTIONS.map((k) => [k, count((r) => r.action === k)])), changed: count((r) => r.change) };
}


















const NB_WEEK_PRIZE = [[6, 5000, 10], [12, 5000, 20], [18, 5000, 30], [24, 5000, 40], [30, 5000, 50]].map(([orders, star, salt]) => ({ orders, star, salt }));

const NB_BOOK = {
  at: "2026-12-07", sheet: "21_资源循环系统",
  slots: [0, 0, 3, 5, 10, 15, 20, 25],                                                     // C114:C121 各槽位解锁的市民等级，0 = 默认开放
  levels: [[0, 0, 1], [3, 0.5, 2], [5, 0.8, 2], [8, 1.3, 2], [13, 2.5, 2], [18, 5, 2], [21, 8, 2], [24, 12, 2], [27, 17, 2], [30, 23, 2]].map(([lv, day, draws], i) => ({ level: i + 1, lv, day, draws })), // C126:E135
  owned: [[0, 90], [2, 75], [4, 60], [6, 50], [8, 40], [10, 30]].map(([done, rate]) => ({ done, rate })),                                                              // F116:G121
  weekCap: 100, weekPlan: 30, orderMin: 2, effLow: 100, effHigh: 300, // 用户 12-07；D-198；架构文档
  weekPrize: NB_WEEK_PRIZE, weekStar: NB_WEEK_PRIZE.reduce((a, x) => a + x.star, 0), weekSalt: NB_WEEK_PRIZE.reduce((a, x) => a + x.salt, 0),
  dayGoal: [150, 250], // 用户 2026-12-08：每分钟净收益从第 1 天 150 成长到第 30 天 250（一般游玩，只算订单，不含周进度奖励）
  saltStar: 40, weekGoal: 37000 / 60, // 1 盐晶石折 40 星钱（ANC-348）；周进度内的目标 = 周进度 25000 + 订单 12000，每周 60 分钟（ANC-424）
};
const NB_N = 10;
const nbFill = (xs) => Array.from({ length: NB_N }, (_, i) => xs[i] ?? 0);

const NB_WEIGHT = [
  [70, 30], [55, 30, 15], [35, 35, 20, 10], [15, 45, 25, 9, 6], [10, 32, 33, 9, 8, 8], [15, 20, 35, 10, 9, 7, 4], [10, 17, 40, 10, 9, 7, 5, 2],
  [8, 12, 25, 14, 14, 14, 9, 3, 1], [6, 10, 23, 15, 15, 14, 11, 3, 2, 1], [5, 8, 20, 16, 16, 15, 11, 4, 3, 2],
].map(nbFill);
const NB_QTY = [
  [4, 2], [4, 2, 1], [5, 2, 1, 2], [5, 2, 1, 2, 2], [5, 2, 1, 2, 2, 1], [5, 2, 2, 2, 2, 1, 1], [5, 2, 2, 2, 2, 1, 1, 1],
  [5, 2, 2, 2, 2, 1, 1, 1, 1], [5, 2, 2, 2, 2, 1, 1, 1, 1, 1], [5, 2, 2, 2, 2, 1, 1, 1, 1, 1],
].map(nbFill);

const NB_MULT = Array(10).fill(2);

const NB_FISH_FEE = 100;

const NB_PAY = new Map([].map(([id, name, pay]) => [id, { name, pay }]));
const nbMultText = (mult = NB_MULT) => mult.reduce((out, m, i) => { const p = out[out.length - 1]; if (p?.m === m) p.to = i + 1; else out.push({ m, from: i + 1, to: i + 1 }); return out; }, [])
  .map((g) => (g.to - g.from === NB_N - 1 ? `所有难度都是 ${g.m}` : `难度 ${g.from === g.to ? g.from : `${g.from}～${g.to}`} 为 ${g.m}`)).join("，"); // 说明文字
const NB_TRIP = 0.5; // 平均每单跑图和交付（分钟），用户 2026-12-08 定；录屏里单次交付约 19 秒，跑图没有实测

const NB_ZONE = [[1, 2], [1, 3], [2, 4], [2, 4], [3, 6], [3, 6], [3, 6], [5, 8], [5, 8], [5, 8]].map(([easy, chase]) => ({ easy, chase }));

const nbWeightCell = (level, d) => `nb-w-${level}-${d}`;
const nbQtyCell = (level, d) => `nb-q-${level}-${d}`;
const nbMultCell = (d) => `nb-m-${d}`;
const NB_TRIP_CELL = "nb-trip";
const NB_LOCK_CELL = "nb-lock"; // 1 = NB_PAY 里的件用定稿订单价；0 = 全部按倍率算
const NB_FISH_FEE_CELL = "nb-fishfee";
const nbPayCell = (id) => `nb-pay-${id}`;
const nbGet = (get) => (key, d) => { const v = get(key); return v !== "" && v != null && neighborValueValid(key, Number(v)) ? Number(v) : d; };
const nbIsFish = (id) => String(id).startsWith("1050"); // 鱼 1050…；鱼饵是 1051…
const nbDishCap = (get) => nbGet(get)(NB_DISH_CAP_CELL, NB_DISH_CAP);


function nbMultOf(get = () => "") {
  const val = nbGet(get), cap = nbDishCap(get);
  const multOf = (id, fallback = 1.5) => { const d = nbLevelOf(id, cap); return d == null ? fallback : val(nbMultCell(d), NB_MULT[d - 1]); };
  multOf.pay = (id) => (NB_PAY.has(id) && val(NB_LOCK_CELL, 1) === 1 ? val(nbPayCell(id), NB_PAY.get(id).pay) : null);
  multOf.fee = (id) => (nbIsFish(id) && nbLevelOf(id, cap) != null ? val(NB_FISH_FEE_CELL, NB_FISH_FEE) : 0);
  return multOf;
}
const isNeighborCell = (key) => /^nb-/.test(String(key));
function neighborParams() {
  const out = [[NB_TRIP_CELL, { v: NB_TRIP, label: "邻里帮 · 平均每单跑图和交付（分钟）" }], [NB_DISH_CAP_CELL, { v: NB_DISH_CAP, label: "邻里帮 · 菜品难度上限" }]];
  out.push([NB_LOCK_CELL, { v: 1, label: "邻里帮 · 用单件定稿订单价（1 = 用，0 = 全部按倍率算）" }], [NB_FISH_FEE_CELL, { v: NB_FISH_FEE, label: "邻里帮 · 鱼订单跑腿费（星钱 / 条）" }]);
  for (const [id, x] of NB_PAY) out.push([nbPayCell(id), { v: x.pay, label: `邻里帮 · ${x.name} · 定稿订单价` }]);
  for (let d = 1; d <= NB_N; d++) out.push([nbMultCell(d), { v: NB_MULT[d - 1], label: `邻里帮 · 难度 ${d} 结算倍率` }]);
  for (let l = 1; l <= NB_N; l++) for (let d = 1; d <= NB_N; d++) {
    out.push([nbWeightCell(l, d), { v: NB_WEIGHT[l - 1][d - 1], label: `邻里帮 · 送货 ${l} 级 · 难度 ${d} 权重` }]);
    out.push([nbQtyCell(l, d), { v: NB_QTY[l - 1][d - 1], label: `邻里帮 · 送货 ${l} 级 · 难度 ${d} 最多数量` }]);
  }
  return out;
}
function neighborValueValid(key, value) {
  if (!Number.isFinite(value) || value < 0) return false;
  if (/^nb-[wq]-/.test(key)) return Number.isSafeInteger(value) && value <= 10000;
  if (key === NB_LOCK_CELL) return value === 0 || value === 1;
  if (key.startsWith("nb-pay-")) return Number.isSafeInteger(value) && value > 0;
  if (key === NB_FISH_FEE_CELL) return Number.isSafeInteger(value) && value <= 10000;
  if (key === NB_DISH_CAP_CELL) return Number.isSafeInteger(value) && value >= 1 && value <= NB_N;
  return key === NB_TRIP_CELL ? value <= 60 : value >= 1 && value <= 10;
}



function nbItemEcon(row, { plant, fish, cook }) {
  const id = row.id, rec = row.rec;
  if (row.cat === "鱼") {
    const f = fish?.orders?.fish.find((x) => x.id === id), S = Object.values(fish?.scenes || {}).find((s) => s.fs.some((x) => x.id === id));
    if (!f || !S) return null;
    const bait = fish.normal?.price ?? fish.P.bait;
    return { make: f.chase.opts.map((o) => ({ t: o.mins, add: o.eff * o.mins - f.plan })), stock: { t: S.tAvg / 60 * rec / S.e, add: -bait * rec / S.e } };
  }
  if (row.cat === "菜") {
    const d = cook?.dishes.find((x) => x.dish.id === id);
    if (!d) return null;
    const one = { t: (d.cropSec + d.fishSec + cook.cookSec) / 60, add: d.cropProfit + d.fishProfit - d.cost };
    return { make: [one], stock: one, chain: d.realAdd + d.cropProfit + d.fishProfit };
  }
  const p = plant?.items.find((x) => x.c?.product?.id === id);
  if (!p) return null;
  if (p.group === "hybrid" || p.group === "giant") {
    const T = p.group === "hybrid" ? p.T : p.chase?.T, side = p.group === "hybrid" ? p.side : p.chase?.side, cost = p.group === "hybrid" ? 0 : p.base?.seed;
    if (!(T > 0)) return null;
    const share = rec / (rec + side);
    return { make: [{ t: T, add: side - cost }], stock: { t: T * share, add: -cost * share } };
  }
  const one = { t: p.mixOpMin, add: -p.seed };
  return { make: [one], stock: one };
}
const nbR5 = (x) => Math.max(5, Math.round(x / 5) * 5);

const nbPayAt = (row, mult, fee = 0) => nbR5(row.rec * mult + fee);

function nbOwnedRate(done, table = NB_BOOK.owned) {
  let rate = 0;
  for (const x of table) if (x.done <= done) rate = x.rate;
  return rate / 100;
}

function nbOwnedAvg(n, table = NB_BOOK.owned) {
  let sum = 0, left = n;
  for (let i = 0; left > 1e-9; i++, left -= 1) sum += nbOwnedRate(i, table) * Math.min(1, left);
  return n > 0 ? sum / n : 0;
}


function nbOrderSet(groups, draws) {
  const total = groups.reduce((a, g) => a + g.w, 0);
  return (test) => {
    let p = 0, pay = 0, t = 0, net = 0;
    for (const g of groups) for (const it of g.items) {
      if (!test(g, it)) continue;
      const q = g.w / total / g.items.length;
      p += q; pay += q * g.k * it.pay; t += q * g.k * it.t; net += q * g.k * it.net;
    }
    const m = draws * p ** (draws - 1);
    return { p: p ** draws, one: p, pay: m * pay, t: m * t, net: m * net };
  };
}

function nbShares(groups, draws, zone) {
  const total = groups.reduce((a, g) => a + g.w, 0), high = groups.filter((g) => g.d >= zone.chase).reduce((a, g) => a + g.w, 0);
  return Object.fromEntries(NB_PLAYS.map((k) => {
    const sum = (gs) => gs.reduce((a, g) => a + g.w * g.items.filter((r) => r.play === k).length / g.items.length, 0);
    const one = total > 0 ? sum(groups) / total : 0;
    return [k, { one, order: 1 - (1 - one) ** draws, chase: high > 0 ? sum(groups.filter((g) => g.d >= zone.chase)) / high : 0 }];
  }));
}
const nbMinus = (a, b) => ({ p: a.p - b.p, pay: a.pay - b.pay, t: a.t - b.t, net: a.net - b.net });
const nbPer = (x, trip) => (x.p > 1e-9 ? { p: x.p, pay: x.pay / x.p, min: x.t / x.p + trip, eff: x.net / x.p / (x.t / x.p + trip) } : { p: 0, pay: NaN, min: NaN, eff: NaN });

function neighborLevelCompute(C, ctx, get = () => "") {
  const val = nbGet(get), payOf = nbMultOf(get).pay, fishFee = val(NB_FISH_FEE_CELL, NB_FISH_FEE);
  const trip = val(NB_TRIP_CELL, NB_TRIP), mult = NB_MULT.map((m, i) => val(nbMultCell(i + 1), m));
  const weight = NB_WEIGHT.map((r, l) => r.map((v, d) => val(nbWeightCell(l + 1, d + 1), v)));
  const qty = NB_QTY.map((r, l) => r.map((v, d) => val(nbQtyCell(l + 1, d + 1), v)));
  const items = C.inPool.filter((r) => r.level != null).map((r) => {
    const econ = nbItemEcon(r, ctx);
    if (!econ || !(r.rec > 0)) return { ...r, pay: null };
    const side = (pay) => {
      const make = econ.make.map((o) => ({ t: o.t, net: pay + o.add })).reduce((a, b) => (b.net / b.t > a.net / a.t ? b : a));
      return { pay, make, stock: { t: econ.stock.t, net: pay + econ.stock.add } };
    };
    const fee = r.cat === "鱼" ? fishFee : 0, byMult = nbPayAt(r, mult[r.level - 1], fee);
    return { ...r, play: nbPlayOf(r), dish: r.cat === "菜", hybrid: r.cat === "花束" && r.rar !== "R", byOrder: NB_FIXED_IDS.has(r.id), fee, byMult, ...side(payOf(r.id) ?? byMult), fixed: side(nbPayAt(r, 1.5)) };
  });
  const bad = items.filter((r) => r.pay == null), usable = items.filter((r) => r.pay != null);

  const byLevel = Array.from({ length: NB_N }, (_, i) => usable.filter((r) => r.level === i + 1 && !r.byOrder));
  const byId = new Map(usable.map((r) => [r.id, r])), fixed = NB_FIXED_FISH.filter((f) => byId.has(f.id)).map((f) => ({ ...f, r: byId.get(f.id) }));
  const rows = NB_BOOK.levels.map((B, l) => {
    const zone = NB_ZONE[l];
    const open = byLevel.map((xs, i) => ({ d: i + 1, w: weight[l][i], q: qty[l][i], xs })).filter((g) => g.w > 0 && g.q > 0);
    const calc = (mode, { fixed = false, keep = () => true } = {}) => {
      const groups = open.map((g) => ({ d: g.d, w: g.w, k: (1 + g.q) / 2, items: g.xs.filter(keep).map((r) => { const s = fixed ? r.fixed : r; return { r, pay: s.pay, ...s[mode] }; }) })).filter((g) => g.items.length);
      return nbOrderSet(groups, B.draws);
    };
    const full = calc("stock"), all = full(() => true), easy = full((g) => g.d <= zone.easy), notChase = full((g) => g.d < zone.chase), chase = nbMinus(all, notChase);
    const make = calc("make")(() => true), flat = calc("stock", { fixed: true }), flatAll = flat(() => true);

    const few = calc("make", { keep: (r) => !r.dish })((g, it) => !it.r.hybrid);

    const low = (perDay) => 1 - (1 - (1 - nbOwnedAvg(perDay)) * (1 - notChase.one)) ** B.draws;
    const A = nbPer(all, trip), share = nbShares(open.map((g) => ({ ...g, items: g.xs })).filter((g) => g.items.length), B.draws, zone);
    return { ...B, zone, share, weight: weight[l], qty: qty[l], sum: weight[l].reduce((a, b) => a + b, 0),
      maxD: open.length ? Math.max(...open.map((g) => g.d)) : 0, empty: open.filter((g) => !g.xs.length).map((g) => g.d), noQty: weight[l].map((w, i) => (w > 0 && !(qty[l][i] > 0) ? i + 1 : 0)).filter(Boolean),
      full: A, make: nbPer(make, trip), few: nbPer(few, trip), easy: nbPer(easy, trip), std: nbPer(nbMinus(notChase, easy), trip), chase: nbPer(chase, trip),
      flat: nbPer(flatAll, trip), flatChase: nbPer(nbMinus(flatAll, flat((g) => g.d < zone.chase)), trip), chaseLow: low(NB_BOOK.weekPlan / 7), chaseLowMax: low(NB_BOOK.weekCap / 7),
      week: [NB_BOOK.weekPlan, NB_BOOK.weekCap].map((n) => ({ n, pay: n * A.pay, min: n * A.min, total: n * A.pay + NB_BOOK.weekStar })) };
  });
  return { trip, mult, fishFee, items: usable, bad, byLevel, fixed, rows, weekTop: NB_BOOK.weekCap * NB_BOOK.orderMin * NB_BOOK.effHigh };
}

function nbConfigDiff(cfg) {
  const lv = (x) => (x === 0 ? "默认" : x == null ? "读不出" : `市民 ${x} 级`);
  const slots = NB_BOOK.slots.map((v, i) => ({ id: i + 1, book: v, cur: cfg?.slots?.find((s) => s.id === i + 1)?.lv ?? null }));
  const levels = NB_BOOK.levels.map((b) => { const c = cfg?.levels?.find((x) => x.level === b.level); return { ...b, curLv: c?.lv ?? null, curDraws: c?.draws ?? null }; });
  return { lv, slots, levels, owned: { book: NB_BOOK.owned, cur: cfg?.owned || [] },
    slotDiff: slots.filter((s) => s.book !== s.cur).length, levelDiff: levels.filter((x) => x.lv !== x.curLv || x.draws !== x.curDraws).length };
}

const nbMatrixText = (rows, key, byLevel = false) => (byLevel ? rows.map((r) => r[key]) : Array.from({ length: NB_N }, (_, d) => rows.map((r) => r[key][d]))).map((x) => x.join("\t")).join("\n");










const NB_DAYS = 30;
const NB_COOK_DAY = 1; // 成长线规划：烹饪种植支线在第 2 天，做完第 1 个任务解锁烹饪；在这之前不会抽到菜
const NB_AFF_DAY = { 1: 0.23, 3: 1.38, 6: 4.82 }; // 主工作簿「22_资源消耗与成长」：萌友好感 1 / 3 / 6 级的到达天（12-07 读）
const NB_PACES = [NB_BOOK.weekPlan, NB_BOOK.weekCap];

const NB_PLAYERS = [
  { key: "full", name: "充分游玩", note: "种植、钓鱼、烹饪都在玩，池里的物品都有存货" },
  { key: "normal", name: "一般游玩", note: "背包里只备着轻松、标准难度的物品，抽到追求难度再现做" },
  { key: "make", name: "接单现做", note: "背包里没有订单物品，接了单才去做" },
  { key: "few", name: "玩得少", note: "没学菜谱、不做杂交花；抽到杂交花的单跳过，其余现做" },
];


const NB_ROD_DAY = NB_BOOK.levels[1].day; // 第一章末钓鱼支线送鱼竿，升市民 4 级要收 2 种鱼：按市民 3 级（主工作簿第 0.5 天）领到算
const NB_PLANTER_DAY = NB_COOK_DAY;       // 第 2 天烹饪种植支线买 3 个种植箱
const NB_LV_DAY = { 7: 1, 15: 3 };        // 成长线规划正式版（12-11）：第 2 天开始时到市民 7 级，第 4 天开始时到 15 级
const NB_FARM_LINE_DAY = NB_COOK_DAY;     // 烹饪种植支线（金条版 1013502 / 露娜版 1013503）规划在第 2 天做完；规划只排到天，按第 2 天开始算（16 号 v4）
const NB_LINE_DAY = { 1013502: NB_FARM_LINE_DAY, 1013503: NB_FARM_LINE_DAY };
const nbLvDay = (lv) => {
  if (NB_LV_DAY[lv] != null) return NB_LV_DAY[lv];
  const L = NB_BOOK.levels, j = L.findIndex((x) => x.lv >= lv);
  return j < 0 ? Infinity : j === 0 ? 0 : L[j - 1].day + (L[j].day - L[j - 1].day) * (lv - L[j - 1].lv) / (L[j].lv - L[j - 1].lv);
};

const nbSplitTop = (s, op) => { const out = []; let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === "(") depth++; else if (c === ")") depth--; else if (!depth && s.startsWith(op, i)) { out.push(s.slice(from, i)); from = i + op.length; i += op.length - 1; } }
  return [...out, s.slice(from)]; };
const nbUnwrap = (s) => { // 去掉包住整段的括号
  while (s.startsWith("(") && s.endsWith(")")) {
    let d = 0, i = 0;
    for (; i < s.length; i++) { if (s[i] === "(") d++; else if (s[i] === ")" && --d === 0) break; }
    if (i !== s.length - 1) break;
    s = s.slice(1, -1);
  }
  return s;
};
function nbCondDay(cond) {
  const s = nbUnwrap(String(cond ?? "TRUE").replace(/\s/g, ""));
  if (/^false$/i.test(s)) return Infinity; // 不进随机池（由固定鱼订单派发的 13 种鱼）
  if (s === NB_ROD) return NB_ROD_DAY;
  const and = nbSplitTop(s, "&&");
  if (and.length > 1) return Math.max(...and.map(nbCondDay));
  const or = nbSplitTop(s, "||");
  if (or.length > 1) return Math.min(...or.map(nbCondDay));
  if (s === `HasObtainedItem(${NB_PLANTER})`) return NB_PLANTER_DAY;
  const q = s.match(/^QuestIsLineFinish\((\d+)\)$/);
  if (q) return NB_LINE_DAY[q[1]] ?? 0;
  const m = s.match(/^CitizenLv\(\)>=(\d+)$/);
  return m ? nbLvDay(Number(m[1])) : 0;
}

function nbCondSpan(cond) {
  let from = 0, to = Infinity;
  for (const s of nbSplitTop(nbUnwrap(String(cond ?? "TRUE").replace(/\s/g, "")), "&&")) {
    const m = nbUnwrap(s).match(/^CitizenLv\(\)<(\d+)$/);
    if (m) to = Math.min(to, nbLvDay(Number(m[1]))); else from = Math.max(from, nbCondDay(s));
  }
  return { from, to };
}

function nbKnown(row, recipe, t) {
  if (t < nbCondDay(row.cond?.plan ?? row.cond?.cur)) return 0;
  if (!row.dish) return 1;
  if (t < NB_COOK_DAY) return 0;
  if (recipeEarly(row.id, recipe)) return 1; // 支线送、邦邦卖、随厨具附带：按烹饪解锁当天就拿到并试菜算
  const lv = Object.entries(recipe?.好感等级 || {}), all = lv.reduce((a, [, n]) => a + n, 0);
  return all ? lv.reduce((a, [l, n]) => a + (NB_AFF_DAY[l] <= t ? n : 0), 0) / all : 0;
}

const NB_PICKS = [
  { key: "full", name: "充分游玩、接单现做", note: "每次都从全部能抽到的物品里抽" },
  { key: "normal", name: "一般游玩", note: "背包备着轻松、标准难度的物品；按当天已做单数，有一部分次数只从背包里抽" },
  { key: "few", name: "玩得少", note: "没学菜谱，不会抽到菜；杂交花仍会抽到" },
];

function nbDraw(groups, modeOf, test = () => true) {
  const total = groups.reduce((a, g) => a + g.w, 0), out = { ok: 0, pay: 0, t: 0, net: 0, item: {}, play: Object.fromEntries(NB_PLAYS.map((k) => [k, 0])) };
  for (const g of groups) {
    const Q = g.xs.reduce((a, x) => a + x.q, 0);
    for (const { r, q } of g.xs) {
      const p = g.w / total * q / Q, s = r[modeOf(r)];
      out.item[r.id] = p;
      if (!test(r)) continue;
      out.ok += p; out.pay += p * g.k * r.pay; out.t += p * g.k * s.t; out.net += p * g.k * s.net; out.play[r.play] += p;
    }
  }
  if (out.ok > 0) for (const k of ["pay", "t", "net"]) out[k] /= out.ok;
  return out;
}
const nbMix = (a, b, r) => ({ pay: r * a.pay + (1 - r) * b.pay, t: r * a.t + (1 - r) * b.t, net: r * a.net + (1 - r) * b.net });

function nbOrderAt(X, recipes, L, day, ownRate) {
  const groups = (keep) => X.byLevel.map((xs, i) => ({ w: L.weight[i], n: L.qty[i], k: (1 + L.qty[i]) / 2, xs: xs.filter(keep).map((r) => ({ r, q: nbKnown(r, recipes[r.id], day) })).filter((x) => x.q > 0) })).filter((g) => g.w > 0 && g.n > 0 && g.xs.length);
  const all = groups(() => true);
  if (!all.length) return null;
  const inBag = (r) => r.level < L.zone.chase, bag = groups(inBag), noDish = groups((r) => !r.dish);
  const full = nbDraw(all, () => "stock"), mixed = nbDraw(all, (r) => (inBag(r) ? "stock" : "make")), few = nbDraw(noDish, () => "make", (r) => !r.hybrid);
  const own = bag.length ? nbDraw(bag, () => "stock") : null, one = { full, normal: own ? nbMix(own, mixed, ownRate) : mixed, make: nbDraw(all, () => "make"), few };
  const half = own ? Object.fromEntries(Object.entries(full.item).map(([id, p]) => [id, ownRate * (own.item[id] || 0) + (1 - ownRate) * p])) : full.item;
  return { players: Object.fromEntries(Object.entries(one).map(([k, e]) => [k, { pay: L.draws * e.pay, min: L.draws * e.t + X.trip, net: L.draws * e.net }])),
    draws: L.draws, pick: { full: full.item, normal: half, few: few.item }, fewOk: few.ok ** L.draws, play: Object.fromEntries(NB_PLAYS.map((k) => [k, 1 - (1 - full.play[k]) ** L.draws])) };
}



const NB_FIXED_HOW = { full: () => "stock", normal: (r, L) => (r.level < L.zone.chase ? "stock" : "make"), make: () => "make", few: () => "make" };
function nbFixedAt(X, L, t) {
  const rows = (X.fixed || []).filter((f) => { const s = nbCondSpan(f.cond); return t >= s.from && t < s.to; }), n = rows.length;
  if (!n) return null;
  const item = {};
  for (const f of rows) item[f.id] = (item[f.id] || 0) + 1 / n;
  const players = Object.fromEntries(NB_PLAYERS.map(({ key }) => { const s = { pay: 0, min: 0, net: 0 };
    for (const f of rows) { const m = f.r[NB_FIXED_HOW[key](f.r, L)]; s.pay += f.n * f.r.pay / n; s.min += f.n * m.t / n; s.net += f.n * m.net / n; }
    return [key, { pay: s.pay, min: s.min + X.trip, net: s.net }]; }));
  const resident = NB_RESIDENT_ROWS.filter((x) => x.day <= t).pop()?.rows || 0;
  return { rows, players, item, resident, share: n / (resident + n), count: rows.reduce((a, f) => a + f.n, 0) / n };
}

const nbPickNew = () => Object.fromEntries(NB_PICKS.map(({ key }) => [key, { draws: 0, cnt: 0, by: {} }]));
function nbPickAdd(sum, o, w, playOf) {
  if (!(w > 0)) return;
  for (const { key } of NB_PICKS) {
    const s = sum[key], ps = { ...o.pick[key] };
    if (!Object.keys(ps).length) continue;
    for (const k of NB_PLAYS) ps[k] = 0;
    for (const [id, p] of Object.entries(o.pick[key])) ps[playOf.get(Number(id))] += p;
    s.draws += w * o.draws; s.cnt += w;
    for (const [k, p] of Object.entries(ps)) { const x = (s.by[k] ||= [0, 0]); x[0] += w * o.draws * p; x[1] += w * (1 - (1 - Math.min(1, p)) ** o.draws); }
  }
}

function nbPickFixed(sum, fx, w) {
  if (!(w > 0)) return;
  for (const { key } of NB_PICKS) {
    const s = sum[key]; s.draws += w; s.cnt += w;
    for (const [k, p] of [...Object.entries(fx.item), ["钓鱼", 1]]) { const x = (s.by[k] ||= [0, 0]); x[0] += w * p; x[1] += w * p; }
  }
}
const nbPickEnd = (sums) => Object.fromEntries(NB_PICKS.map(({ key }) => { const by = {}; let draws = 0, cnt = 0;
  for (const x of sums) { const s = x[key]; draws += s.draws; cnt += s.cnt; for (const [k, v] of Object.entries(s.by)) { const y = (by[k] ||= [0, 0]); y[0] += v[0]; y[1] += v[1]; } }
  return [key, Object.fromEntries(Object.entries(by).map(([k, [a, b]]) => [k, { slot: a / draws, order: b / cnt }]))]; }));

function neighborIncomeCompute(X, recipes = {}, perWeek = NB_BOOK.weekPlan) {
  const n = perWeek / 7, star = NB_BOOK.weekStar / 7, rows = [], picks = [], playOf = new Map(X.items.map((r) => [r.id, r.play]));
  for (let d = 1; d <= NB_DAYS; d++) {
    const sum = Object.fromEntries(NB_PLAYERS.map((p) => [p.key, { pay: 0, min: 0, net: 0 }])), play = Object.fromEntries(NB_PLAYS.map((k) => [k, 0])), pick = nbPickNew();
    let lo = 99, hi = 0, fewOk = 0, cnt = 0, fixed = 0;
    for (let i = 0; i < n - 1e-9; i++) {
      const w = Math.min(1, n - i), t = d - 1 + (i + w / 2) / n, L = X.rows.filter((r) => r.day <= t).pop() || X.rows[0];
      const own = NB_BOOK.owned.filter((x) => x.done <= i).pop()?.rate / 100 || 0, o = nbOrderAt(X, recipes, L, t, own), fx = nbFixedAt(X, L, t);
      if (!o && !fx) continue;
      const q = fx ? (o ? fx.share : 1) : 0, mix = (a, b) => q * (a ?? 0) + (1 - q) * (b ?? 0); // q：这一单是固定鱼订单的概率
      lo = Math.min(lo, L.level); hi = Math.max(hi, L.level); cnt += w; fixed += w * q; fewOk += w * mix(1, o?.fewOk);
      for (const p of NB_PLAYERS) for (const k of ["pay", "min", "net"]) sum[p.key][k] += w * mix(fx?.players[p.key][k], o?.players[p.key][k]);
      for (const k of NB_PLAYS) play[k] += w * mix(k === "钓鱼" ? 1 : 0, o?.play[k]);
      if (o) nbPickAdd(pick, o, w * (1 - q), playOf);
      if (fx) nbPickFixed(pick, fx, w * q);
    }
    picks.push(pick);

    const players = Object.fromEntries(NB_PLAYERS.map(({ key }) => { const s = sum[key];
      return [key, { day: s, pay: s.pay / cnt, min: s.min / cnt, eff: s.net / s.min, effStar: (s.net + star) / s.min }]; }));
    rows.push({ from: d, to: d, level: [lo, hi], players, fewOk: fewOk / cnt, fixed: fixed / cnt, play: Object.fromEntries(NB_PLAYS.map((k) => [k, play[k] / cnt])) }); // fixed：这一天的单里固定鱼订单占多少
  }

  const same = (a, b) => a.level[0] === b.level[0] && a.level[1] === b.level[1] && NB_PLAYERS.every(({ key }) => Math.round(a.players[key].eff) === Math.round(b.players[key].eff));
  const stages = rows.reduce((out, r) => { const p = out[out.length - 1]; if (p && same(p, r)) p.to = r.to; else out.push({ ...r }); return out; }, []);
  for (const s of stages) { s.pick = nbPickEnd(picks.slice(s.from - 1, s.to)); // pick[玩家][物品 ID 或玩法名] = { slot, order }
    const D = rows.slice(s.from - 1, s.to); s.fixed = D.reduce((a, r) => a + r.fixed, 0) / D.length; }
  return { perWeek, perDay: n, star, days: rows, stages };
}






const NB_DRINK = { name: "奶茶订单", rounds: 10, at: "2026-12-24", sec: { order: 9.42, step: 1.052, proc: 2 },
  tiers: [[0, 3, 23.9, 12.03], [1, 4, 33.3, 13.96], [4, 5, 40.3, 14.65], [8, 6, 39.7, 14.74], [13, 6, 42.1, 15.09], [19, 6, 43.6, 15.31], [29, 6, 48.6, 16.12], [39, 6, 48.5, 15.95], [49, 6, 51.6, 16.33],
    [64, 6, 51.5, 16.4], [79, 6, 51.3, 16.46], [94, 6, 51.7, 16.51], [114, 6, 53.3, 16.79], [134, 6, 55.1, 17.15], [154, 6, 55, 17.15], [174, 6, 55.9, 17.35], [194, 6, 56.9, 17.53], [214, 6, 60, 18.08]] };

function nbDrinkDays(days = NB_DAYS, trip = 0, D = NB_DRINK) {
  const out = []; let done = 0;
  for (let day = 1; day <= days; day++) { let coin = 0, sec = 0;
    for (let r = 0; r < D.rounds; r++) { let tier = D.tiers[0];
      for (const t of D.tiers) if (t[0] <= done) tier = t;
      coin += tier[1] * tier[2]; sec += tier[1] * tier[3]; done += tier[1]; }
    const min = sec / 60 + D.rounds * trip; out.push({ day, coin, min, eff: coin / min, orders: done }); }
  return out;
}


const NB_WEEKS = 4;
function neighborWeekCompute(X, recipes = {}) {
  const n = NB_BOOK.weekPlan, I = neighborIncomeCompute(X, recipes, n), per = { star: NB_BOOK.weekStar / n, salt: NB_BOOK.weekSalt / n };
  per.all = per.star + per.salt * NB_BOOK.saltStar;

  const rate = (net, min, cnt) => ({ net, min, order: net / min, prize: cnt * per.star / min, eff: (net + cnt * per.star) / min, effAll: (net + cnt * per.all) / min });
  const each = (f) => Object.fromEntries(NB_PLAYERS.map(({ key }) => [key, f(key)]));
  const days = I.days.map((d) => ({ day: d.from, level: d.level, players: each((k) => rate(d.players[k].day.net / I.perDay, d.players[k].min, 1)) }));
  const weeks = Array.from({ length: NB_WEEKS }, (_, i) => { const D = I.days.slice(i * 7, i * 7 + 7), sum = (k, f) => D.reduce((a, d) => a + d.players[k].day[f], 0);
    return { week: i + 1, from: i * 7 + 1, to: i * 7 + 7, level: [D[0].level[0], D[6].level[1]], players: each((k) => rate(sum(k, "net"), sum(k, "min"), n)) }; });
  return { orders: n, per, days, weeks };
}

function nbTimeNote(row, { plant, fish, cook }) {
  const sec = (m) => `${Math.round(m * 60)} 秒`, min = (m) => `${Math.round(m * 100) / 100} 分钟`, pct = (x) => `${Math.round(x * 100)}%`;
  if (row.play === "钓鱼") {
    const f = fish?.orders?.fish.find((x) => x.id === row.id), S = Object.values(fish?.scenes || {}).find((s) => s.fs.some((x) => x.id === row.id));
    return f && S ? { make: `${f.chase.how}专门钓，平均 ${min(row.make.t)} 一条`, stock: `${S.name}平均一竿 ${Math.round(S.tAvg)} 秒、值 ${Math.round(S.e)}，按这条的回收价 ${row.rec} 折算` } : null;
  }
  if (row.play === "烹饪") {
    const d = cook?.dishes.find((x) => x.dish.id === row.id);
    if (!d) return null;
    const parts = [[d.cropSec, "自己种作物"], [d.fishSec, "自己钓鱼"], [cook.cookSec, "做菜"]].filter(([s]) => s > 0).map(([s, n]) => `${n} ${Math.round(s)} 秒`).join(" + ");
    return { make: parts, stock: parts };
  }
  const p = plant?.items.find((x) => x.c?.product?.id === row.id);
  if (!p) return null;
  if (p.group === "hybrid") return { make: `育种整条链 ${min(row.make.t)}`, stock: `整条链里亲本花也能卖，这件占 ${pct(row.stock.t / row.make.t)}` };
  if (p.group === "giant") return { make: `平均种 ${Math.round(p.chase.plants)} 株等变异，共 ${min(row.make.t)}`, stock: `普通作物照常收，这件占 ${pct(row.stock.t / row.make.t)}` };
  return { make: `每株操作 ${sec(p.mixOpMin)}`, stock: `每株操作 ${sec(p.mixOpMin)}` };
}



const NBT_INITIAL = [
  [105000000, "河鲈", 1, 0], [105000001, "白条", 1, 0], [105000002, "草金鱼", 1, 7],
  [105000003, "鳑鲏", 1, 7], [105000004, "斗鱼", 1, 15], [105000005, "河豚", 1, 15],
  [105000006, "鲣鱼", 1, 0], [105000007, "沙丁鱼", 1, 0], [105000008, "海鳗", 1, 0],
  [105000009, "鲱鱼", 1, 7], [105000010, "小丑鱼", 1, 15], [105000011, "带鱼", 1, 15],
  [105000012, "比目鱼", 1, 8], [105000013, "章鱼", 8, 18], [105000014, "海马", 8, 18],
  [105010000, "黄金锦鲤", 9, 21], [105010001, "银龙鱼", 9, 21], [105000015, "帝王鲑", 10, 24],
  [105010002, "灯笼鱼", 10, 24], [105010003, "大白鲨", 10, 27], [102100606, "土豆", 2, 0],
  [102100806, "胡萝卜", 2, 0], [102101006, "奶油莴笋", 2, 0], [102101310, "麦草", 2, 0],
  [102100306, "番茄", 3, 15], [102100706, "玉米", 3, 15], [102200205, "白色雏菊花束", 4, 15],
  [102200405, "黄色雏菊花束", 4, 15], [102201104, "白色百合花束", 5, 15], [102201204, "黄色百合花束", 5, 15],
  [102201304, "绿色百合花束", 5, 15], [102202104, "红色玫瑰花束", 6, 15], [102202304, "粉色玫瑰花束", 6, 15],
  [102202404, "白色玫瑰花束", 6, 15], [102200105, "粉色雏菊花束", 7, 15], [102200505, "蓝色雏菊花束", 7, 15],
  [102201404, "粉色百合花束", 7, 15], [102201504, "蓝色百合花束", 7, 15], [102100307, "巨型番茄", 8, 0],
  [102100607, "巨型土豆", 8, 0], [102100707, "巨型玉米", 8, 0], [102100807, "巨型胡萝卜", 8, 0],
  [102101007, "巨型奶油莴笋", 8, 0], [102202204, "黄色玫瑰花束", 8, 0], [102202504, "紫色玫瑰花束", 8, 0],
  [102200305, "紫色雏菊花束", 9, 0], [102201704, "橙色虎斑百合花束", 9, 0], [102202604, "黑色玫瑰花束", 9, 0],
  [102201604, "紫色百合花束", 10, 0], [102201804, "暗红虎斑百合花束", 10, 27], [101030023, "松软叼鱼烧", 2, 0],
  [101030007, "粒粒吐司", 3, 0], [101030029, "莓果花园派对", 3, 0], [101030031, "春日咩咩", 3, 0],
  [101030032, "甜心蜗居", 3, 0], [101030033, "爪爪脆骨杯", 3, 0], [101030037, "甜心脆脆吐司", 3, 0],
  [101030041, "缤纷鲜果披萨", 3, 0], [101030001, "汪汪薯香堡", 4, 0], [101030004, "金色大地炖菜", 4, 0],
  [101030030, "一口骨酥酥", 4, 0], [101030034, "咪咪小鱼杯", 4, 0], [101030036, "酸甜虫虫杯", 4, 0],
  [101030006, "仰望星空", 5, 0], [101030014, "小红帽田园杂煮", 5, 0], [101030039, "青青蔬菜堡", 5, 0],
  [101030040, "焦香虫虫堡", 5, 0], [101030010, "一仔派对披萨", 6, 0], [101030027, "胡萝卜肉饼", 6, 0],
  [101030038, "喵喵鲜香堡", 6, 0], [101030028, "猫草鱼汤", 7, 0], [101030035, "斑斓花花杯", 7, 0],
].map(([id, name, level, lv]) => ({ id, name, level, lv }));
const NBT_BY_ID = new Map(NBT_INITIAL.map((r) => [r.id, r]));
const NBT_BOOK = {
  slots: NB_BOOK.slots, owned: NB_BOOK.owned,
  levels: [[0, 0, 1], [3, 0.5, 1], [5, 0.8, 1], [8, 1.3, 1], [13, 2.5, 2],
    [18, 5, 2], [21, 8, 2], [24, 12, 2], [27, 17, 2], [30, 23, 2]].map(([lv, day, draws]) => ({ lv, day, draws })),

  weight: [
    [33, 70, 30, 0, 0, 0, 0, 0, 0, 0],
    [33, 55, 30, 15, 0, 0, 0, 0, 0, 0],
    [33, 35, 35, 20, 10, 0, 0, 0, 0, 0],
    [33, 15, 45, 25, 9, 6, 0, 0, 0, 0],
    [33, 10, 32, 33, 9, 8, 8, 0, 0, 0],
    [33, 15, 20, 35, 10, 9, 7, 4, 0, 0],
    [33, 10, 17, 40, 10, 9, 7, 5, 2, 0],
    [33, 8, 12, 25, 14, 14, 14, 9, 3, 1],
    [33, 6, 10, 23, 15, 15, 14, 11, 3, 2],
    [33, 5, 8, 20, 16, 16, 15, 11, 4, 3],
  ],
  qty: [
    [1, 6, 4, 0, 0, 0, 0, 0, 0, 0],
    [1, 6, 4, 2, 0, 0, 0, 0, 0, 0],
    [1, 6, 4, 2, 4, 0, 0, 0, 0, 0],
    [1, 6, 4, 2, 4, 4, 0, 0, 0, 0],
    [1, 3, 2, 1, 2, 2, 1, 0, 0, 0],
    [1, 3, 2, 2, 2, 2, 1, 1, 0, 0],
    [1, 3, 2, 2, 2, 2, 1, 1, 1, 0],
    [1, 3, 2, 2, 2, 2, 1, 1, 1, 1],
    [1, 3, 2, 2, 2, 2, 1, 1, 1, 1],
    [1, 3, 2, 2, 2, 2, 1, 1, 1, 1],
  ],
  mult: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2], fishFee: 100,
};

function neighborTuneSource({ X, ctx }) {
  const ITEMS = X.items.map((r) => {
    const { id, name, play, cat, rar, rec, dish, hybrid, level: lv0 } = r;
    const initial = NBT_BY_ID.get(Number(id));
    const condition = r.cond?.cur ?? r.cond?.plan ?? r.cond;
    const level = initial?.level ?? Math.min(lv0 + 1, 10);
    const lv = initial?.lv ?? Number(/CitizenLv\(\)\s*>=\s*(\d+)/.exec(condition)?.[1] ?? 0);

    const econ = nbItemEcon(r, ctx), cfg = ctx.recipes?.[id];
    const recipe = dish ? (recipeEarly(id, cfg) ? "early" : cfg?.好感等级) : undefined;
    return { id, name, play, cat, rar, rec, dish, hybrid, lv0, level, lv, recipe,
      base: play === "钓鱼" ? 0 : NB_FARM_LINE_DAY, make: econ?.make, stock: econ?.stock };
  });
  const BOOK = { ...NBT_BOOK, trip: X.trip, days: NB_DAYS, goal: NB_BOOK.dayGoal,
    weekPlan: NB_BOOK.weekPlan, weekCap: NB_BOOK.weekCap, cookDay: NB_COOK_DAY,
    lvDay: NB_LV_DAY, affDay: NB_AFF_DAY, zone: NB_ZONE.map((z) => z.chase) };
  return { ITEMS, BOOK };
}







const NBT_N = 10; // 送货难度等级、物品难度都是 1～10
const NBT_PLAYS = ["钓鱼", "种植", "烹饪"];
const NBT_RARITY = ["N", "R", "SR", "SSR"];

const NBT_KEY = {
  lv: (l) => `nbt-lv-${l}`, day: (l) => `nbt-day-${l}`, draws: (l) => `nbt-draw-${l}`,       // 送货难度等级 l：解锁市民等级、解锁天、抽取次数
  w: (l, d) => `nbt-w-${l}-${d}`, q: (l, d) => `nbt-q-${l}-${d}`,                            // 送货难度等级 l × 物品难度 d：权重、最多数量
  mult: (d) => `nbt-m-${d}`, fee: "nbt-fee",                                                 // 物品难度 d 的交单价倍率；鱼每条跑腿费
  ownDone: (i) => `nbt-od-${i}`, ownRate: (i) => `nbt-or-${i}`,                              // 背包已有优先第 i 行：已完成订单数、只抽背包的概率（%）
  slot: (i) => `nbt-slot-${i}`,                                                              // 订单槽位 i 的解锁市民等级（只记录，不参与计算）
  itemLevel: (id) => `nbt-il-${id}`, itemLv: (id) => `nbt-iv-${id}`,                         // 单件物品：物品难度、刷出市民等级
};
const isTuneKey = (key) => /^nbt-/.test(String(key));

function tuneDefaults({ ITEMS, BOOK }) {
  const D = { [NBT_KEY.fee]: BOOK.fishFee };
  BOOK.levels.forEach((x, i) => { D[NBT_KEY.lv(i + 1)] = x.lv; D[NBT_KEY.day(i + 1)] = x.day; D[NBT_KEY.draws(i + 1)] = x.draws; });
  for (let l = 1; l <= NBT_N; l++) for (let d = 1; d <= NBT_N; d++) { D[NBT_KEY.w(l, d)] = BOOK.weight[l - 1][d - 1]; D[NBT_KEY.q(l, d)] = BOOK.qty[l - 1][d - 1]; }
  BOOK.mult.forEach((m, i) => { D[NBT_KEY.mult(i + 1)] = m; });
  BOOK.owned.forEach((x, i) => { D[NBT_KEY.ownDone(i + 1)] = x.done; D[NBT_KEY.ownRate(i + 1)] = x.rate; });
  BOOK.slots.forEach((lv, i) => { D[NBT_KEY.slot(i + 1)] = lv; });
  for (const r of ITEMS) { D[NBT_KEY.itemLevel(r.id)] = r.level; D[NBT_KEY.itemLv(r.id)] = r.lv; }
  return D;
}

function tuneLabel(key, namesById) {
  const m = key.match(/^nbt-([a-z]+)(?:-(\d+))?(?:-(\d+))?$/) || [], [, kind, a, b] = m;
  if (kind === "lv") return `送货 ${a} 级 · 解锁市民等级`;
  if (kind === "day") return `送货 ${a} 级 · 解锁天`;
  if (kind === "draw") return `送货 ${a} 级 · 抽取次数`;
  if (kind === "w") return `送货 ${a} 级 · 难度 ${b} 权重`;
  if (kind === "q") return `送货 ${a} 级 · 难度 ${b} 最多数量`;
  if (kind === "m") return `难度 ${a} · 交单价倍率`;
  if (kind === "fee") return "鱼每条跑腿费";
  if (kind === "od") return `背包已有优先第 ${a} 行 · 已完成订单数量`;
  if (kind === "or") return `背包已有优先第 ${a} 行 · 只抽背包的概率`;
  if (kind === "slot") return `订单槽位 ${a} · 解锁市民等级`;
  if (kind === "il") return `${namesById.get(a)} · 物品难度`;
  if (kind === "iv") return `${namesById.get(a)} · 刷出市民等级`;
  return key;
}

function neighborTuneParams(S = { ITEMS: NBT_INITIAL, BOOK: NBT_BOOK }) {
  const namesById = new Map(S.ITEMS.map((r) => [String(r.id), r.name]));
  return Object.entries(tuneDefaults(S)).map(([key, v]) =>
    [key, { v, label: "邻里帮调参 · " + tuneLabel(key, namesById) }]);
}

const NBT_RULES = [
  [/^nbt-(lv|slot)-\d+$/, { min: 0, max: 99, int: true, step: 1 }],
  [/^nbt-iv-\d+$/, { min: 0, max: 99, int: true, step: 1 }],
  [/^nbt-day-\d+$/, { min: 0, max: 365, step: 0.1 }],
  [/^nbt-draw-\d+$/, { min: 1, max: 5, int: true, step: 1 }],
  [/^nbt-w-\d+-\d+$/, { min: 0, max: 100000, step: 1 }],
  [/^nbt-q-\d+-\d+$/, { min: 0, max: 99, int: true, step: 1 }],
  [/^nbt-m-\d+$/, { min: 0.1, max: 20, step: 0.1 }],
  [/^nbt-fee$/, { min: 0, max: 100000, step: 5 }],
  [/^nbt-od-\d+$/, { min: 0, max: 999, int: true, step: 1 }],
  [/^nbt-or-\d+$/, { min: 0, max: 100, step: 5 }],
  [/^nbt-il-\d+$/, { min: 1, max: NBT_N, int: true, step: 1 }],
];
const tuneRule = (key) => NBT_RULES.find(([re]) => re.test(key))?.[1] || null;
function tuneValid(key, value) {
  const r = tuneRule(key);
  return !!r && typeof value === "number" && Number.isFinite(value) && value >= r.min && value <= r.max && (!r.int || Number.isInteger(value));
}

function tuneConfig(S, get = () => undefined) {
  const D = tuneDefaults(S), val = (k) => { const v = get(k); return v !== "" && v != null && tuneValid(k, Number(v)) ? Number(v) : D[k]; };
  const idx = Array.from({ length: NBT_N }, (_, i) => i + 1);
  return {
    levels: idx.map((l) => ({ level: l, lv: val(NBT_KEY.lv(l)), day: val(NBT_KEY.day(l)), draws: val(NBT_KEY.draws(l)) })),
    weight: idx.map((l) => idx.map((d) => val(NBT_KEY.w(l, d)))), qty: idx.map((l) => idx.map((d) => val(NBT_KEY.q(l, d)))),
    mult: idx.map((d) => val(NBT_KEY.mult(d))), fishFee: val(NBT_KEY.fee),
    owned: S.BOOK.owned.map((_, i) => ({ done: val(NBT_KEY.ownDone(i + 1)), rate: val(NBT_KEY.ownRate(i + 1)) })),
    slots: S.BOOK.slots.map((_, i) => val(NBT_KEY.slot(i + 1))),
    item: new Map(S.ITEMS.map((r) => [r.id, { level: val(NBT_KEY.itemLevel(r.id)), lv: val(NBT_KEY.itemLv(r.id)) }])),
  };
}


const tunePay = (rec, mult, fee = 0) => nbPayAt({ rec }, mult, fee);

function tuneLvDay(lv, levels, anchors = {}) {
  if (anchors[lv] != null) return anchors[lv];
  const j = levels.findIndex((x) => x.lv >= lv);
  return j < 0 ? Infinity : j === 0 ? 0 : levels[j - 1].day + (levels[j].day - levels[j - 1].day) * (lv - levels[j - 1].lv) / (levels[j].lv - levels[j - 1].lv);
}

function tuneKnown(r, t, B) {
  if (t < r.day) return 0;
  if (!r.dish) return 1;
  if (t < B.cookDay) return 0;
  if (r.recipe === "early") return 1;
  const lv = Object.entries(r.recipe || {}), all = lv.reduce((a, [, n]) => a + n, 0);
  return all ? lv.reduce((a, [l, n]) => a + (B.affDay[l] <= t ? n : 0), 0) / all : 0;
}



function tuneDraw(groups, modeOf, test = () => true) {
  const total = groups.reduce((a, g) => a + g.w, 0), out = { ok: 0, pay: 0, t: 0, net: 0, n: 0, fish: 0, play: Object.fromEntries(NBT_PLAYS.map((k) => [k, 0])) };
  for (const g of groups) {
    const Q = g.xs.reduce((a, x) => a + x.q, 0);
    for (const { r, q } of g.xs) {
      const p = g.w / total * q / Q, s = r[modeOf(r)];
      if (r.play === "钓鱼") out.fish += p;
      if (!test(r)) continue;
      out.ok += p; out.pay += p * g.k * r.pay; out.t += p * g.k * s.t; out.net += p * g.k * s.net; out.n += p * g.k; out.play[r.play] += p * g.k * r.pay;
    }
  }
  if (out.ok > 0) { for (const k of ["pay", "t", "net", "n"]) out[k] /= out.ok; for (const k of NBT_PLAYS) out.play[k] /= out.ok; }
  return out;
}
const tuneMix = (a, b, r) => ({ pay: r * a.pay + (1 - r) * b.pay, t: r * a.t + (1 - r) * b.t, net: r * a.net + (1 - r) * b.net, n: r * a.n + (1 - r) * b.n,
  play: Object.fromEntries(NBT_PLAYS.map((k) => [k, r * a.play[k] + (1 - r) * b.play[k]])) });

function tuneOrderAt(byLevel, L, t, ownRate, B) {
  const groups = (keep) => byLevel.map((xs, i) => ({ d: i + 1, w: L.weight[i], n: L.qty[i], k: (1 + L.qty[i]) / 2, xs: xs.filter(keep).map((r) => ({ r, q: tuneKnown(r, t, B) })).filter((x) => x.q > 0) }))
    .filter((g) => g.w > 0 && g.n > 0 && g.xs.length);
  const all = groups(() => true);
  if (!all.length) return null;
  const inBag = (r) => r.lv0 < L.chase0, bag = groups(inBag), noDish = groups((r) => !r.dish);
  const full = tuneDraw(all, () => "stock"), mixed = tuneDraw(all, (r) => (inBag(r) ? "stock" : "make")), few = tuneDraw(noDish, () => "make", (r) => !r.hybrid);
  const own = bag.length ? tuneDraw(bag, () => "stock") : null, one = { full, normal: own ? tuneMix(own, mixed, ownRate) : mixed, make: tuneDraw(all, () => "make"), few };
  const fish = own ? ownRate * own.fish + (1 - ownRate) * full.fish : full.fish; // 一般游玩：一次抽取抽到鱼的概率
  return { draws: L.draws, fish, play: Object.fromEntries(NBT_PLAYS.map((k) => [k, L.draws * one.normal.play[k]])),
    players: Object.fromEntries(Object.entries(one).map(([k, e]) => [k, { pay: L.draws * e.pay, min: L.draws * e.t + B.trip, net: L.draws * e.net, n: L.draws * e.n }])) };
}

const tuneSpans = (xs) => xs.reduce((out, x) => { const p = out[out.length - 1]; if (p && p[1] === x - 1) p[1] = x; else out.push([x, x]); return out; }, []).map(([a, b]) => (a === b ? `${a}` : `${a}～${b}`)).join("、");
const tuneNames = (xs, n = 3) => xs.slice(0, n).map((r) => r.name).join("、") + (xs.length > n ? ` 等 ${xs.length} 件` : "");
const tuneDayText = (x) => (Number.isFinite(x) ? `第 ${Math.round(x * 10) / 10} 天` : "30 天后");
function tuneNotes(cfg, items, byLevel, days) {
  const out = [], L = cfg.levels, up = (xs) => xs.every((x, i) => !i || x >= xs[i - 1]);
  if (!up(L.map((x) => x.day))) out.push("送货难度等级的解锁天不是从小到大：同一时间按表里靠后的已解锁等级算");
  if (!up(L.map((x) => x.lv))) out.push("送货难度等级的解锁市民等级不是从小到大：刷出等级折算成天会不准");

  const win = L.map((x, i) => ({ l: i + 1, from: x.day, to: Math.min(L[i + 1]?.day ?? Infinity, days) })).filter((w) => w.from < days && w.to > w.from);
  for (let d = 1; d <= NBT_N; d++) {
    const xs = byLevel[d - 1], first = Math.min(...xs.map((r) => r.day));
    const noQty = win.filter((w) => cfg.weight[w.l - 1][d - 1] > 0 && !(cfg.qty[w.l - 1][d - 1] > 0)).map((w) => w.l);
    if (noQty.length) out.push(`难度 ${d}：送货 ${tuneSpans(noQty)} 级有权重，数量是 0，不会派`);
    const open = win.filter((w) => cfg.weight[w.l - 1][d - 1] > 0 && cfg.qty[w.l - 1][d - 1] > 0);
    const empty = open.filter((w) => !(first < w.to)).map((w) => w.l);
    if (empty.length) out.push(xs.length ? `难度 ${d}：送货 ${tuneSpans(empty)} 级有权重，这期间还没有物品进池（最早${tuneDayText(first)}）` : `难度 ${d}：送货 ${tuneSpans(empty)} 级有权重，没有物品放在这个难度`);
    const dead = xs.filter((r) => r.day < days && !open.some((w) => w.to > r.day));
    if (dead.length) out.push(`难度 ${d} 的${tuneNames(dead)}：进池后各送货等级都没有权重，抽不到`);
  }
  const late = items.filter((r) => !(r.day < days));
  if (late.length) out.push(`${tuneNames(late)}：${days} 天内不进池`);
  return out;
}


function tuneCompute(S, get = () => undefined, perWeek = S.BOOK.weekPlan) {
  const B = S.BOOK, cfg = tuneConfig(S, get);
  const items = S.ITEMS.map((r) => {
    const { level, lv } = cfg.item.get(r.id), fee = r.cat === "鱼" ? cfg.fishFee : 0, pay = tunePay(r.rec, cfg.mult[level - 1], fee);
    const make = r.make.map((o) => ({ t: o.t, net: pay + o.add })).reduce((a, b) => (b.net / b.t > a.net / a.t ? b : a));
    return { ...r, level, lv, fee, pay, make, stock: { t: r.stock.t, net: pay + r.stock.add }, day: Math.max(r.base, tuneLvDay(lv, cfg.levels, B.lvDay)) };
  });
  const byLevel = Array.from({ length: NBT_N }, (_, i) => items.filter((r) => r.level === i + 1));
  const rows = cfg.levels.map((x, i) => ({ ...x, weight: cfg.weight[i], qty: cfg.qty[i], chase0: B.zone[i] }));

  const edges = [...new Set([B.cookDay, ...Object.values(B.affDay), ...items.map((r) => r.day)])].sort((a, b) => a - b);
  const orders = new Map(), n = perWeek / 7, days = [];
  let edge = 0;
  for (let d = 1; d <= B.days; d++) {
    const sum = Object.fromEntries(NB_PLAYERS.map((p) => [p.key, { pay: 0, min: 0, net: 0, n: 0 }])), play = Object.fromEntries(NBT_PLAYS.map((k) => [k, 0]));
    let cnt = 0, fishOrder = 0, lo = 99, hi = 0;
    for (let i = 0; i < n - 1e-9; i++) {
      const w = Math.min(1, n - i), t = d - 1 + (i + w / 2) / n, L = rows.filter((r) => r.day <= t).pop() || rows[0];
      const own = cfg.owned.filter((x) => x.done <= i).pop()?.rate / 100 || 0;
      while (t >= edges[edge]) { edge++; orders.clear(); }
      const key = L.level + "/" + own;
      if (!orders.has(key)) orders.set(key, tuneOrderAt(byLevel, L, t, own, B));
      const o = orders.get(key);
      if (!o) continue;
      cnt += w; lo = Math.min(lo, L.level); hi = Math.max(hi, L.level); fishOrder += w * (1 - (1 - o.fish) ** o.draws);
      for (const p of NB_PLAYERS) for (const k of ["pay", "min", "net", "n"]) sum[p.key][k] += w * o.players[p.key][k];
      for (const k of NBT_PLAYS) play[k] += w * o.play[k];
    }
    if (!cnt) { days.push({ day: d, cnt: 0, level: null, players: null, share: null, fishOrder: null }); continue; }
    const total = NBT_PLAYS.reduce((a, k) => a + play[k], 0);
    days.push({ day: d, cnt, level: [lo, hi], fishOrder: fishOrder / cnt,

      players: Object.fromEntries(NB_PLAYERS.map(({ key }) => { const s = sum[key]; return [key, { pay: s.pay / cnt, min: s.min / cnt, n: s.n / cnt, eff: s.net / s.min }]; })),

      share: Object.fromEntries(NBT_PLAYS.map((k) => [k, total > 0 ? play[k] / total : 0])) });
  }

  const tier = byLevel.map((xs) => {
    const rank = (a, b) => NBT_RARITY.indexOf(a) - NBT_RARITY.indexOf(b), other = [...new Set(xs.filter((r) => !r.dish).map((r) => r.rar))].sort(rank);
    const dish = [...new Set(xs.filter((r) => r.dish).map((r) => r.rar))].filter((x) => !other.includes(x)).sort(rank);
    return { count: xs.length, fishOnly: xs.length > 0 && xs.every((r) => r.play === "钓鱼"), rarity: [...other, ...dish.map((x) => `${x}菜品`)].join("/") || "—",
      by: NBT_PLAYS.map((k) => [k, xs.filter((r) => r.play === k).length]).filter(([, c]) => c) };
  });
  return { perWeek, perDay: n, cfg, items, byLevel, days, tier, sum: cfg.weight.map((r) => r.reduce((a, b) => a + b, 0)),
    slotDay: cfg.slots.map((lv) => tuneLvDay(lv, cfg.levels, B.lvDay)), notes: tuneNotes(cfg, items, byLevel, B.days) };
}

const tuneGridText = (rows) => rows.map((r) => r.join("\t")).join("\n");

function tuneParseGrid(text) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map((line) => line.split("\t").map((s) => { const v = s.trim().replace(/[,，%％]/g, "");
    return v === "默认" ? 0 : v !== "" && Number.isFinite(Number(v)) ? Number(v) : null; }));
}

function tunePaste(grid, row, col, text) {
  const rows = tuneParseGrid(text), edits = [], bad = [], fractions = new Set();
  let out = 0;
  for (let j = 0; j <= grid.cols - col; j++) {
    if (!/^nbt-or-/.test(grid.key(row, col + j))) continue;
    const values = rows.slice(0, grid.rows - row + 1).map((r) => r[j]).filter((v) => v != null);
    if (values.length && values.every((v) => v <= 1)) fractions.add(j);
  }
  rows.forEach((line, i) => line.forEach((value, j) => {
    const r = row + i, c = col + j;
    if (r > grid.rows || c > grid.cols) { out++; return; }
    const key = grid.key(r, c);
    const v = value != null && fractions.has(j) ? Math.round(value * 10000) / 100 : value;
    if (tuneValid(key, v)) edits.push([key, v]);
    else bad.push(key);
  }));
  return { edits, bad, out };
}




















const NBT_SIM_BAGS = [
  { key: "normal", name: "一般游玩", note: "背包里备着轻松、标准难度的物品（原难度低于当时的追求线），和图表的一般游玩一致" },
  { key: "full", name: "充分游玩", note: "池里的物品背包里都有" },
  { key: "make", name: "接单现做", note: "背包里没有订单物品，「只抽背包物品」不生效" },
];

function nbtSimRng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function nbtSimCitizenLv(day, levels, anchors = {}) {
  const top = Math.max(0, ...levels.map((x) => x.lv), ...Object.keys(anchors).map(Number));
  let best = 0;
  for (let lv = 0; lv <= top; lv++) if (tuneLvDay(lv, levels, anchors) <= day) best = lv;
  return best;
}

function nbtSimLearned(r, day, B) {
  if (r.recipe === "early") return true;
  return Object.entries(r.recipe || {}).some(([l, n]) => n > 0 && B.affDay[l] <= day);
}

const nbtSimNeedsLine = (r) => r.play !== "钓鱼";

function nbtSimOwnRate(table, done) {
  let th = -1, rate = 0;
  for (const x of table) if (x.done <= done && x.done >= th) { th = x.done; rate = x.rate; }
  return rate / 100;
}




function nbtSimScene(R, B, { day, lv = null, bag = "normal", line = null, made = null } = {}) {
  const cfg = R.cfg, auto = nbtSimCitizenLv(day, cfg.levels, B.lvDay), citizen = lv ?? auto;
  let row = null;
  for (const x of cfg.levels) { if (x.lv > citizen) break; row = x; }
  const weight = row ? cfg.weight[row.level - 1] : Array(NBT_N).fill(0), qty = row ? cfg.qty[row.level - 1] : Array(NBT_N).fill(0), chase = row ? B.zone[row.level - 1] : 0;
  const inBag = bag === "full" ? () => true : bag === "make" ? () => false : (r) => r.lv0 < chase;
  const farm = R.items.filter(nbtSimNeedsLine), dishes = R.items.filter((r) => r.dish), lineDay = Math.max(0, ...farm.map((r) => r.base));
  const madeAuto = new Set(dishes.filter((r) => day >= B.cookDay && nbtSimLearned(r, day, B)).map((r) => r.id));
  const madeSet = made == null ? madeAuto : new Set(dishes.filter((r) => made.includes(r.id)).map((r) => r.id));
  const lineOk = (r) => !nbtSimNeedsLine(r) || (line ?? r.base <= day);
  const why = (r) => [r.lv > citizen && "lv", !lineOk(r) && "line", r.dish && !madeSet.has(r.id) && "dish", !(weight[r.level - 1] > 0 && qty[r.level - 1] > 0) && "level"].filter(Boolean);
  const pools = R.byLevel.map((xs) => xs.filter((r) => !why(r).length)), owned = pools.map((xs) => xs.filter(inBag));
  const slots = cfg.slots.map((need, i) => ({ slot: i + 1, need, open: need <= citizen })), size = (g) => g.reduce((a, xs) => a + xs.length, 0);
  return { day, citizen, auto, manual: lv != null, bag, row, draws: row ? row.draws : 0, weight, qty, inBag, pools, owned, slots, why,
    line: { done: line ?? day >= lineDay, auto: day >= lineDay, manual: line != null, day: lineDay, items: farm },
    dishes, made: madeSet, madeAuto, madeManual: made != null,
    open: slots.filter((s) => s.open).length, count: size(pools), ownedCount: size(owned) };
}

function nbtSimOrder(scene, ownRate, rng = Math.random) {
  if (!scene.row || !scene.count) return null;
  const hasOwned = scene.ownedCount > 0, got = new Map();
  for (let i = 0; i < scene.draws; i++) {
    const roll = rng(), from = roll < ownRate && hasOwned ? scene.owned : scene.pools; // 和服务端一样，先掷再看背包里有没有
    let total = 0, pick = -1;
    for (let d = 0; d < NBT_N; d++) if (from[d].length) total += scene.weight[d];
    let x = rng() * total;
    for (let d = 0; d < NBT_N; d++) { if (!from[d].length) continue; pick = d; x -= scene.weight[d]; if (x < 0) break; }
    const xs = from[pick], r = xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))];
    const n = 1 + Math.min(scene.qty[pick] - 1, Math.floor(rng() * scene.qty[pick]));
    got.set(r.id, (got.get(r.id) || 0) + n);
  }
  return { items: [...got].map(([id, n]) => ({ id, n })) };
}

function nbtSimValue(order, scene, itemById, B) {
  const lines = order.items.map(({ id, n }) => { const r = itemById.get(id), bag = scene.inBag(r), how = bag ? r.stock : r.make;
    return { r, n, bag, pay: r.pay * n, min: how.t * n, net: how.net * n }; });
  const sum = (k) => lines.reduce((a, x) => a + x[k], 0);
  return { lines, pay: sum("pay"), count: sum("n"), min: sum("min") + B.trip, net: sum("net") };
}

function nbtSimExpect(scene, ownRate, B) {
  if (!scene.row || !scene.count) return null;
  const one = (from) => {
    const W = from.reduce((a, xs, d) => a + (xs.length ? scene.weight[d] : 0), 0), o = { pay: 0, n: 0, min: 0, net: 0 };
    from.forEach((xs, d) => { const f = xs.length ? scene.weight[d] / W * (1 + scene.qty[d]) / 2 / xs.length : 0;
      for (const r of xs) { const how = scene.inBag(r) ? r.stock : r.make; o.pay += f * r.pay; o.n += f; o.min += f * how.t; o.net += f * how.net; } });
    return o; };
  const all = one(scene.pools), has = scene.ownedCount > 0, own = has ? one(scene.owned) : all, r = has ? ownRate : 0;
  const mix = (k) => scene.draws * (r * own[k] + (1 - r) * all[k]);
  return { pay: mix("pay"), n: mix("n"), min: mix("min") + B.trip, net: mix("net") };
}

const nbtSimBlocked = (scene, R) => R.items.map((r) => ({ r, why: scene.why(r) })).filter((x) => x.why.length);

function nbtSimOdds(scene) {
  const total = (from) => from.reduce((a, xs, d) => a + (xs.length ? scene.weight[d] : 0), 0), W = total(scene.pools), Wb = total(scene.owned);
  return scene.pools.map((xs, d) => ({ d: d + 1, w: scene.weight[d], q: scene.qty[d], items: xs, bag: scene.owned[d],
    p: xs.length ? scene.weight[d] / W : 0, pBag: scene.owned[d].length ? scene.weight[d] / Wb : 0 }));
}

const nbtSimSignature = (scene, table) => JSON.stringify([scene.row?.level ?? 0, scene.draws,
  scene.pools.map((xs, d) => (xs.length ? [scene.weight[d], scene.qty[d], xs.map((r) => r.id), scene.owned[d].map((r) => r.id)] : 0)), table.map((x) => [x.done, x.rate])]);





const DOC_TIER_MAP = { "平价": "平价", "精品-星钱1档": "精品·星钱低档", "精品-星钱2档": "精品·星钱高档", "精品-盐晶石档": "精品·盐晶石档", "轻奢": "轻奢" };
const DOC_TIER_FR = { "平价": ["平价", ""], "精品·星钱低档": ["精品", "星钱低档"], "精品·星钱高档": ["精品", ""], "精品·盐晶石档": ["精品", "盐晶石档"], "轻奢": ["轻奢", ""] };
const docColName = (j) => (j < 26 ? String.fromCharCode(65 + j) : String.fromCharCode(64 + Math.floor(j / 26)) + String.fromCharCode(65 + (j % 26)));
const docTierOfItem = (it) => (it.F === "平价" ? "平价" : it.F === "精品" ? (it.R === "盐晶石档" ? "精品·盐晶石档" : it.R === "星钱低档" ? "精品·星钱低档" : "精品·星钱高档") : it.F === "轻奢" ? "轻奢" : "");
const DOC_PART_RE = /^(\s*)(\d+)([.、．]\s*)(\S+)(\s+)(.+?)(\s+)(\d+(?:\.\d+)?)(\s*【借】)?(\s*)$/;

function docFindSuiteSheet(doc) {
  for (const [key, sh] of Object.entries(doc?.sheets || {})) {
    const labels = (sh.cells || []).map((r) => String(r?.[0]?.v ?? "").trim());
    if (labels.includes("稀有度") && labels.includes("部件与备注")) return { key, sh, labels };
  }
  return null;
}

function docParseSuites(doc) {
  const f = docFindSuiteSheet(doc);
  if (!f) return null;
  const { sh, labels } = f;
  const rowOf = (name) => labels.indexOf(name);
  const rT = rowOf("稀有度"), rC = rowOf("货币类型"), rStar = rowOf("星钱价格"), rSalt = rowOf("盐晶石价格"), rNote = rowOf("部件与备注");
  const at = (r, j) => (r >= 0 ? sh.cells[r]?.[j] || {} : {});
  const cols = [];
  const width = Math.max(...sh.cells.map((r) => (r || []).length));
  for (let j = 1; j < width; j++) {
    const raw = String(at(rT, j).v ?? "").trim();
    if (!raw) continue;
    const tier = DOC_TIER_MAP[raw] || raw;
    const cur = String(at(rC, j).v ?? "").trim();
    const rTot = cur === "盐晶石" ? rSalt : rStar;
    const note = String(at(rNote, j).v ?? "");
    const lines = note.split(/\r?\n/);
    const parts = [];
    lines.forEach((ln, i) => {
      const m = ln.match(DOC_PART_RE);
      if (m) parts.push({ line: i, no: Number(m[2]), part: m[4], name: m[6].trim(), price: Number(m[8]), borrowed: !!m[9] });
    });
    cols.push({
      col: docColName(j), j, rawTier: raw, tier, cur, title: lines.find((ln) => ln.trim() && !DOC_PART_RE.test(ln)) || "",
      note, lines, parts, noteCell: `${docColName(j)}${rNote + 1}`,
      totalCell: rTot >= 0 ? `${docColName(j)}${rTot + 1}` : "", total: at(rTot, j).v, totalFormula: at(rTot, j).f || "",
    });
  }
  return { key: f.key, sheetId: sh.sheetId, token: sh.token, revision: sh.revision, cols };
}

function docPlan(doc, p, items, rows, computeFn) {
  const parsed = docParseSuites(doc);
  if (!parsed) return null;
  const byName = new Map();
  items.forEach((it, i) => { const k = String(it.B ?? "").trim(); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(i); });
  const clones = [], cloneRef = [];
  const look = [];
  for (const c of parsed.cols) for (const pt of c.parts) {
    const idx = byName.get(pt.name) || [];
    if (!idx.length) { look.push({ c, pt, status: "未找到" }); continue; }
    const pick = idx.find((i) => docTierOfItem(items[i]) === c.tier) ?? idx.find((i) => items[i].E === "是") ?? idx[0];
    const it = items[pick];
    if (docTierOfItem(it) === c.tier) { look.push({ c, pt, it, now: rows[pick]?.Z, cur: rows[pick]?.Y, how: "本档" }); continue; }
    const fr = DOC_TIER_FR[c.tier];
    if (!fr) { look.push({ c, pt, it, status: "档位不认识" }); continue; }
    clones.push({ ...it, F: fr[0], R: fr[1], row: -1 - clones.length });
    cloneRef.push(look.length);
    look.push({ c, pt, it, how: `借 ${docTierOfItem(it) || "?"} → 按${c.tier}重算` });
  }
  if (clones.length) {
    const out = computeFn(p, [...items, ...clones]).rows.slice(items.length);
    out.forEach((r, k) => { const L = look[cloneRef[k]]; L.now = r.Z; L.cur = r.Y; });
  }
  const cols = parsed.cols.map((c) => {
    const ls = look.filter((x) => x.c === c);
    const parts = c.parts.map((pt) => {
      const L = ls.find((x) => x.pt === pt);
      const now = typeof L.now === "number" && Number.isFinite(L.now) ? L.now : NaN;
      return { ...pt, id: L.it?.A ?? "", row: L.it?.row ?? "", itemTier: L.it ? docTierOfItem(L.it) : "", inShop: L.it?.E ?? "", how: L.how || "", status: L.status || "", now, changed: Number.isFinite(now) && Math.abs(now - pt.price) > 1e-9 };
    });
    const ok = parts.every((x) => Number.isFinite(x.now));
    const newTotal = ok ? parts.reduce((s, x) => s + x.now, 0) : NaN;
    const lines = c.lines.slice();
    for (const x of parts) if (x.changed) lines[x.line] = lines[x.line].replace(DOC_PART_RE, (...m) => `${m[1]}${m[2]}${m[3]}${m[4]}${m[5]}${m[6]}${m[7]}${x.now}${m[9] || ""}${m[10]}`);
    return {
      ...c, parts, ok, newTotal, docSum: c.parts.reduce((s, x) => s + x.price, 0),
      newFormula: ok ? "=" + parts.map((x) => x.now).join("+") : "", newNote: lines.join("\n"),
      changed: parts.some((x) => x.changed),
    };
  });
  return { ...parsed, cols, changedParts: cols.reduce((n, c) => n + c.parts.filter((x) => x.changed).length, 0), missing: cols.reduce((n, c) => n + c.parts.filter((x) => !Number.isFinite(x.now)).length, 0) };
}

function docAnchorCheck(doc, b2) {
  for (const sh of Object.values(doc?.sheets || {})) for (const [i, r] of (sh.cells || []).entries()) {
    if (String(r?.[0]?.v ?? "").trim() === "1分钟活跃星钱锚点") return { sheetId: sh.sheetId, cell: `B${i + 1}`, doc: r?.[1]?.v, site: b2, same: Number(r?.[1]?.v) === Number(b2) };
  }
  return null;
}


function docLiveCells(doc, plan) {
  const out = {};
  if (!plan) return out;
  const sh = doc.sheets[plan.key];
  const ratio = {};
  for (const c of plan.cols) {
    if (!c.ok) continue;
    const old = Number(c.total);
    out[c.noteCell] = c.newNote;
    if (c.totalCell) { out[c.totalCell] = c.newTotal; if (old) ratio[c.totalCell] = c.newTotal / old; }
  }
  const refsOf = (f) => (String(f).replace(/('[^']*'|[A-Za-z0-9_一-鿿]+)!\$?[A-Z]{1,2}\$?\d+/g, "").match(/\$?[A-Z]{1,2}\$?\d+/g) || []).map((r) => r.replace(/\$/g, ""));
  for (let pass = 0; pass < 5; pass++) {
    let added = false;
    sh.cells.forEach((r, i) => r.forEach((c, j) => {
      const a = `${docColName(j)}${i + 1}`;
      if (!c.f || a in ratio) return;
      const dep = refsOf(c.f).find((x) => x in ratio);
      if (!dep) return;
      ratio[a] = ratio[dep];
      const v = Number(c.v);
      if (Number.isFinite(v)) out[a] = v * ratio[a];
      added = true;
    }));
    if (!added) break;
  }
  return out;
}

function docFindFurnitureSheet(doc) {
  for (const [key, sh] of Object.entries(doc?.sheets || {})) {
    const cells = sh.cells || [];
    if (cells.some((r) => String(r[0]?.v || '').startsWith('标准卧室')) && cells.some((r) => String(r[0]?.v || '').startsWith('整套装修'))) return { key, ...sh };
  }
  return null;
}

function docRoomLabelRuns(cell) {
  const value = String(cell.v || ''), split = value.indexOf('\n');
  if (split < 0) return null;
  const segments = cell.rt?.length ? cell.rt : [{ type: 'text', text: value, style: {} }];
  if (segments.some((r) => r.type !== 'text') || segments.map((r) => r.text).join('') !== value) throw new Error('标准房间名称含未支持的富内容，停止覆盖');
  const out = []; let offset = 0;
  for (const r of segments) {
    const cut = Math.max(0, Math.min(r.text.length, split + 1 - offset));
    if (cut) out.push({ ...r, text: r.text.slice(0, cut), style: { ...r.style, font_weight: r.style?.font_weight || cell.s?.font_weight || 'normal' } });
    if (cut < r.text.length) out.push({ ...r, text: r.text.slice(cut), style: { ...r.style, font_weight: 'normal' } });
    offset += r.text.length;
  }
  return out;
}

function docFurniturePlan(doc, get, rows, context, calculations = {}) {
  const sh = docFindFurnitureSheet(doc); if (!sh) return null;
  const rooms = calculations.rooms || FURN_ROOMS;
  const plan = calculations.plan || furnPlanCompute(get, rows, context.util || {});
  const items = calculations.items || furnSuiteCandidates(rows, context.catalog, context.supplements, new Set(rows.filter((r) => r.E === '是').map((r) => r.A)));
  const totalOf = calculations.totalOf || furnSuiteTotal;
  const styles = Object.values(FURN_SUITE_STYLES);
  const cells = sh.cells, changes = [], formats = [], missing = [], values = {}, formulas = {}, roomRows = [];
  const same = (a, b) => Number.isFinite(Number(a)) && a !== '' && Math.abs(Number(a) - b) < 1e-6;
  const col = (j) => String.fromCharCode(65 + j);
  const headers = cells.find((r) => styles.every((s) => r.some((c) => String(c.v || '').trim() === s)));
  if (!headers) return { ...sh, changes, formats, values, missing: ['标准房间风格列不完整'] };
  const columns = styles.map((style) => ({ style, j: headers.findIndex((c) => c.v === style) }));
  for (const room of rooms.filter((r) => !r.ext)) {
    const i = cells.findIndex((r) => String(r[0]?.v || '').split(/[·\n]/)[0].trim() === room.name);
    if (i < 0) { missing.push(`缺少${room.name}行`); continue; }
    roomRows.push(i + 1);
    for (const { style, j } of columns) {
      const result = totalOf(room, style, items, plan), at = `${col(j)}${i + 1}`;
      if (!Number.isFinite(result.total) || result.missing?.length) { missing.push(`${style}·${room.name}：${(result.missing || []).join('、')}`); continue; }
      const terms = result.parts.map((p) => p.price * p.n);
      if (!terms.length || terms.some((v) => !Number.isFinite(v))) { missing.push(`${style}·${room.name}缺少单价`); continue; }
      const formula = '=' + terms.join('+');
      values[at] = result.total; formulas[at] = formula;
      if (!same(cells[i][j]?.v, result.total) || cells[i][j]?.f !== formula) changes.push({ at, formula, expected: result.total, room: room.name, style });
    }
  }
  const totalRow = cells.findIndex((r) => String(r[0]?.v || '').startsWith('整套装修'));
  for (const { j, style } of columns) {
    const at = `${col(j)}${totalRow + 1}`, addresses = roomRows.map((r) => `${col(j)}${r}`);
    if (addresses.length !== rooms.filter((r) => !r.ext).length || addresses.some((a) => !Number.isFinite(values[a]))) continue;
    const expected = addresses.reduce((s, a) => s + values[a], 0), formula = '=' + addresses.join('+');
    values[at] = expected; formulas[at] = formula;
    if (cells[totalRow][j]?.f !== formula) changes.push({ at, formula, expected, room: '整套装修', style });
  }

  for (const row of [...roomRows, totalRow + 1]) {
    const cell = cells[row - 1][0], runs = docRoomLabelRuns(cell);
    if (!runs) continue;
    let offset = 0, boldDescription = false;
    for (const run of cell.rt || []) {
      if (offset + run.text.length > String(cell.v).indexOf('\n') + 1 && (run.style?.font_weight || cell.s?.font_weight) === 'bold') boldDescription = true;
      offset += run.text.length;
    }
    if (cell.s?.font_weight === 'bold' || boldDescription) formats.push({ at: `A${row}`, rich_text: runs, cell_styles: { ...cell.s, font_weight: 'normal' }, expected: cell.v });
  }
  return { ...sh, changes, formats, missing, values, formulas, roomRows, columns };
}

function docFurnitureLiveCells(plan) {
  if (!plan) return {};
  const out = { ...plan.values }, ratios = {};
  const at = (a) => { const m = a.match(/^([A-Z])(\d+)$/); return plan.cells[+m[2] - 1]?.[m[1].charCodeAt(0) - 65] || {}; };
  for (const [a, v] of Object.entries(out)) if (+at(a).v) ratios[a] = v / +at(a).v;
  for (let pass = 0; pass < 4; pass++) for (const [i, row] of plan.cells.entries()) for (const [j, c] of row.entries()) {
    const a = `${String.fromCharCode(65 + j)}${i + 1}`; if (!c.f || a in out) continue;
    const local = c.f.replace(/('[^']*'|[A-Za-z0-9_一-鿿]+)!\$?[A-Z]+\$?\d+/g, '');
    const ref = (local.match(/\$?[A-Z]\$?\d+/g) || []).map((r) => r.replace(/\$/g, '')).find((r) => r in ratios);
    if (ref && Number.isFinite(Number(c.v))) { out[a] = Number(c.v) * ratios[ref]; ratios[a] = ratios[ref]; }
  }
  return out;
}



































const CG_RARS = ["N", "R", "SR", "SSR"];
const isCollectGiftCell = (key) => /^cg-/.test(String(key));


const CG_COLLECT = [
  { key: "furn", typeId: 1, name: "家具", r: 0.1, share: 0.6, shareNote: "家具总进度 60%，套系分阶段 40%（ANC-352、353）", nodes: 20, spend: 0.6 },
  { key: "outfit", typeId: 2, name: "服装", r: 0.1, share: 0.7, shareNote: "服装总进度 70%，套装集齐 30%（ANC-350、351）", nodes: 30, spend: 0.3 },
  { key: "food", typeId: 3, name: "美食", life: true, lifeNote: "重复产出奖励（CollectionRepeatReward）" },
  { key: "garden", typeId: 4, name: "园艺", life: true, lifeNote: "品种套装奖励（CollectionSetReward）" },
  { key: "fish", typeId: 5, name: "鱼类", life: true, lifeNote: "重复产出奖励（CollectionRepeatReward）" },
];
const CG_SCORED = CG_COLLECT.filter((t) => !t.life);
const CG_LIFE_NOTE = "生活图鉴不设计收藏分：库上客户端、服务端只有家具、服装有里程碑（用户 2026-12-04）";

function collectionProgressCompute(plan, released) {
  if (!plan) return null;
  const types = Object.keys(plan.scores).map((key) => {
    const scores = Object.fromEntries(CG_RARS.map((rarity, i) => [rarity, plan.scores[key][i]]));
    const pool = Object.entries(plan.pools[key]);
    const sources = { released: pool.filter(([id]) => released[key].has(id)), all: pool };
    const scopes = Object.fromEntries(Object.entries(sources).map(([scope, items]) => {
      const counts = Object.fromEntries(CG_RARS.map((rarity) => [rarity, 0]));
      for (const [, rarity] of items) if (Object.hasOwn(counts, rarity)) counts[rarity]++;
      const pointsByItem = CG_RARS.flatMap(rarity => Array(counts[rarity]).fill(scores[rarity])).sort((a, b) => a - b);
      const cumulative = (values) => {
        let total = 0;
        return values.map(points => (total += points));
      };
      const lowFirst = cumulative(pointsByItem);
      const highFirst = cumulative(pointsByItem.slice().reverse());
      const score = lowFirst.at(-1) ?? 0;
      const reached = plan.nodes.filter(node => node.points <= score).length;
      return [scope, { counts, items: items.length, score, reached, next: plan.nodes[reached] ?? null,
        nodes: plan.nodes.map(({ points }) => points > score ? null : {
          estimate: Math.ceil(points * pointsByItem.length / score),
          min: highFirst.findIndex(sum => sum >= points) + 1,
          max: lowFirst.findIndex(sum => sum >= points) + 1,
        }),
      }];
    }));
    return { key, name: CG_SCORED.find(type => type.key === key).name, scores, scopes };
  });
  return { source: plan.source, nodes: plan.nodes, types };
}

const CG_GIFT = [
  { key: "outfit", tag: "Item.Category.Outfit", name: "服装", on: true },
  { key: "food", tag: "Item.Category.Life.Food", name: "菜品", on: true },
  { key: "plants", tag: "Item.Category.Life.Plants", name: "植物（种子、花）", on: true },
  { key: "fishIng", tag: "Item.Category.Ingredients.Fish", name: "食材-鱼", on: true },
  { key: "furn", tag: "Item.Category.Building", name: "家具", on: false, why: "服务端没登记家具父类，Gift 表这几行是死配置（Q-095）" },
];

const CG_GIFT_LEAF = { Life_Food: "Item.Category.Life.Food", Life_Plants: "Item.Category.Life.Plants", Ingredients_Fish: "Item.Category.Ingredients.Fish" };
const CG_GIFT_FAMILY = { 1: "Item.Category.Outfit" };
const CG_GIFT_PLAN_FAMILY = { 1: "outfit", 5: "furn" };


const cgNodeCurve = (n, gamma) => (n >= 1 && gamma > 0 ? Array.from({ length: n }, (_, i) => (i === n - 1 ? 1 : ((i + 1) / n) ** gamma)) : []);

function cgNodeRound(x) {
  if (!Number.isFinite(x) || x <= 0) return 0;
  if (x < 100) return Math.max(1, cgPretty(x));
  const u = x < 1000 ? 50 : 100;
  return Math.max(u, Math.round(x / u) * u);
}

const cgNodeNext = (x) => (x < 100 ? cgPrettyNext(x) : x + (x < 1000 ? 50 : 100));
const CG_NODE_KIND = { small: "普通", big: "大节点", top: "集齐大奖" };
const CG_NODE_EXTRA = { small: "", big: "专属称号（Title，资源待定）", top: "专属称号 + 头像框或专属家具 / 服装（资源待定）" };
const CG_DIA_RMB = 0.1; // ANC-239：1 盐晶石 = 0.1 元（只用于和对标比大小）

const CG_BENCH = [
  { game: "无限暖暖", track: "图鉴评分（服装与收集物合计）", nodes: "59 档（早期上限 5,900 分，每 100 分一档，后续版本追加）", basis: "积分，按稀有度给分", pos: "首档约 1.7%", extra: "每 10 档发称号；名片来自收集等级", paid: "普通档 30 钻，每 5 档另加 1 抽，每 10 档 100 钻；到 5,900 分约 23.7 抽", proof: "已查证（120 钻 = 1 抽；约 12 元 / 抽为推测）" },
  { game: "鸣潮", track: "数据坞（声骸图鉴）", nodes: "30 级", basis: "经验，品质越高越多（10 / 10 / 15 / 20）", pos: "—", extra: "无外观；大节点是功能解锁（COST 上限、五星概率）", paid: "多数级 40 星声，第 1 / 5 / 8 / 15 级 80；30 级约 8.5 抽", proof: "结构已查证；星声数为摘要；合计为推算" },
  { game: "碧蓝航线", track: "收藏奖励（按船系 18 组）", nodes: "每组 3 档", basis: "组内合计星数", pos: "末档接近全组满突破", extra: "第 2～3 档：船模家具、设备、奖励限定舰", paid: "10 组各一档 50 钻，合计 500 钻", proof: "已查证" },
  { game: "阴阳师", track: "式神图鉴", nodes: "3 档", basis: "件数", pos: "10 个 / 30 个 / 全收集", extra: "末档：成就、头像框", paid: "勾玉 50（另有分享 3 × 50）", proof: "已查证（2017 年资料）" },
  { game: "闪耀暖暖", track: "图鉴积分（服装、美甲、妆容等）", nodes: "119 → 209 级（随版本追加）", basis: "积分：部件 24 / 8 / 4 / 2，套装 240 / 100 / 30", pos: "—", extra: "每次扩级新增头像框或称号", paid: "查不到", proof: "积分表官方已查证；189、209 级来自第三方" },
  { game: "心动小镇", track: "收藏分 3 轨：特色家具、服装造型、其他收藏", nodes: "查不到", basis: "积分", pos: "—", extra: "7 套特殊家具；服装收藏分 800 解锁「保存搭配」；收藏家徽章 200 / 1,000 / 4,000 / 8,000 分", paid: "金币、满愿星，数量查不到", proof: "部分查证" },
  { game: "星露谷物语", track: "博物馆捐赠", nodes: "13 档", basis: "件数（95 件）", pos: "首档约 5%，末档 100%", extra: "第 60 件关键道具；全收集星之果实 + 成就", paid: "无付费货币", proof: "摘要" },
];
const CG_BENCH_RULES = [
  "节点：稀疏型 3～13 档；等级型 30～200 多档，每档小额，每 5 或 10 档一个大节点。",
  "门槛普遍是按稀有度加权的积分；版本更新提高上限、追加档位，已有档位不变。",
  "大节点约为普通档的 2～5 倍；普通档约 0.25 抽，大节点 0.5～1 抽，整条 8.5～24 抽（按 12～16 元 / 抽约 100～380 元）。",
  "大节点和末档都配称号、头像框、名片、家具或功能解锁；参照游戏没有一款只发付费货币。",
];

const CG_DEFAULTS = { saltRate: 40, sellMult: 4, scoreStar: 400, affPerMin: 1, affMin: 1, affMax: 30, tierStat: 1, rarStep: 1.5, affCurve: 0.5,
  msGamma: 1.5, msBigEvery: 5, msBigW: 4, msTopW: 8, p50Daily: 21000, selfExpr: 0.7 };
const CG_LABELS = {
  saltRate: "1 盐晶石等值星钱（ANC-348 = 40）",
  sellMult: "没有买价时星钱等值 = 回收价 × 本值（ANC-403：回收价 = 购买价 ÷ 4；D-285 ②）",
  scoreStar: "1 收藏分对应的星钱等值（KP-006 原 40；用户 12-04 要求降低数字，AI 推荐 400 = 分数 ÷ 10；节点盐晶石不随它变）",
  affPerMin: "每分钟时间价值的好感（ANC-273：5 分钟活跃价值的礼物 = 5 点）",
  affMin: "单件礼物好感下限（ANC-274）",
  affMax: "单件礼物好感上限（ANC-275）",
  tierStat: "档位建议值取法（1 = 档内均值：每种资源总的收藏分 / 好感与价值对齐；2 = 档内中位数）",
  rarStep: "相邻稀有度建议值至少相差的倍数（再向上取整齐数；1 = 只要递增）",
  affCurve: "送礼感受曲线指数 α（好感 = 5 ×（时间价值 × 每分钟好感 ÷ 5）^α；1 = 按价值线性，越小越平）",
  msGamma: "里程碑门槛曲线指数 γ（第 i 个 = 最高节点 ×（i ÷ 节点数）^γ；1 = 等距，越大前段越密）",
  msBigEvery: "每几个节点放一个大节点（对标每 5 或 10 档）",
  msBigW: "大节点盐晶石 = 普通节点 × 本值（对标 2～5 倍）",
  msTopW: "集齐大奖盐晶石 = 普通节点 × 本值",
  p50Daily: "P50 每日重复星钱收入（ANC-314；只用来估节点约第几天）",
  selfExpr: "P50 星钱花在自我表达的比例（D-075 标准玩家 70%；只用来估天数）",
};
const CG_AFF_ANCHOR = 5; // ANC-273：5 分钟活跃价值的礼物 = 5 点；感受曲线经过这一点
const cgCell = (k) => `cg-${k}`;
const cgCollectCell = (what, key) => `cg-${what}-${key}`; // cm 收藏分系数 / r 返还率 / share 总进度占比 / top 最高节点占比
const cgGiftCell = (key) => `cg-am-${key}`;

function collectGiftParams() {
  const out = Object.entries(CG_DEFAULTS).map(([k, v]) => [cgCell(k), { v, label: `图鉴好感 · ${CG_LABELS[k]}` }]);
  for (const t of CG_SCORED) {
    out.push([cgCollectCell("cm", t.key), { v: 1, label: `图鉴好感 · ${t.name}图鉴 · 收藏分性价比系数（1 = 与基准同价值同分）` }]);
    out.push([cgCollectCell("r", t.key), { v: t.r, label: `图鉴好感 · ${t.name}图鉴 · 返还率 r（总奖励盐晶石 ÷ 收藏分）` }]);
    out.push([cgCollectCell("share", t.key), { v: t.share, label: `图鉴好感 · ${t.name}图鉴 · 总进度占奖励池比例` }]);
    out.push([cgCollectCell("top", t.key), { v: 1, label: `图鉴好感 · ${t.name}图鉴 · 最高节点占可获得物品总分比例` }]);
    out.push([cgCollectCell("nodes", t.key), { v: t.nodes, label: `图鉴好感 · ${t.name}图鉴 · 里程碑节点数（对标后 AI 初版）` }]);
    out.push([cgCollectCell("spend", t.key), { v: t.spend, label: `图鉴好感 · ${t.name}图鉴 · 自我表达花费里本类占比（D-075；只用来估天数）` }]);
  }
  for (const g of CG_GIFT) out.push([cgGiftCell(g.key), { v: 1, label: `图鉴好感 · 送${g.name} · 好感性价比系数（1 = 与基准同价值同好感）` }]);
  return out;
}

function collectGiftValueValid(key, value) {
  if (!Number.isFinite(value) || value < 0) return false;
  if (/^cg-(r|share|spend)-/.test(key)) return value <= 1;
  if (/^cg-top-/.test(key)) return value > 0 && value <= 1;
  if (/^cg-nodes-/.test(key)) return Number.isInteger(value) && value >= 1 && value <= 200;
  if (key === cgCell("msGamma")) return value > 0 && value <= 4;
  if (key === cgCell("msBigEvery")) return Number.isInteger(value) && value >= 1;
  if (key === cgCell("msBigW") || key === cgCell("msTopW")) return value >= 1;
  if (key === cgCell("selfExpr")) return value <= 1;
  if (key === cgCell("affMin")) return true;
  if (key === cgCell("tierStat")) return value === 1 || value === 2;
  if (key === cgCell("rarStep")) return value >= 1;
  if (key === cgCell("affCurve")) return value > 0 && value <= 1;
  return value > 0;
}

function cgMedian(xs) {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}


const CG_MANT = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8];
const CG_LADDER_NOTE = "1、2、3、4、5、6、7、8、10、12、15、20、25、30、40、50、60、70、80、100、120、150 …";
const cgDecade = (k) => (k <= 0 ? [1, 2, 3, 4, 5, 6, 7, 8] : CG_MANT.map((m) => Math.round(m * 10 ** k)));
const cgAround = (x) => { const k = Math.max(0, Math.floor(Math.log10(x) + 1e-12)); return [...new Set([...cgDecade(k - 1), ...cgDecade(k), ...cgDecade(k + 1)])].sort((a, b) => a - b); };

function cgPretty(x) {
  if (!Number.isFinite(x) || x <= 0) return NaN;
  if (x <= 1) return 1;
  let best = 1, d = Infinity;
  for (const c of cgAround(x)) { const e = Math.abs(Math.log(c / x)); if (e < d - 1e-12 || (Math.abs(e - d) <= 1e-12 && c > best)) { best = c; d = e; } }
  return best;
}
const cgPrettyCeil = (x) => (!Number.isFinite(x) ? NaN : x <= 1 ? 1 : cgAround(x).find((c) => c >= x - 1e-9));
const cgPrettyNext = (x) => (!Number.isFinite(x) ? NaN : x < 1 ? 1 : cgAround(x).find((c) => c > x + 1e-9));
function cgPrettyFloor(x) { if (!Number.isFinite(x) || x < 1) return 0; const a = cgAround(x).filter((c) => c <= x + 1e-9); return a[a.length - 1]; }
function cgPrettyPrev(x) { if (!Number.isFinite(x) || x <= 1) return 0; const a = cgAround(x).filter((c) => c < x - 1e-9); return a[a.length - 1] ?? 0; }

function cgTopNode(x) {
  if (!Number.isFinite(x) || x < 1) return 0;
  const p = cgPrettyFloor(x);
  if (p >= x * 0.95) return p;
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(x) + 1e-12) - 1);
  return Math.floor(x / unit + 1e-9) * unit;
}

const cgAffCurve = (aLin, alpha) => (Number.isFinite(aLin) && aLin > 0 ? CG_AFF_ANCHOR * (aLin / CG_AFF_ANCHOR) ** alpha : NaN);

const cgAffCost = (points, P) => CG_AFF_ANCHOR * (points / CG_AFF_ANCHOR) ** (1 / P.affCurve) / P.affPerMin * P.T;

function cgPick(xs, stat) {
  const a = xs.filter(Number.isFinite);
  const mean = a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN, med = cgMedian(a);
  return { mean, med, pick: stat === 2 ? med : mean };
}





function cgRise(tiers, step, lo, hi) {
  const up = (v) => Math.max(cgPrettyCeil(v * step), cgPrettyNext(v));
  const down = (v) => Math.min(cgPrettyFloor(v / step), cgPrettyPrev(v));
  const has = (x) => Number.isFinite(x.pick);
  const keep = (x) => x.needed || x.cur != null;
  const tag = (x) => (x.needed ? "外推（有物品无价格）" : x.cur != null ? "外推（无物品，保留现有行）" : "外推（无物品）");
  for (const x of tiers) { x.pretty = has(x) ? Math.min(hi, Math.max(lo, cgPretty(x.pick))) : NaN; x.sug = x.pretty; x.raised = null; x.capped = null; x.extra = ""; x.floor = false; }
  const i0 = tiers.findIndex(has);
  if (i0 < 0) return;

  const lift = (from) => {
    for (let i = from + 1; i < tiers.length; i++) {
      const x = tiers[i], need = up(tiers[i - 1].sug);
      if (has(x)) x.sug = Math.max(x.pretty, need); else { x.sug = need; x.extra = tag(x); }
    }
  };

  const cap = (from) => {
    let ceil = Infinity;
    for (let i = tiers.length - 1; i >= from; i--) {
      const x = tiers[i];
      if (!Number.isFinite(x.sug)) continue;
      const lim = Math.min(hi, ceil);
      if (x.sug > lim) {
        if (!has(x) && !keep(x)) { x.sug = NaN; x.extra = "放不下（超上限），不配"; continue; }
        x.sug = Math.max(lo, lim >= lo ? cgPrettyFloor(lim) || lo : lo);
      }
      ceil = down(x.sug);
    }
  };
  lift(i0); cap(i0);
  for (let i = i0 - 1; i >= 0; i--) {
    const x = tiers[i], v = down(tiers[i + 1].sug);
    if (v >= lo && v > 0) { x.sug = v; x.extra = tag(x); continue; }
    const j = tiers.slice(0, i + 1).findIndex(keep);
    if (j >= 0) {
      for (let k = j; k <= i; k++) tiers[k].sug = NaN;
      const b = tiers[j];
      b.sug = lo; b.floor = true; b.extra = b.needed ? "有物品无价格，向下放不下，取下限" : "无物品，保留现有行，取下限";
      lift(j); cap(j);
    }
    break;
  }
  for (const x of tiers) if (has(x)) { x.raised = x.sug > x.pretty ? x.pretty : null; x.capped = x.sug < x.pretty ? x.pretty : null; }
}
const cgDiamonds = (reward) => (reward || []).reduce((s, x) => s + (x.t === "Currency" && x.id === "Diamond" ? x.n : 0), 0);
const cgCoins = (reward) => (reward || []).reduce((s, x) => s + (x.t === "Currency" && x.id === "Coin" ? x.n : 0), 0);

function cgServerGift(item, giftRows, subtypeNo) {
  const byTag = (tag) => giftRows.find((g) => g.type === tag && g.rar === item.rar);
  for (const st of item.sub) if (CG_GIFT_LEAF[st]) { const g = byTag(CG_GIFT_LEAF[st]); if (g) return g; }
  for (const st of item.sub) { const seg = Math.trunc((subtypeNo[st] ?? 0) / 10000); if (CG_GIFT_FAMILY[seg]) { const g = byTag(CG_GIFT_FAMILY[seg]); if (g) return g; } }
  return null;
}

function cgGiftGroup(item, subtypeNo) {
  for (const st of item.sub) if (CG_GIFT_LEAF[st]) return CG_GIFT.find((g) => g.tag === CG_GIFT_LEAF[st]).key;
  for (const st of item.sub) { const seg = Math.trunc((subtypeNo[st] ?? 0) / 10000); if (CG_GIFT_PLAN_FAMILY[seg]) return CG_GIFT_PLAN_FAMILY[seg]; }
  return "";
}


function cgApplyRules(tiers,rules,step,lo,hi){
  let prev;
  for(const x of tiers){
    x.uid=x.typeId!=null?'cg:'+x.typeId+'-'+x.rar+':收藏分:':'cg:'+x.curId+':好感:';
    x.baseSug=x.sug;
    if(!x.needed||!Number.isFinite(x.sug))continue;
    const rule=rules?.[x.uid];
    x.locked=rule?.mode==='fixed';
    x.floor=prev?Math.max(cgPrettyCeil(prev.sug*step),cgPrettyNext(prev.sug)):lo;
    x.ruleLabel=rule?.label;
    if(rule?.mode==='ratio')x.sug=Math.round(x.baseSug*rule.factor);
    if(rule?.mode==='offset')x.sug=x.baseSug+rule.delta;
    if(x.locked)x.sug=rule.value;
    if(x.sug<x.floor&&!x.locked&&(rule||prev?.baseSug!==prev?.sug)){x.raised=x.sug;x.sug=x.floor;}
    x.constraint=prev?prev.rar+' '+prev.sug+' × '+step+'，本档至少 '+x.floor:'本档至少 '+lo;
    if((rule||prev?.baseSug!==prev?.sug)&&(x.sug<x.floor||x.sug>hi||!Number.isSafeInteger(x.sug)))
      x.problem=x.rar+' '+x.sug+' 与递增或上下限冲突，'+x.constraint+(Number.isFinite(hi)?'，最多 '+hi:'');
    prev=x;
  }
}
function collectGiftCompute(D, cell, priceOf, opts = {}) {
  const num = (k) => { const v = Number(cell(k)); return Number.isFinite(v) ? v : NaN; };
  const P = Object.fromEntries(Object.keys(CG_DEFAULTS).map((k) => [k, num(cgCell(k))]));
  P.T = Number(opts.T);
  const errors = [];
  if (!(P.T > 0)) errors.push("T（定价基准每分钟星钱 B2）无效，无法折时间价值");
  if (P.tierStat !== 1 && P.tierStat !== 2) errors.push("档位建议值取法只能是 1（均值）或 2（中位数）");
  for (const k of ["saltRate", "sellMult", "scoreStar", "affPerMin"]) if (!(P[k] > 0)) errors.push(`${CG_LABELS[k]} 须为正数`);
  if (!(P.rarStep >= 1)) errors.push("相邻稀有度倍数须 ≥ 1");
  if (!(P.affCurve > 0 && P.affCurve <= 1)) errors.push("送礼感受曲线指数 α 须在 0～1 之间（1 = 按价值线性）");
  if (!(P.affMax >= 1) || !(P.affMin >= 0) || P.affMin > P.affMax) errors.push("好感上下限无效（上限须 ≥ 1 且不小于下限）");
  if (!(P.msGamma > 0 && P.msGamma <= 4)) errors.push("里程碑门槛曲线指数 γ 须在 0～4 之间");
  if (!(Number.isInteger(P.msBigEvery) && P.msBigEvery >= 1)) errors.push("大节点间隔须为正整数");
  if (!(P.msBigW >= 1) || !(P.msTopW >= 1)) errors.push("大节点、集齐大奖倍数须 ≥ 1");
  const T = CG_COLLECT.map((t) => ({ ...t, cm: num(cgCollectCell("cm", t.key)), rr: num(cgCollectCell("r", t.key)), sh: num(cgCollectCell("share", t.key)), top: num(cgCollectCell("top", t.key)),
    nn: num(cgCollectCell("nodes", t.key)), sp: num(cgCollectCell("spend", t.key)), cfg: (D.types || []).find((x) => x.id === t.typeId) || null }));
  for (const t of T.filter((x) => !x.life)) if (!(Number.isInteger(t.nn) && t.nn >= 1 && t.nn <= 200)) errors.push(`${t.name}图鉴里程碑节点数须为 1～200 的整数`);
  const G = CG_GIFT.map((g) => ({ ...g, am: num(cgGiftCell(g.key)) }));

  const tabGroupsOf = new Map();
  for (const tab of D.tabs || []) if (!tab.isAll) for (const st of tab.sub) { if (!tabGroupsOf.has(st)) tabGroupsOf.set(st, new Set()); tabGroupsOf.get(st).add(tab.group); }
  const typeOfTabGroup = new Map(T.filter((t) => t.cfg).map((t) => [t.cfg.tabGroup, t]));
  const ruleCur = new Map((D.scoreRule || []).map((r) => [`${r.typeId}|${r.rar}`, r.score]));
  const giftRows = D.gift || [], subNo = D.subtype || {};

  const items = Object.entries(D.items || {}).map(([id, it]) => {
    const p = priceOf(id) || null;
    const raw = p && Number.isFinite(p.price) && p.price > 0 ? (p.cur === "盐晶石" ? p.price * P.saltRate : p.price) : NaN;
    const B = p?.kind === "sell" ? raw * P.sellMult : raw;
    const minutes = B / P.T;
    const groups = new Set();
    for (const st of it.sub) for (const g of tabGroupsOf.get(st) || []) groups.add(g);
    const ctypes = [...groups].map((g) => typeOfTabGroup.get(g)).filter(Boolean);
    const gift = it.gift ? cgGiftGroup(it, subNo) : "";
    const gg = G.find((g) => g.key === gift);
    const cur = it.gift ? cgServerGift(it, giftRows, subNo) : null;

    return { id, ...it, p, B, minutes, live: p ? p.live !== false : false, ctypes: ctypes.map((t) => t.key), hidden: !it.col && ctypes.length > 0, orphan: it.col && !ctypes.length,
      plan: Object.fromEntries(ctypes.filter((t) => !t.life).map((t) => [t.key, B / P.scoreStar * t.cm])),
      giftGroup: gift, aLin: gg ? minutes * P.affPerMin * gg.am : NaN, aPlan: gg ? cgAffCurve(minutes * P.affPerMin, P.affCurve) * gg.am : NaN,
      aCur: cur ? (cur.affection || 0) : 0, giftRow: cur ? cur.id : null };
  });
  const validRar = (r) => CG_RARS.includes(r);


  const scoreTiers = [];
  const okStep = P.rarStep >= 1 ? P.rarStep : 1;
  for (const t of T.filter((x) => !x.life)) {
    const tiers = CG_RARS.map((rar) => {
      const all = items.filter((x) => x.ctypes.includes(t.key) && x.rar === rar);
      const priced = all.filter((x) => Number.isFinite(x.plan[t.key]));
      const live = priced.filter((x) => x.live);
      const basis = live.length ? live : priced;
      const { mean, med, pick } = cgPick(basis.map((x) => x.plan[t.key]), P.tierStat);
      return { type: t.key, typeId: t.typeId, rar, n: all.length, needed: all.length > 0, priced: priced.length, live: live.length, basis: live.length ? "可获得" : priced.length ? "全部有价" : all.length ? "无价格" : "无物品",
        thin: basis.length > 0 && basis.length < 3, medB: cgMedian(basis.map((x) => x.B)), min: basis.length ? Math.min(...basis.map((x) => x.plan[t.key])) : NaN, max: basis.length ? Math.max(...basis.map((x) => x.plan[t.key])) : NaN,
        mean, med, pick, cur: ruleCur.get(`${t.typeId}|${rar}`) ?? null };
    });
    cgRise(tiers, okStep, 1, Infinity);
    cgApplyRules(tiers, opts.rules, okStep, 1, Infinity);
    scoreTiers.push(...tiers);
  }
  const tierOf = (type, rar) => scoreTiers.find((x) => x.type === type && x.rar === rar);

  const giftTiers = [];
  const affLo = Math.max(1, Number.isFinite(P.affMin) ? P.affMin : 1), affHi = Math.max(affLo, cgPrettyFloor(Number.isFinite(P.affMax) ? P.affMax : 30));
  for (const g of G) {
    const tiers = CG_RARS.map((rar) => {
      const all = items.filter((x) => x.gift && x.giftGroup === g.key && x.rar === rar);
      const priced = all.filter((x) => Number.isFinite(x.aPlan));
      const live = priced.filter((x) => x.live);
      const basis = live.length ? live : priced;
      const { mean, med, pick } = cgPick(basis.map((x) => x.aPlan), P.tierStat);
      const row = giftRows.find((r) => r.type === g.tag && r.rar === rar);
      return { group: g.key, tag: g.tag, rar, on: g.on, n: all.length, needed: all.length > 0, priced: priced.length, live: live.length, basis: live.length ? "可获得" : priced.length ? "全部有价" : all.length ? "无价格" : "无物品",
        thin: basis.length > 0 && basis.length < 3, medB: cgMedian(basis.map((x) => x.B)), min: basis.length ? Math.min(...basis.map((x) => x.aPlan)) : NaN, max: basis.length ? Math.max(...basis.map((x) => x.aPlan)) : NaN,
        mean, med, pick: Number.isFinite(pick) ? Math.min(affHi, Math.max(affLo, pick)) : NaN, clamped: Number.isFinite(pick) && (pick < affLo || pick > affHi),
        cur: row ? row.affection : null, curId: row ? row.id : null, returnGift: row?.returnGift || null };
    });
    cgRise(tiers, okStep, affLo, affHi);
    cgApplyRules(tiers, opts.rules, okStep, affLo, affHi);
    giftTiers.push(...tiers);
  }
  const giftTierOf = (group, rar) => giftTiers.find((x) => x.group === group && x.rar === rar);
  const lifeKey = new Set(T.filter((t) => t.life).map((t) => t.key));
  for (const x of items) {
    x.sTier = Object.fromEntries(x.ctypes.map((k) => [k, lifeKey.has(k) ? 0 : validRar(x.rar) ? (tierOf(k, x.rar)?.sug ?? NaN) : 0]));
    x.sCur = Object.fromEntries(x.ctypes.map((k) => [k, validRar(x.rar) ? (ruleCur.get(`${T.find((t) => t.key === k).typeId}|${x.rar}`) ?? 0) : 0]));
    const gt = x.gift && validRar(x.rar) ? giftTierOf(x.giftGroup, x.rar) : null;
    x.aTier = gt && gt.on ? gt.sug : gt ? NaN : 0;
    x.aTierOff = gt && !gt.on ? gt.sug : NaN;
  }

  const collect = T.map((t) => {
    const life = !!t.life;
    const all = items.filter((x) => x.ctypes.includes(t.key));
    const live = all.filter((x) => x.live);
    const livePriced = live.filter((x) => Number.isFinite(x.B));
    const rarNone = all.filter((x) => !validRar(x.rar));

    const lpv = livePriced.filter((x) => validRar(x.rar));
    const tv = (x) => (Number.isFinite(x.sTier[t.key]) ? x.sTier[t.key] : 0);
    const sPlan = life ? 0 : lpv.reduce((s, x) => s + x.plan[t.key], 0);
    const sTier = live.reduce((s, x) => s + tv(x), 0), sTierP = lpv.reduce((s, x) => s + tv(x), 0);
    const sCur = live.reduce((s, x) => s + x.sCur[t.key], 0), sCurP = lpv.reduce((s, x) => s + x.sCur[t.key], 0);
    const bLive = lpv.reduce((s, x) => s + x.B, 0);
    const minLive = lpv.reduce((s, x) => s + x.minutes, 0);
    const devAbs = life ? 0 : lpv.reduce((s, x) => s + Math.abs(tv(x) - x.plan[t.key]), 0);

    const valDia = lpv.reduce((s, x) => s + x.B * (life ? 1 : t.cm), 0) / P.saltRate;
    const noneLiveB = livePriced.filter((x) => !validRar(x.rar)).reduce((s, x) => s + x.B, 0);
    const ms = (D.milestone || []).filter((m) => t.cfg && m.group === t.cfg.rewardGroup).sort((a, b) => a.num - b.num);
    const msDia = ms.reduce((s, m) => s + cgDiamonds(m.reward), 0), msCoin = ms.reduce((s, m) => s + cgCoins(m.reward), 0);
    const rep = (D.repeat || []).filter((r) => r.typeId === t.typeId);
    const repDia = live.reduce((s, x) => s + rep.filter((r) => r.rar === x.rar).reduce((a, r) => a + cgDiamonds(r.reward), 0), 0);
    const repCoin = live.reduce((s, x) => s + rep.filter((r) => r.rar === x.rar).reduce((a, r) => a + cgCoins(r.reward), 0), 0);
    const sets = (D.set || []).filter((r) => r.typeId === t.typeId);
    const setDia = sets.reduce((s, r) => s + cgDiamonds(r.reward), 0), setCoin = sets.reduce((s, r) => s + cgCoins(r.reward), 0);
    const old = (D.oldReward || []).filter((r) => t.cfg && r.group === t.cfg.rewardGroup);
    const curDia = msDia + repDia + setDia, curCoin = msCoin + repCoin + setCoin;





    const diaPerScore = P.scoreStar / P.saltRate;
    const topS = life ? 0 : sTier * (Number.isFinite(t.top) ? t.top : 1);
    const topN = cgTopNode(topS);

    const freeS = life ? 0 : live.filter((x) => x.p && x.p.cur !== "盐晶石" && Number.isFinite(x.B)).reduce((s, x) => s + tv(x), 0);
    const rate = life ? NaN : P.p50Daily * P.selfExpr * t.sp / P.scoreStar;
    const nodes = [];
    let warn = "";
    if (!life && topN >= 1 && Number.isInteger(t.nn) && t.nn >= 1 && errors.length === 0) {
      const build = (n) => {
        const nums = [];
        for (const [i, f] of cgNodeCurve(n, P.msGamma).entries()) {
          let v = i === n - 1 ? topN : cgNodeRound(topN * f);
          if (nums.length && !(v > nums[nums.length - 1])) v = cgNodeNext(nums[nums.length - 1]);
          if (i < n - 1 && !(v < topN)) return null;
          nums.push(v);
        }
        return nums;
      };
      let n = t.nn, nums = build(n);
      while (!nums && n > 1) nums = build(--n);
      if (n < t.nn) warn = `最高节点只有 ${topN} 分，排不下 ${t.nn} 个节点，按 ${n} 个`;
      const kindOf = (i) => (i === n - 1 ? "top" : (i + 1) % P.msBigEvery === 0 ? "big" : "small");
      const wOf = { small: 1, big: P.msBigW, top: P.msTopW };
      const kinds = nums.map((_, i) => kindOf(i));
      const budget = topN * diaPerScore * t.rr * t.sh;
      const unit = budget / kinds.reduce((s, k) => s + wOf[k], 0);
      const seqOf = (m) => kinds.map((k) => cgPretty(Math.max(1, unit * wOf[k] * m)));
      let best = null;
      for (let k = 0; k <= 15; k++) for (const m of k ? [1 + k / 100, 1 - k / 100] : [1]) {
        const seq = seqOf(m), err = Math.abs(seq.reduce((s, v) => s + v, 0) - budget);
        if (!best || err < best.err - 1e-9) best = { seq, err };
      }
      nums.forEach((num, i) => nodes.push({ num, reward: best.seq[i], rawReward: unit * wOf[kinds[i]], kind: kinds[i], extra: CG_NODE_EXTRA[kinds[i]],
        free: num <= freeS, day: num <= freeS && rate > 0 ? Math.max(1, Math.ceil(num / rate - 1e-9)) : null }));
    }
    const planDia = nodes.reduce((s, n) => s + n.reward, 0);
    const msIds = ms.map((m) => m.id);
    const nextBase = msIds.length ? Math.max(...msIds) : (t.cfg ? t.cfg.rewardGroup * 1000 : 0);
    const ids = nodes.map((_, i) => (i < msIds.length ? { id: msIds[i], isNew: false } : { id: nextBase + (i - msIds.length + 1), isNew: true }));
    nodes.forEach((x, i) => { x.id = ids[i].id; x.isNew = ids[i].isNew; });
    return { key: t.key, typeId: t.typeId, name: t.name, cfg: t.cfg, life, lifeNote: t.lifeNote || "", cm: t.cm, r: t.rr, share: t.sh, top: t.top, shareNote: t.shareNote || "",
      n: all.length, live: live.length, livePriced: livePriced.length, hidden: all.filter((x) => x.hidden).length, hiddenLive: live.filter((x) => x.hidden).length, unpriced: all.length - all.filter((x) => Number.isFinite(x.B)).length, rarNone: rarNone.length,
      rarNoneLive: rarNone.filter((x) => x.live).length,
      sPlan, sTier, sTierP, sCur, sCurP, bLive, minLive, noneLiveB, lpv: lpv.length,
      effPlan: !life && bLive > 0 ? sTierP / bLive * 1000 : NaN, effExact: !life && bLive > 0 ? sPlan / bLive * 1000 : NaN, effCur: !life && bLive > 0 ? sCurP / bLive * 1000 : NaN,
      perMinPlan: !life && minLive > 0 ? sTierP / minLive : NaN, perMinExact: !life && minLive > 0 ? sPlan / minLive : NaN, perMinCur: !life && minLive > 0 ? sCurP / minLive : NaN,
      target: life ? NaN : P.T / P.scoreStar * t.cm,
      dev: sPlan > 0 ? devAbs / sPlan : NaN,
      cur: { milestone: ms, msDia, msCoin, repDia, repCoin, setDia, setCoin, sets: sets.length, old, dia: curDia, coin: curCoin,

        r: valDia > 0 ? (curDia + curCoin / P.saltRate) / valDia : NaN, msTop: ms.length ? ms[ms.length - 1].num : 0, msReach: sCur },
      plan: { nodes, dia: planDia, pool: life ? 0 : sTier * diaPerScore * t.rr, topS, topN: nodes.length ? topN : 0, want: life ? 0 : t.nn, warn, freeS, rate, spend: t.sp,
        budget: nodes.length ? topN * diaPerScore * t.rr * t.sh : 0,
        reuse: ms.slice(0, nodes.length).map((m) => m.id), drop: ms.slice(nodes.length).map((m) => m.id), add: nodes.filter((x) => x.isNew).map((x) => x.id) } };
  });

  const lv = (D.affLevel || []).slice().sort((a, b) => a.lv - b.lv);
  const lvAff = (n) => lv.find((x) => x.lv === n)?.aff ?? NaN;
  const daily = (D.affLimit || []).find((x) => x.sort === "DailyIntr")?.limit ?? NaN;
  const gifts = G.map((g) => {
    const all = items.filter((x) => x.gift && x.giftGroup === g.key);
    const live = all.filter((x) => x.live && Number.isFinite(x.B) && validRar(x.rar));
    const effNow = all.filter((x) => x.aCur > 0).length;
    const tierVal = (x) => (g.on ? x.aTier : x.aTierOff);
    const bSum = live.reduce((s, x) => s + x.B, 0), mSum = live.reduce((s, x) => s + x.minutes, 0);
    const aPlan = live.reduce((s, x) => s + (Number.isFinite(tierVal(x)) ? tierVal(x) : 0), 0);
    const aCur = live.reduce((s, x) => s + x.aCur, 0);
    const sorted = live.slice().sort((a, b) => a.B - b.B);
    const typical = sorted.length ? sorted[(sorted.length - 1) >> 1] : null;
    const tA = typical ? tierVal(typical) : NaN;
    return { key: g.key, tag: g.tag, name: g.name, on: g.on, why: g.why || "", am: g.am, n: all.length, live: live.length, effNow,
      effPlan: bSum > 0 ? aPlan / bSum * 1000 : NaN, effCur: bSum > 0 ? aCur / bSum * 1000 : NaN,
      perMinPlan: mSum > 0 ? aPlan / mSum : NaN, perMinCur: mSum > 0 ? aCur / mSum : NaN, target: P.affPerMin * g.am,
      b5: g.am > 0 && errors.length === 0 ? cgAffCost(5 / g.am, P) : NaN, typical: typical ? { id: typical.id, name: typical.name, rar: typical.rar, B: typical.B, a: tA, aCur: typical.aCur } : null,
      costLv10: typical && tA > 0 ? Math.ceil(lvAff(10) / tA) * typical.B : NaN, costLv20: typical && tA > 0 ? Math.ceil(lvAff(20) / tA) * typical.B : NaN,
      giftsLv10: tA > 0 ? Math.ceil(lvAff(10) / tA) : NaN };
  });
  const noGroup = items.filter((x) => x.gift && !x.giftGroup);
  const noGroupBy = {};
  for (const x of noGroup) { const k = x.t; noGroupBy[k] = (noGroupBy[k] || 0) + 1; }
  const affDia = (D.affReward || []).reduce((s, r) => s + r.diamond, 0);
  const orphanBy = {};
  for (const x of items) if (x.orphan) orphanBy[x.t] = (orphanBy[x.t] || 0) + 1;

  const gaps = [...scoreTiers.filter((x) => x.needed && !Number.isFinite(x.sug)).map((x) => `${T.find((t) => t.key === x.type).name}图鉴 ${x.rar} 档有 ${x.n} 件但都没有价格`),
    ...giftTiers.filter((x) => x.needed && x.on && !Number.isFinite(x.sug)).map((x) => `送${G.find((g) => g.key === x.group).name} ${x.rar} 档有 ${x.n} 件但都没有价格`)];

  const guessed = [...scoreTiers.filter((x) => x.needed && !Number.isFinite(x.pick) && Number.isFinite(x.sug)).map((x) => `${T.find((t) => t.key === x.type).name}图鉴 ${x.rar} 档 ${x.n} 件没有价格，按相邻档外推为 ${x.sug}`),
    ...giftTiers.filter((x) => x.needed && x.on && !Number.isFinite(x.pick) && Number.isFinite(x.sug)).map((x) => `送${G.find((g) => g.key === x.group).name} ${x.rar} 档 ${x.n} 件没有价格，按相邻档外推为 ${x.sug}`)];

  return { P, errors, gaps, guessed, items, scoreTiers, giftTiers, collect, gifts, noGroup: noGroup.length, noGroupBy, orphanBy, lv, daily, affDia,
    param: D.param || {}, giftModify: D.giftModify || [] };
}

const cgRound1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);

function cgTierNote(x) {
  if(x.problem||x.ruleLabel)return x.problem||x.ruleLabel;
  if (x.extra) return x.extra;
  if (!Number.isFinite(x.sug)) return x.needed ? "无价格" : "无物品";
  const s = [];
  if (x.clamped) s.push("已限幅");
  if (Number.isFinite(x.raised)) s.push(`整齐数 ${x.raised}，按稀有度递增抬高`);
  if (Number.isFinite(x.capped)) s.push(`原 ${x.capped}，压到上限以下`);
  return s.join("；") || "整齐数";
}

function collectGiftExport(R) {
  if (R.errors.length) return { status: "参数无效", errors: R.errors };
  return {
    status: "AI 初版、未采纳",
    params: R.P,
    typeParams: R.collect.filter((c) => !c.life).map((c) => ({ typeId: c.typeId, type: c.name, scoreMult: c.cm, r: c.r, share: c.share, top: c.top, nodes: c.plan.want, spend: c.plan.spend })),
    lifeTypes: R.collect.filter((c) => c.life).map((c) => ({ typeId: c.typeId, type: c.name, note: `${CG_LIFE_NOTE}；奖励走${c.lifeNote}` })),
    giftParams: R.gifts.map((g) => ({ type: g.tag, affMult: g.am, serverMatches: g.on })),
    gaps: R.gaps,
    guessed: R.guessed,
    rounding: `整齐数阶梯 ${CG_LADDER_NOTE}；同类型相邻稀有度至少 × ${R.P.rarStep} 再向上取整齐数（用户 2026-12-04）；里程碑门槛 = 最高节点 ×（i ÷ 节点数）^${R.P.msGamma}，100 以下取整齐数、100～1,000 取 50 的倍数、以上取 100 的倍数；每 ${R.P.msBigEvery} 个一个大节点，末节点集齐大奖，奖励按 1 : ${R.P.msBigW} : ${R.P.msTopW} 分配取整齐数（对标同类手游，用户 2026-12-04 第三次）`,
    scoreRule: R.scoreTiers.map((x) => ({ typeId: x.typeId, rarity: x.rar, old: x.cur, new: Number.isFinite(x.sug) ? x.sug : null, raw: cgRound1(x.pick), note: cgTierNote(x), items: x.n, basis: x.basis })),
    gift: R.giftTiers.map((x) => ({ type: x.tag, rarity: x.rar, old: x.cur, new: Number.isFinite(x.sug) ? x.sug : null, raw: cgRound1(x.pick), note: cgTierNote(x), serverMatches: x.on, items: x.n, basis: x.basis })),
    milestone: R.collect.filter((c) => c.cfg && !c.life).map((c) => ({ typeId: c.typeId, rewardGroup: c.cfg.rewardGroup,
      nodes: c.plan.nodes.map((n) => ({ id: n.id, isNew: n.isNew, num: n.num, reward: `Currency;Diamond;${n.reward}`, kind: CG_NODE_KIND[n.kind], extra: n.extra || null, p50Day: n.day })),
      unusedIds: c.plan.drop, newIds: c.plan.add, warn: c.plan.warn || null })),
    summary: R.collect.map((c) => ({ type: c.name, life: c.life, live: c.live, compared: c.lpv, scoreTotal: c.sTier, scorePerMinute: c.perMinPlan, curScorePerMinute: c.perMinCur, target: c.target, planDiamonds: c.plan.dia, curDiamonds: c.cur.dia, curCoins: c.cur.coin })),
    giftSummary: R.gifts.map((g) => ({ type: g.tag, affPerMinute: g.perMinPlan, curAffPerMinute: g.perMinCur, target: g.target, serverMatches: g.on })),
  };
}








const pfIsNum = (x) => typeof x === "number" && Number.isFinite(x);
const pfLocale = (x, d) => x.toLocaleString("zh-CN", { maximumFractionDigits: d, minimumFractionDigits: 0 });

function pfN(x, d) {
  if (!pfIsNum(x)) return "—";
  if (d != null) return pfLocale(x, d);
  const a = Math.abs(x);
  return pfLocale(x, a >= 100 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : 4);
}

const pfP = (x) => (pfIsNum(x) ? pfLocale(x, 2) : "—");

function pfMul(terms, result) {
  const ts = terms.filter((t) => t && t[1] !== undefined && t[1] !== null && t[1] !== "");
  const sym = ts.map((t) => t[0]).join(" × ");
  const val = ts.map((t) => (typeof t[1] === "string" ? t[1] : pfN(t[1]))).join(" × ");
  return [sym, `= ${val}${result === undefined ? "" : ` = ${pfN(result)}`}`];
}

function pfStarRound(raw, final) {
  const band = raw < 100 ? "100 以下" : raw < 10000 ? "100～9,999" : raw < 100000 ? "1 万～99,999" : "10 万以上";
  return `→ 星钱取整（${band} 取 ${starRoundStep(raw)} 的倍数）= ${pfP(final)}`;
}

function pfPricePoint(raw, final, prices, label = "心理价位") {
  let k = -1;
  for (let i = 0; i < prices.length; i++) if (prices[i] <= raw) k = i; else break;
  if (k < 0) k = 0;
  const lo = prices[k], hi = prices[Math.min(k + 1, prices.length - 1)];
  if (!pfIsNum(lo)) return `→ 取${label} = ${pfP(final)}`;
  if (lo === hi) return `→ 取${label}（${pfP(lo)}）= ${pfP(final)}`;
  return `→ 取${label}：介于 ${pfP(lo)} 与 ${pfP(hi)}，几何中点 ${pfN(Math.sqrt(lo * hi))}，取 ${pfP(final)}`;
}

const pfMround = (step, final) => `→ 取 ${pfP(step)} 的倍数 = ${pfP(final)}`;


function pfClothing(p, sum, it, r) {
  if (!r || !pfIsNum(r.Z) || !r.T) return null;
  const ti = sum?.tiers?.[r.T];
  if (!ti) return null;
  const part = p.parts.find((x) => x.name === it.O);
  const g = part && part.G !== "" && part.G != null ? Number(part.G) : 0;
  const kraw = p.tierK ? p.tierK[`${r.T}|${it.O}`] : undefined;
  const kf = pfIsNum(kraw) ? kraw : 1;
  const beautyNames = new Set(BEAUTY_ROWS.map((row) => p.parts.find((x) => x.row === row)?.name).filter(Boolean));
  const c = beautyNames.has(it.O) ? p.cBeauty : 1;
  const salt = r.Y === "盐晶石";
  const f = [];
  if (salt) {
    const inner = [["部位 w", r.U], r.W !== 1 && ["物价档系数", r.W], c !== 1 && ["美妆系数", c]].filter(Boolean);
    const innerSym = inner.map((x) => x[0]).join(" × "), innerVal = inner.map((x) => pfN(x[1])).join(" × ");
    f.push(`档位单价 × (${innerSym})^β × 视觉占比 s`, `= ${pfN(ti.unit)} × (${innerVal})^${pfN(p.beta)} × ${pfN(r.V)} = ${pfN(r.X)}`, pfPricePoint(r.X, r.Z, p.prices) + ` 盐晶石（≈ ¥${pfN(r.Z * p.saltRatio, 1)}）`);
  } else {
    f.push(...pfMul([["档位单价", ti.unit], ["部位 w", r.U], ["视觉占比 s", r.V], r.W !== 1 && ["物价档系数", r.W], c !== 1 && ["美妆系数", c]].filter(Boolean), r.X));
    f.push(pfStarRound(r.X, r.Z) + ` 星钱（≈ ${pfN(r.Z / p.perMinute, 2)} 分钟）`);
  }
  const unitNote = salt
    ? `档位单价 = 目标 ¥${pfN(ti.target)} ÷ ${pfN(p.saltRatio)} 元/盐晶石 ÷ 参照权重 ${pfN(ti.ref)}`
    : `档位单价 = 目标 ${pfN(ti.target)} 分钟 × ${pfN(p.perMinute)} 星钱/分钟 ÷ 参照权重 ${pfN(ti.ref)}`;
  const wNote = kf !== 1 ? `部位 w = ${it.O}基准 ${pfN(g)} × 本档部位系数 ${pfN(kf)}` : `部位 w = 部位「${it.O}」基准 w`;
  const sNote = r.Vsrc === "本行" ? "视觉占比 s：本件手填" : r.Vsrc === "同款换色" ? "视觉占比 s：跟同款换色" : it.O === "上衣" ? "视觉占比 s：上衣默认值（参数中心 B114）" : it.O === "下装" ? "视觉占比 s：下装默认 = 1 − 上衣默认" : String(it.P || "").toLowerCase().startsWith("earring") && it.O === "首饰" ? (r.V === 0.5 ? "视觉占比 s：同套左右耳饰成对，各 0.5" : "视觉占比 s：单只耳饰（参数中心 B116）") : "视觉占比 s：默认 1";
  return { t: `单品售价 · ${r.T}（${r.Y}）`, f, n: [unitNote, wNote, sNote, ...(salt ? [`β = ${pfN(p.beta)}：只压缩部位间价差（参数中心 B118）`] : [])] };
}

function pfClothTierUnit(p, name, ti) {
  if (!ti || !pfIsNum(ti.unit)) return null;
  const salt = ti.conv !== p.perMinute;
  return {
    t: `档位单价 · ${name}`,
    f: salt
      ? ["目标全套原价 ¥ ÷ 每盐晶石元数 L2 ÷ 参照权重", `= ${pfN(ti.target)} ÷ ${pfN(p.saltRatio)} ÷ ${pfN(ti.ref)} = ${pfN(ti.unit)} 盐晶石`]
      : ["目标分钟 × B2 星钱/分钟 ÷ 参照权重", `= ${pfN(ti.target)} × ${pfN(p.perMinute)} ÷ ${pfN(ti.ref)} = ${pfN(ti.unit)} 星钱`],
    n: ["单品售价 = 档位单价 × 该件权重（部位 w × 视觉占比 s …）", "参照权重是冻结值；要跟着部位权重变，点「用实时值」回填"],
  };
}

function pfSumLine(terms, total, limit = 14) {
  const ts = terms.filter((t) => pfIsNum(t[1]));
  const shown = ts.slice(0, limit).map((t) => `${t[0]} ${pfP(t[1])}`);
  const more = ts.length > limit ? ` + …另 ${ts.length - limit} 件` : "";
  return `= ${shown.join(" + ")}${more} = ${pfP(total)}`;
}

function pfMedian(label, values, unit = "", note) {
  const v = values.filter(pfIsNum).sort((a, b) => a - b);
  if (!v.length) return null;
  const h = v.length >> 1;
  const mid = v.length % 2 ? `排序后取第 ${h + 1} 个 = ${pfP(v[h])}` : `排序后取中间两个 (${pfP(v[h - 1])} + ${pfP(v[h])}) ÷ 2 = ${pfP((v[h - 1] + v[h]) / 2)}`;
  return { t: label, f: [`中位数 · ${v.length} 个${unit ? `（${unit}）` : ""}`, mid], n: [`范围 ${pfP(v[0])} ～ ${pfP(v[v.length - 1])}`, ...(note ? [].concat(note) : [])] };
}

function pfSuite(key, members, t, opt = {}) {
  if (!t) return null;
  const kind = (m) => (m.part === "连体" ? "dress" : m.part === "上衣" || m.part === "下装" ? "ul" : "shared");
  const hasD = members.some((m) => kind(m) === "dress"), hasU = members.some((m) => kind(m) === "ul");
  let pick = null;
  if (hasD && hasU && t.looks) {
    const v = (o) => o.星钱 + o.盐晶石 * 1e6;
    pick = v(t.looks.连体款) >= v(t.looks.上下装款) ? "dress" : "ul";
  }
  const f = [], n = [];
  for (const cur of ["星钱", "盐晶石"]) {
    if (!t[cur]) continue;
    const used = members.filter((m) => m.cur === cur && pfIsNum(m.z) && (!pick || kind(m) === "shared" || kind(m) === pick));
    f.push(`${cur}合计 = 各件售价相加`, `${pfSumLine(used.map((m) => [m.part || m.name, m.z]), t[cur])} ${cur}${pfEqTail(t[cur], cur, opt.B2, opt.L2)}`);
  }
  if (pick) {
    const s = (o) => [o.星钱 ? `${pfP(o.星钱)} 星钱` : "", o.盐晶石 ? `${pfP(o.盐晶石)} 盐晶石` : ""].filter(Boolean).join(" + ") || "0";
    n.push(`连体与上下装二选一，取较贵的${pick === "dress" ? "连体款" : "上下装款"}：连体款 ${s(t.looks.连体款)} / 上下装款 ${s(t.looks.上下装款)}`);
  }
  const noPrice = members.filter((m) => !pfIsNum(m.z)).length;
  if (noPrice) n.push(`${noPrice} 件无售价，不计入`);
  n.push("共用件（帽、鞋、袜、配饰等）都计入；单品售价悬停各件可看");
  return { t: `套装合计 · ${key}`, f, n };
}

const pfEqTail = (v, cur, B2, L2) => (cur === "星钱" && B2 > 0 ? `（≈ ${pfN(v / B2, 2)} 分钟）` : cur === "盐晶石" && L2 > 0 ? `（≈ ¥${pfN(v * L2, 1)}）` : "");




function pfFactorNote(info,factor,raw,final,currency){
  if(!info||!pfIsNum(factor)||factor===1||!pfIsNum(raw)||!pfIsNum(final))return info;
  info.f.splice(2,1,
    '取整前乘单品系数 '+pfN(raw,4)+' × '+factor+' = '+pfN(raw*factor,4),
    '→ 沿用原定价规则，售价 '+pfP(final)+' '+currency);
  info.n.push('单品系数来自检查汇总的调参确认，恢复为 1 可取消修正');
  return info;
}
function pfFurnPlan(plan, x, opt = {}) {
  if (!x) return null;
  if (x.shopUnit) {
    const u=x.shopUnit;
    return {t:u.label+" · 生效单价", f:[(u.manual?"手填":"本页默认")+" "+pfN(u.final)+" "+u.cur],
      n:[u.formula>0?"家具公式参考 "+pfN(u.formula)+" "+u.cur:"家具公式暂无报价", "同款换色同步，手填价格直接生效"]};
  }
  const { p, K, U, e, prices } = plan;
  const n = [];
  if (opt.fixed) {
    const ref = opt.fixed.currency === "盐晶石" ? x.salt : x.star;
    return { t: `用户定价 · ${opt.name || "家具"}`, f: [`= ${pfP(opt.fixed.amount)} ${opt.fixed.currency}（用户直接给定，不走公式）`], n: [opt.fixed.source ? `来源：${opt.fixed.source}` : "清单：assets/furniture-fixed-prices.json", pfIsNum(ref) ? `按公式本应 ${pfP(ref)} ${opt.fixed.currency}（仅参考）` : ""].filter(Boolean) };
  }
  const D = x.D;
  n.push(`现实物价 ¥${pfN(D, 1)}${opt.rmbNote ? `（${opt.rmbNote}）` : ""}`);
  const f = [];
  if (x.cur === "盐晶石") {
    if (!pfIsNum(x.rawSalt)) return null;
    f.push("U × (现实物价 ÷ P_ref)^e", `= ${pfN(U)} × (${pfN(D, 1)} ÷ ${pfN(p.Pref)})^${pfN(e)} = ${pfN(x.rawSalt)}`, pfPricePoint(x.rawSalt, x.salt, prices) + ` 盐晶石${pfEqTail(x.salt, "盐晶石", opt.B2, opt.L2)}`);
    n.push("U = 欧古标准卧室目标 ÷ 校准样本权重合计（自动反推）", "最低 1 盐晶石");
  } else if (x.cur === "星钱") {
    if (!pfIsNum(x.rawStar)) return null;
    f.push(`K × G × T(${x.style || "风格"}) × P_ref × (现实物价 ÷ P_ref)^α`, `= ${pfN(K)} × ${pfN(p.G)} × ${pfN(x.tc)} × ${pfN(p.Pref)} × (${pfN(D, 1)} ÷ ${pfN(p.Pref)})^${pfN(p.alpha)} = ${pfN(x.rawStar)}`, pfStarRound(x.rawStar, x.star) + ` 星钱${pfEqTail(x.star, "星钱", opt.B2, opt.L2)}`);
    n.push("K = 平价标准卧室目标 ÷ 校准样本权重合计（自动反推）");
  } else return null;
  return pfFactorNote({ t: `单品售价 · ${opt.name || "家具"}（${x.cur}）`, f, n },x.adjustFactor,x.cur==='星钱'?x.rawStar:x.rawSalt,x.final,x.cur);
}

function pfFurnFeishu(p, r, opt = {}) {
  if (!r || !pfIsNum(r.final)) return null;
  const f = r.cur === "盐晶石"
    ? ["U × (现实物价 ÷ P_ref)^e（飞书 U 冻结值）", `= ${pfN(p.U)} × (${pfN(r.D, 1)} ÷ ${pfN(p.Pref)})^${pfN(p.e)} = ${pfN(p.U * (r.D / p.Pref) ** p.e)}`, pfPricePoint(p.U * (r.D / p.Pref) ** p.e, r.salt, p.prices || []) + ` 盐晶石${pfEqTail(r.salt, "盐晶石", opt.B2, opt.L2)}`]
    : ["G × K × T(风格) × P_ref × (现实物价 ÷ P_ref)^α（飞书 K 冻结值）", `= ${pfN(p.G)} × ${pfN(p.K)} × ${pfN(r.T)} × ${pfN(p.Pref)} × (${pfN(r.D, 1)} ÷ ${pfN(p.Pref)})^${pfN(p.alpha)} = ${pfN(r.raw)}`, pfStarRound(r.raw, r.star) + ` 星钱${pfEqTail(r.star, "星钱", opt.B2, opt.L2)}`];
  return { t: `${opt.title || "飞书现价"} · ${opt.name || "家具"}（${r.cur}）`, f, n: [`现实物价 ¥${pfN(r.D, 1)}（五法估价平均）`, "家具店页现行公式；家具页「方案价」用网页反推的 K、U"] };
}

function pfTotal(title, terms, total, cur, opt = {}) {
  const ts = terms.filter((t) => pfIsNum(t[1]));
  if (!ts.length || !pfIsNum(total)) return null;
  const limit = opt.limit || 12;
  const shown = ts.slice(0, limit).map((t) => `${t[0]} ${pfP(t[1])}${t[2] > 1 ? ` × ${t[2]}` : ""}`);
  return {
    t: title,
    f: [opt.sym || "各件售价相加", `= ${shown.join(" + ")}${ts.length > limit ? ` + …另 ${ts.length - limit} 项` : ""}`, `= ${pfP(total)} ${cur || ""}${pfEqTail(total, cur, opt.B2, opt.L2)}`],
    n: opt.n || [],
  };
}

function pfAvg(title, values, avg, cur, opt = {}) {
  const v = values.filter(pfIsNum);
  if (!v.length || !pfIsNum(avg)) return null;
  const sum = v.reduce((s, x) => s + x, 0);
  return { t: title, f: [opt.sym || "计入件售价之和 ÷ 件数", `= ${pfP(sum)} ÷ ${v.length} = ${pfN(avg)} ${cur || ""}${pfEqTail(avg, cur, opt.B2, opt.L2)}`], n: opt.n || [] };
}


function pfTierItem(kind, P, t, r, opt = {}) {
  if (!t || !r || !pfIsNum(r.raw) || !pfIsNum(r.final)) return null;
  const unit = pfIsNum(t.unitPrice) ? t.unitPrice : t.unit;
  const salt = r.cur === "盐晶石";
  const kName = kind === "载具" ? "车型系数 k" : kind === "玩具" ? "功能系数 k" : "乐器系数 k";
  const f = [`档位单价 × (现实物价 ÷ P_ref)^α${r.k !== 1 ? ` × ${kName}` : ""}`,
    `= ${pfN(unit)} × (${pfN(r.D, 1)} ÷ ${pfN(P.Pref)})^${pfN(P.alpha)}${r.k !== 1 ? ` × ${pfN(r.k)}` : ""} = ${pfN(r.raw)}`];
  if (t.roundStep != null) f.push(`→ 本档手填取整：取 ${pfP(t.roundStep)} 的倍数 = ${pfP(r.final)} ${r.cur}${pfEqTail(r.final, r.cur, P.B2, P.L2)}`);
  else f.push((salt ? pfPricePoint(r.raw, r.final, P.prices) : pfStarRound(r.raw, r.final)) + ` ${r.cur}${pfEqTail(r.final, r.cur, P.B2, P.L2)}`);
  const unitNote = salt
    ? `档位单价 = 目标 ¥${pfN(t.target)} ÷ ${pfN(P.L2)} 元/盐晶石 ÷ 参照权重 ${pfN(t.ref)} = ${pfN(unit)}`
    : `档位单价 = 目标 ${pfN(t.target)} 分钟 × ${pfN(P.B2)} ÷ 参照权重 ${pfN(t.ref)} = ${pfN(unit)}`;
  const kSrc = kind === "玩具" ? "单品初估，可调整" : kind === "载具" ? "载具店 Z 列，空 = 1" : "网页参数，空 = 1";
  return { t: `${opt.name ? `${opt.name} · ` : ""}${t.name}（${r.cur}）`, f, n: [unitNote, `现实物价 ¥${pfN(r.D, 1)}${opt.rmbNote ? `（${opt.rmbNote}）` : ""}`, ...(r.k !== 1 ? [`${kName} = ${pfN(r.k)}（${kSrc}）`] : [])] };
}

function pfTierUnit(t, P) {
  if (!t) return null;
  const unit = pfIsNum(t.unitPrice) ? t.unitPrice : t.unit;
  if (!pfIsNum(unit)) return null;
  const salt = t.cur === "盐晶石";
  return { t: `档位单价 · ${t.name}`, f: salt ? ["目标 ¥ ÷ 每盐晶石元数 L2 ÷ 参照权重", `= ${pfN(t.target)} ÷ ${pfN(P.L2)} ÷ ${pfN(t.ref)} = ${pfN(unit)} 盐晶石`] : ["目标分钟 × B2 ÷ 参照权重", `= ${pfN(t.target)} × ${pfN(P.B2)} ÷ ${pfN(t.ref)} = ${pfN(unit)} 星钱`], n: ["参照权重是冻结值；单品售价 = 档位单价 × 该件权重 w"] };
}

function pfVehOld(p, r, opt = {}) {
  if (!r || !pfIsNum(r.oldFinal)) return null;
  const f = ["G × K × T × P_ref × (现实物价 ÷ P_ref)^α", `= ${pfN(p.G)} × ${pfN(p.K)} × ${pfN(r.T)} × ${pfN(p.Pref)} × (${pfN(r.D, 1)} ÷ ${pfN(p.Pref)})^${pfN(p.alpha)} = ${pfN(r.raw)}`, pfStarRound(r.raw, r.star) + " 星钱"];
  if (r.oldCur === "盐晶石") { const sr = p.C * p.B48 / p.B47 * (r.star / p.B48) ** p.beta; f.push("盐晶石 = C × B48 ÷ B47 × (星钱价 ÷ B48)^β", `= ${pfN(p.C)} × ${pfN(p.B48)} ÷ ${pfN(p.B47)} × (${pfP(r.star)} ÷ ${pfN(p.B48)})^${pfN(p.beta)} = ${pfN(sr)}`, `→ 取整到 1（最少 1）= ${pfP(r.salt)} 盐晶石`); }
  return { t: `旧法价（只作参考）· ${opt.name || "载具"}`, f, n: ["旧现实物价法；现行售价按 v2 品质档"] };
}


function pfCity(x, cp, price, get) {
  if (!x || !x.g) return null;
  if (Number.isFinite(x.g.fixedPrice)) return { t: `主干配置价 · ${x.g.name}`, f: [`= ${pfP(x.g.fixedPrice)} 玩咖币（main 配置，不走公式）`], n: [] };
  if (!pfIsNum(price)) return null;
  const per = cp.starPerMinute / cp.rate, raw = x.minutes * per;
  const f = ["定价分钟 × B2 ÷ 汇率 B175", `= ${pfN(x.minutes)} × ${pfN(cp.starPerMinute)} ÷ ${pfN(cp.rate)} = ${pfN(raw)}`, pfPricePoint(raw, price, cp.pricePoints) + " 玩咖币"];
  const n = [];
  const manual = x.override !== undefined && x.override !== "" && Number(x.override) > 0;
  if (manual) n.push(`定价分钟 = 单品目标分钟 ${pfN(Number(x.override))}（手填，优先）`);
  if (x.g.shop === 105 && pfIsNum(x.anchorPrice)) {
    if (!manual) n.push(`定价分钟 = 家具目标分钟 ${pfN(x.targetMinutes)} × 同类同档参考价 ${pfP(x.price)} ÷ 牌桌参考价 ${pfP(x.anchorPrice)}`);
    n.push(`参考价 = ${x.util || "同类型"} · ${x.rarity || "同档"} 星钱家具方案价中位数（${x.count} 件）`);
  } else if (!manual) {
    const rule = x.g.rule;
    if (rule === "服饰") n.push("定价分钟 = 服饰目标分钟 B176 × 本件星钱价 ÷ 参照小礼裙星钱价");
    else if (rule === "称号") n.push("定价分钟 = 称号目标分钟 B177");
    else if (rule === "表情") n.push("定价分钟 = 表情目标分钟 B178");
    else if (/海报/.test(rule || "")) n.push("定价分钟 = 海报目标分钟 B179");
  }
  n.push("心理价位取参数中心 J106:J172");
  return { t: `方案价 · ${x.g.name}`, f, n };
}

function pfRecordTier(t, pm) {
  if (!t || !pfIsNum(t.price)) return null;
  return { t: `档位单价 · ${t.name}`, f: ["MROUND(目标分钟 × B2, 500)", `= MROUND(${pfN(Number(t.min))} × ${pfN(pm)}, 500) = MROUND(${pfN(Number(t.min) * pm)}, 500)`, pfMround(500, t.price) + " 星钱"], n: [`参数中心 D${t.row} 目标分钟`] };
}
function pfRecordItem(t, override, price, pm, name) {
  if (!pfIsNum(price)) return null;
  const o = Number(override);
  if (o > 0) return { t: `单曲售价 · ${name}`, f: ["MROUND(单品目标分钟 × B2, 500)", `= MROUND(${pfN(o)} × ${pfN(pm)}, 500) = MROUND(${pfN(o * pm)}, 500)`, pfMround(500, price) + " 星钱"], n: ["单品目标分钟手填，优先于档位"] };
  if (!t) return null;
  const m = Number(t.min);
  return { t: `单曲售价 · ${name}`, f: [`单曲售价 = ${t.name}档位单价 = MROUND(档位目标分钟 × B2, 500)`, `= MROUND(${pfN(m)} × ${pfN(pm)}, 500) = MROUND(${pfN(m * pm)}, 500)`, pfMround(500, price) + " 星钱"], n: [`单品目标分钟留空，沿用「${t.name}」档位（参数中心 D${t.row}）`] };
}





const pflIs = (x) => typeof x === "number" && Number.isFinite(x);
const pflStep = (step) => (step === 1 ? "取整" : `取 ${pfP(step)} 的倍数`);


function pflBand(raw, bands) {
  const i = bands.findIndex(([lo]) => raw >= lo), k = i < 0 ? bands.length - 1 : i;
  const [lo, step] = bands[k];
  const band = bands.length === 1 ? "" : k === bands.length - 1 ? `${pfP(bands[k - 1][0])} 以下` : k === 0 ? `${pfP(lo)} 以上` : `${pfP(lo)}～${pfP(bands[k - 1][0])}`;
  return { band, step };
}

function pflRound(raw, final, bands, opt = {}) {
  const { band, step } = pflBand(raw, bands);
  const how = opt.up ? `向上${pflStep(step)}` : pflStep(step);
  const floor = opt.min != null && pflIs(raw) && raw < opt.min ? `，最低 ${pfP(opt.min)}` : "";
  return `→ ${band ? `${band} ` : ""}${how}${floor} = ${pfP(final)}`;
}

const pflGridBands = (grid) => [[500, grid * 10], [100, grid * 2], [0, grid]];

const PFL_PRETTY = [[5000, 500], [1000, 100], [0, 50]];

const PFL_SALT = [[500, 50], [100, 10], [0, 5]];
const pflFlat = (step) => [[0, step]];

function pflShelfLines(price, k, grid, shelf) {
  const up = Math.ceil(price * k / grid - 1e-9) * grid, floor = (Math.floor(price / grid + 1e-9) + 1) * grid;
  return [`回收价 × 倍率 k，向上${pflStep(grid)}，且至少比回收价高 ${pfP(grid)}`, `= ${pfP(price)} × ${pfN(k)} = ${pfN(price * k)} → ${pfP(up)}${floor > up ? `，抬到 ${pfP(floor)}` : ""} = ${pfP(shelf)}`];
}

function pflSource(x, f, n, formulaLabel = "公式价") {
  if (x.manual) { f.push(`→ 生效 = ${pfP(x.price)}（手填）`); n.unshift(`留空恢复${x.final ? "定稿价" : formulaLabel} ${pfP(x.auto)}`); }
  else if (x.final) { f.push(`→ 生效 = ${pfP(x.auto)}（定稿价，${formulaLabel}不用）`); n.unshift("定稿价开关在调参窗口（1 = 用定稿价，0 = 全部按公式）"); }
}


function pflFish(R, f) {
  if (!f) return null;
  const P = R.P, tier = f.rarity;
  if (f.junk) return { t: `公式价 · ${f.name}（垃圾）`, f: [`= ${pfP(f.auto)}（固定价）`], n: ["调参「垃圾回收价」"] };
  if (!(R.k > 0)) return { t: `公式价 · ${f.name}（${tier}）`, f: [`= ${pfP(f.auto)}（最低价）`], n: ["手填价已超过配平目标，其余鱼压到最低价"] };
  const single = tier === "SR" || tier === "SSR";
  const mins = single ? R.scenes[f.scenes[0]]?.mins?.[f.id] : R.tiers[tier]?.mins;
  const giantOf = (x) => (x.giant ? 1 + P.giantPct / 100 : 1);
  const seen = new Set(), peers = [];
  for (const S of Object.values(R.scenes)) for (const x of S.fs) if (!x.junk && x.rarity === tier && !seen.has(x.id)) { seen.add(x.id); peers.push(x.rmb ** P.gamma * giantOf(x)); }
  const avg = peers.reduce((a, x) => a + x, 0) / peers.length;
  const facRaw = f.rmb ** P.gamma * giantOf(f) / avg, sq = f.squeeze ?? 1, fac = 1 + (facRaw - 1) * sq;
  const prem = tier === "SR" ? P.premSR : tier === "SSR" ? P.premSSR : 1;
  const raw = R.k * mins ** P.beta * fac * prem;
  return {
    t: `公式价 · ${f.name}（${tier}${f.giant ? " 巨型" : ""}）`,
    f: [`全局系数 k × 平均分钟^β × 现实物价系数${prem !== 1 ? " × 稀有溢价" : ""}`,
      `= ${pfN(R.k)} × ${pfN(mins)}^${pfN(P.beta)} × ${pfN(fac)}${prem !== 1 ? ` × ${pfN(prem)}` : ""} = ${pfN(raw)}`,
      pflRound(raw, f.auto, pflGridBands(P.grid), { min: P.grid })],
    n: [`平均分钟 ${pfN(mins)}：${single ? "这条鱼自己平均多久钓到一条" : `${tier} 档两个场景平均多久钓到一条（同档同价）`}`,
      `现实物价系数 = ¥${pfN(f.rmb)}^${pfN(P.gamma)}${f.giant ? ` × 巨型加价 ${pfN(giantOf(f))}` : ""} ÷ 同档均值 ${pfN(avg)} = ${pfN(facRaw)}${sq < 1 - 1e-9 ? `；超出价带，按 ${pfN(sq)} 压扁为 ${pfN(fac)}` : ""}`,
      "k：让两个场景「单竿期望回收 = 配平目标」，再在 ±8% 内找取整后偏差最小的值",
      ...(f.manual ? [`回收价已手填 ${pfP(f.price)}，公式价不生效`] : [])],
    v: raw, // 取整前原始价（测试核对用，不显示）
  };
}
function pflFishShelf(R, f) {
  if (!f || f.junk || !pflIs(f.shelf)) return null;
  return { t: `若上架买价 · ${f.name}`, f: ["回收价 × 买卖价比", `= ${pfP(f.price)} × ${pfN(R.P.ratio)} = ${pfP(f.shelf)}`], n: [f.manual ? "回收价为手填值" : "回收价 = 公式价"] };
}

function pflBait(R, b, part = "auto") {
  if (!b) return null;
  const P = R.P, grid = P.grid, rounded = Math.max(grid, Math.round(b.parityPrice / grid + 1e-9) * grid);
  const f = ["每竿期望回收 − 收益目标 × 单竿分钟", `= ${pfN(b.eParity)} − ${pfN(b.target)} × ${pfN(b.tParity / 60)} = ${pfN(b.parityPrice)}`];
  if (part !== "parity") f.push(`→ ${pflStep(grid)}${b.parityPrice < grid ? `，最低 ${pfP(grid)}` : ""} = ${pfP(rounded)}${b.floored ? `，SSR 抬到 SR 鱼饵最高价 = ${pfP(b.autoPrice)}` : ""}`);
  const n = [`每竿期望回收 = 专精概率 ${pfN(b.rate * 100)}% × 目标鱼 ${pfP(b.fish.price)} + 其余 ${pfN((1 - b.rate) * 100)}% × 其余渔获均价（两个场景平均）`,
    `收益目标 = 基准 ${pfN(P.base)} × ${pfN(P.baitEff)}%；单竿 ${pfN(b.tParity)} 秒（含巨型鱼多花的时间）`];
  if (part !== "parity" && b.manualPrice) { f.push(`→ 生效 = ${pfP(b.price)}（手填）`); n.unshift(`留空恢复公式买价 ${pfP(b.autoPrice)}`); }
  return { t: `${part === "parity" ? "配平买价" : "专精鱼饵买价"} · ${b.fish.name}`, f, n };
}

function pflRod(R, r, plan, raw = false) {
  const u = plan || r;
  if (!r || !u) return null;
  if (raw) return pflIs(u.raw) && !u.fixed ? { t: `鱼竿取整前价 · ${r.name}（${u.currency}）`, f: ["对齐锚点 × 功能溢价", `= ${pfP(u.anchor)} × ${pfN(R.P.func)} = ${pfN(u.raw)}`], n: [u.manualAnchor ? "锚点为本把手填" : u.isSalt ? "锚点 = 服装精品·盐晶石档配饰中位价" : "锚点 = 服装精品·星钱低档配饰中位价", "取整后的买价悬停买价列看"] } : null;
  const title = `鱼竿买价 · ${r.name}（${u.currency}）`;
  const manual = u.manualPrice ? `→ 生效 = ${pfP(u.price)}（手填，留空恢复 ${pfP(u.auto)}）` : "";
  if (u.fixed) return { t: title, f: [`= ${pfP(u.auto)}（固定价）`, manual].filter(Boolean), n: ["入场工具，调参「普通鱼竿买价」"] };
  if (!pflIs(u.raw)) return null;
  return { t: title, f: ["对齐锚点 × 功能溢价", `= ${pfP(u.anchor)} × ${pfN(R.P.func)} = ${pfN(u.raw)}`, pflRound(u.raw, u.auto, u.isSalt ? PFL_SALT : PFL_PRETTY, { min: u.isSalt ? 5 : 50 }), manual].filter(Boolean),
    n: [u.manualAnchor ? "锚点为本把手填" : u.isSalt ? "锚点 = 服装精品·盐晶石档配饰中位价" : "锚点 = 服装精品·星钱低档配饰中位价"] };
}

function pflTank(R, t, part) {
  if (!t || !pflIs(t.curve)) return null;
  const F = R.furn || {}, pref = F.Pref ?? F.pref;
  const curve = ["G × K × P_ref × (现实物价 ÷ P_ref)^α", `= ${pfN(F.G)} × ${pfN(F.K)} × ${pfN(pref)} × (${pfN(t.rmb)} ÷ ${pfN(pref)})^${pfN(F.alpha)} = ${pfN(t.curve)}`];
  const n = ["G、K、P_ref、α 取家具店参数中心（与家具同一条曲线，风格系数按 1）"];
  if (part === "curve") return { t: `家具曲线价 · ${t.size}水族箱`, f: curve, n };
  if (part === "raw") return { t: `水族箱取整前价 · ${t.size}`, f: ["家具曲线价 × 功能溢价", `= ${pfN(t.curve)} × ${pfN(R.P.func)} = ${pfN(t.raw)}`], n: ["曲线价悬停「家具曲线价」列看；取整后的买价悬停买价列看"] };
  if (t.manual) return { t: `水族箱手填买价 · ${t.size}`, f: [`手填 ${pfN(t.price)} 星钱`], n: [`钓鱼公式价 ${pfN(t.auto)} 星钱，清空后恢复`] };
  return { t: `水族箱买价 · ${t.size}`, f: ["家具曲线价 × 功能溢价", `= ${pfN(t.curve)} × ${pfN(R.P.func)} = ${pfN(t.raw)}`, pflRound(t.raw, t.price, PFL_PRETTY, { min: 50 })],
    n: [`曲线价 = ${curve[0]} ${curve[1]}`, ...n] };
}


function pflOrder(o) {
  if (!o || !pflIs(o.result)) return null;
  const t = `${o.what || "订单价"}${o.name ? ` · ${o.name}` : ""}`;
  const lv = o.level != null ? `倍率 ${pfN(o.mult)}：物品难度 ${o.level}，在邻里帮「难度与数量」页调` : `倍率 ${pfN(o.mult)}：没有难度，按默认`;
  if (o.final != null) return { t, f: [`= ${pfP(o.final)}（单件定稿订单价）`], n: ["邻里帮「难度与数量」页的定稿价优先：种子、食材统一售价后交单净赚保持不变（用户 2026-12-08）"] };
  if (!pflIs(o.rec)) return null;
  const fee = o.fee > 0 ? o.fee : 0; // 鱼订单跑腿费（每条，2026-12-23）
  const raw = (o.chain != null ? o.rec + (o.mult - 1) * o.chain : o.rec * o.mult) + fee;
  const f = o.chain != null
    ? ["回收价 + (倍率 − 1) × 整条链每份净赚", `= ${pfP(o.rec)} + (${pfN(o.mult)} − 1) × ${pfN(o.chain)} = ${pfN(raw)}`]
    : fee ? ["回收价 × 倍率 + 跑腿费", `= ${pfP(o.rec)} × ${pfN(o.mult)} + ${pfN(fee)} = ${pfN(raw)}`]
    : ["回收价 × 倍率", `= ${pfP(o.rec)} × ${pfN(o.mult)} = ${pfN(raw)}`];
  const bands = o.round === "plant" ? pflGridBands(o.grid) : o.round === "r5" ? pflFlat(5) : pflFlat(o.grid);
  f.push(pflRound(raw, o.result, bands, { min: bands[bands.length - 1][1] }));
  return { t, f, n: [lv, ...(fee ? ["跑腿费：鱼每条另加，在邻里帮「难度与数量」页调（用户 2026-12-23）"] : []), ...(o.chain != null ? ["整条链每份净赚 = 菜实际加价 + 作物期望净收益 + 鱼净收益（买来的食材不加成）"] : [])] };
}

const pflPlantName = (x) => x?.c?.product?.name || "";

function pflPlant(R, x) {
  if (!x) return null;
  if (x.group === "hybrid") return pflHybrid(R, x);
  if (x.group === "giant") return pflGiant(R, x);
  if (!pflIs(x.formulaPrice)) return null;
  const P = R.P, mut = x.tgtEff * x.mixOpMin - x.profitRaw, hasMut = Math.abs(mut) > 1e-6;
  const f = [`每株净赚 = 目标每操作分钟 × 期望每株操作分钟${hasMut ? " − 变异多得" : ""}`,
    `= ${pfN(x.tgtEff)} × ${pfN(x.mixOpMin)}${hasMut ? ` − ${pfN(mut)}` : ""} = ${pfN(x.profitRaw)} → ${pflStep(P.profitGrid)} = ${pfP(x.profitAuto)}`,
    "回收价 = 种子买价 + 每株净赚", `= ${pfP(x.seed)} + ${pfP(x.profitAuto)} = ${pfP(x.formulaPrice)}`];
  const n = [`目标每操作分钟 = 全局系数 ${pfN(R.scale)} × 基准 ${pfN(P.base)} × 等待溢价 ${pfN(x.waitFactor)}`,
    `期望每株操作 ${pfN(x.mixOpMin * 60)} 秒：不演奏 : 充分演奏 = ${pfN(100 - P.musicShare)} : ${pfN(P.musicShare)} 加权${hasMut ? "；变异多得 = 变异率 × (巨型价 − 作物价)" : ""}`];
  pflSource(x, f, n);
  return { t: `产物回收价 · ${pflPlantName(x)}`, f, n };
}
function pflPlantProfit(R, x) {
  if (!x || !pflIs(x.profit)) return null;
  return { t: `每株净赚 · ${pflPlantName(x)}`, f: ["生效回收价 − 种子买价", `= ${pfP(x.price)} − ${pfP(x.seed)} = ${pfP(x.profit)}`], n: ["正常收获一株的净赚；变异期望另计"] };
}
function pflPlantShelf(R, x) {
  if (!x || !pflIs(x.shelf)) return null;
  if (x.flowerOffer) return { t: `园艺商店 · ${pflPlantName(x)}`, f: [`基础色花束定价 = ${pfP(x.shelf)}`],
    n: [`${x.flowerOffer.rotation}，上架当天限购 ${x.flowerOffer.limit} 次`, "售价独立于回收价和作物倍率"] };
  return { t: `产物上架买价 · ${pflPlantName(x)}`, f: pflShelfLines(x.price, R.shelfK, R.shelfGrid, x.shelf), n: [`k = ${pfN(R.shelfK)}${R.shelfFromCook ? "，跟烹饪页「作物上架价倍率」" : "（默认值）"}`] };
}
function pflPlantSeed(R, x) {
  if (!x || !x.c?.seed || !pflIs(x.seed) || x.group === "hybrid" || x.group === "giant") return null; // 杂交花、巨型作物的种子是等效价，页面上已写明
  const P = R.P, flower = x.c.type === "flower", uni = flower ? P.seedFlower : P.seedVeg;
  const f = x.seedManual ? [`= ${pfP(x.seed)}（手填）`] : x.seedAuto !== uni ? [`= ${pfP(x.seedAuto)}（定稿价）`] : [`= ${pfP(x.seedAuto)}（${flower ? "花种子" : "作物种子"}统一价）`];
  return { t: `种子买价 · ${x.c.seed.name}`, f, n: [`同类种子一个价（用户 2026-12-08），在种植调参改；统一价 ${pfP(uni)}`, `种子回收价 = 买价 ÷ ${pfN(P.ratio)}，向下取整、最少 1 = ${pfP(x.seedRecycle)}`] };
}

function pflHybrid(R, x) {
  const P = R.P;
  if (!pflIs(x.formulaPrice)) return null;
  const f = ["max(同系 R 花均价 × N^α, 档间下限)", `= ${pfN(x.rPrice)} × ${pfN(x.N)}^${pfN(P.poolAlpha)} = ${pfN(x.rPrice * x.ratio)} → ${pflStep(P.profitGrid)} = ${pfP(x.formula)}`,
    `= max(${pfP(x.formula)}, ${pfP(x.floor)}) = ${pfP(x.formulaPrice)}`];
  const n = ["N = 从买 R 花种开始平均要几「对·天」才杂交出来", `档间下限 = 同系低一档最高价 + ${pfP(P.tierGap)}${x.floor ? "" : "（没有低一档，为 0）"}`];
  pflSource(x, f, n);
  return { t: `杂交花回收价 · ${pflPlantName(x)}`, f, n };
}

function pflGiant(R, x) {
  const P = R.P, G = x.G;
  if (!G) return null;
  const f = ["max(拆开价, 概率价) + 合作拔价值", `= max(${pfN(G.split)}, ${pfN(G.prob)}) + ${pfP(x.pullVal)} = ${pfN(Math.max(G.split, G.prob) + x.pullVal)} → ${pflStep(P.profitGrid)} = ${pfP(G.auto)}`];
  const n = [`拆开价 = 转换 ${pfN(G.n)} 个 × 作物价 ${pfP(x.base?.price)}；概率价 = 作物价 × ((1 − p) ÷ p)^α，p = 充分演奏变异率 ${pfN(x.mut * 100)}%`,
    `合作拔价值 = 基准 ${pfN(P.base)} × ${pfN(P.pullSec)} 秒 ÷ 60，${pflStep(P.profitGrid)}`];
  pflSource(x, f, n);
  return { t: `巨型作物回收价 · ${pflPlantName(x)}`, f, n };
}

const pflPartName = (p) => `${p.m.name}${p.n > 1 ? ` × ${p.n}` : ""}`;
const pflKindName = { crop: "作物回收价", fish: "鱼回收价", buy: "食材买价" };
function pflDishCost(x) {
  if (!x || !pflIs(x.cost)) return null;
  return { t: `材料成本 · ${x.dish.name}`, f: ["Σ 材料单价 × 数量", `= ${x.parts.map((p) => `${pfP(p.unit)}${p.n > 1 ? ` × ${p.n}` : ""}`).join(" + ")} = ${pfP(x.cost)}`],
    n: [x.parts.map((p) => `${pflPartName(p)}：${pflKindName[p.kind] || "单价"}`).join("；")] };
}
function pflDishAdd(R, x) {
  if (!x) return null;
  const P = R.P, f = [], n = [];
  if (x.nCrops) {
    f.push("作物加价 = 目标每操作分钟 × 作物期望操作秒 ÷ 60 − 作物期望净收益", `= ${pfN(R.target)} × ${pfN(x.cropSec)} ÷ 60 − ${pfN(x.cropProfit)} = ${pfN(x.cropAdd)}`);
    n.push(`目标每操作分钟 = 基准 ${pfN(P.base)} × 复杂度溢价 ${pfN(P.chainPrem)}；作物净收益、操作秒取种植页期望值`);
  }
  if (x.nFish) {
    const fish = x.parts.filter((p) => p.kind === "fish");
    if (P.fishChain === 1) f.push("鱼加价 = Σ 条数 × (复杂度溢价 − 1) × 钓鱼基准 × 单竿秒 ÷ 60", `= ${fish.map((p) => `${pfN(p.n)} × ${pfN(P.chainPrem - 1)} × ${pfN(p.base)} × ${pfN(p.sec)} ÷ 60`).join(" + ")} = ${pfN(x.fishAdd)}`);
    else f.push("鱼加价 = 0（「鱼也加链溢价」关闭）");
  }
  if (!f.length) return { t: `作物 / 鱼加价 · ${x.dish.name}`, f: ["= 0（不用自产作物和鱼）"], n: [] };
  if (x.nCrops && x.nFish) f.push(`合计 = ${pfN(x.cropAdd)} + ${pfN(x.fishAdd)} = ${pfN(x.cropAdd + x.fishAdd)}`);
  return { t: `作物 / 鱼加价 · ${x.dish.name}`, f, n };
}
function pflDishCook(R, x) {
  if (!x || !pflIs(x.cookAdd)) return null;
  const P = R.P;
  return { t: `做菜加价 · ${x.dish.name}`, f: ["基准 × 溢价 × 每份做菜秒 ÷ 60", `= ${pfN(P.base)} × ${pfN(x.prem)} × ${pfN(R.cookSec)} ÷ 60 = ${pfN(x.cookAdd)}`],
    n: [`溢价 = min(上限 ${pfN(P.capTotal)}, ${x.chainOn ? `复杂度 ${pfN(P.chainPrem)} × ` : ""}配方 ${pfN(x.pm)}（${x.nKinds} 种材料）× 稀有 ${pfN(x.pr)}) = ${pfN(x.prem)}`,
      `每份做菜秒 = 一批 ${pfN(P.batchSec)} 秒 ÷ ${pfN(P.batchSize)} 份`] };
}
function pflDish(R, x) {
  if (!x || !pflIs(x.formulaPrice)) return null;
  const P = R.P, f = [];
  if (x.chainOn) {
    f.push("材料成本 + 作物 / 鱼加价 + 做菜加价", `= ${pfP(x.cost)} + ${pfN(x.cropAdd + x.fishAdd)} + ${pfN(x.cookAdd)} = ${pfN(x.raw)}`, pflRound(x.raw, x.formulaPrice, pflFlat(P.grid), { min: P.grid }));
  } else {
    const floor = P.buyEffMin * R.cookSec / 60, need = Math.max(x.add, floor + 1e-6);
    f.push("材料成本 + max(做菜加价, 买料下限 × 做菜分钟)", `= ${pfP(x.cost)} + max(${pfN(x.add)}, ${pfN(P.buyEffMin)} × ${pfN(R.cookSec / 60)}) = ${pfN(x.cost + need)}`, `→ 向上${pflStep(P.grid)} = ${pfP(x.formulaPrice)}`);
  }
  const n = [x.chainOn ? "加价让整条链每操作分钟 = 基准 × 复杂度溢价；各项加价在对应列悬停看" : "只用买来的材料：不享受链溢价，每操作分钟严格高于买料下限"];
  pflSource(x, f, n);
  return { t: `菜回收价 · ${x.dish.name}`, f, n };
}
function pflDishBuy(x) {
  if (!x || !x.buyable || !pflIs(x.buyProfit)) return null;
  return { t: `全买原料做一份 · ${x.dish.name}`, f: ["菜回收价 − Σ 材料上架买价 × 数量", `= ${pfP(x.price)} − (${x.parts.map((p) => `${pfP(p.shelf)}${p.n > 1 ? ` × ${p.n}` : ""}`).join(" + ")}) = ${pfP(x.price)} − ${pfP(x.buyCost)} = ${pfP(x.buyProfit)}`],
    n: ["作物、鱼按上架买价，食材按买价"] };
}
function pflIngRecycle(R, g) {
  if (!g || !pflIs(g.recycle)) return null;
  return { t: `建议回收价 · ${g.m.name}`, f: ["买价 ÷ 买卖价比，向下取整、最少 1", `= ${pfP(g.buy)} ÷ ${pfN(R.P.ratio)} = ${pfN(g.buy / R.P.ratio)} → 向下取整 = ${pfP(g.recycle)}`], n: [g.manual ? "买价为手填值" : `买价 = 价格档位 ${g.tier} 的档位价`] };
}
function pflCookShelf(R, x) {
  if (!x || !pflIs(x.shelf)) return null;
  const S = R.shelfCheck, crop = x.kind === "crop", k = S ? (crop ? S.kc : S.kf) : x.shelf / x.price;
  const manual = S && (crop ? S.manualCrop : S.manualFish);
  return { t: `建议上架买价 · ${x.m.name}`, f: pflShelfLines(x.price, k, R.P.shelfGrid, x.shelf),
    n: [`${crop ? "作物" : "鱼"}倍率 k = ${pfN(k)}${manual ? "（手填）" : "：全买原料做菜每操作分钟仍高于买料下限的最大倍率，步长 0.05"}`, `回收价取${crop ? "种植" : "钓鱼"}页`] };
}
function pflTool(R, t, raw = false) {
  if (!t || !pflIs(t.raw)) return null;
  const K = R.kitchen || {}, units = R.tools.reduce((a, x) => a + x.dishes, 0);
  const f = ["全套厨具价 × 本厨具能做的道数 ÷ 全部道数", `= ${pfN(K.toolSet)} × ${pfN(t.dishes)} ÷ ${pfN(units)} = ${pfN(t.raw)}`];
  const n = [`全套厨具价 = 种植箱回本株数 ${pfN(K.paybackCrops)} × 每株做成菜多赚 ${pfN(K.extraPerCrop)}（全套厨具回本 = 全套种植箱回本）`];
  if (raw) return { t: `厨具分摊价 · ${t.t.name}`, f, n: [...n, "取整后的买价悬停「生效」看"] };
  f.push(pflRound(t.raw, t.formulaPrice, PFL_PRETTY, { min: 50 }));
  pflSource(t, f, n, "回本公式价");
  return { t: `厨具买价 · ${t.t.name}`, f, n };
}

const PFL_REC_SRC = { 作物: "种植页产物回收价", 花束: "种植页产物回收价", 巨型作物: "种植页巨型作物回收价", 鱼: "钓鱼页回收价", 钓鱼垃圾: "钓鱼页固定价",
  种子: "种植页：种子买价 ÷ 买卖价比，向下取整、最少 1", 花种: "种植页：种子买价 ÷ 买卖价比，向下取整、最少 1", 购买食材: "烹饪页：食材买价 ÷ 买卖价比，向下取整、最少 1",
  菜: "烹饪页菜回收价", "菜（纯买料）": "烹饪页菜回收价", 采集原料: "采集收益表草案价", 加工材料: "加工材料定价表", 自制变身药水: "加工材料定价表" };
function pflTagRec(row) {
  if (!row || row.rec.price == null) return null;
  return { t: `建议回收价 · ${row.name}`, f: [`= ${pfP(row.rec.price)}`], n: [`来源：${PFL_REC_SRC[row.cat] || "生活资源标记规划"}`, `现配置回收价：${row.rec.cur ?? "无"}`] };
}

function pflTagCover(row, mult, level, cook, what = "建议覆盖价") {
  if (!row || row.ord.coverPlan == null) return null;
  const o = { what, name: row.name, rec: row.rec.price, mult, level, fee: row.ord.fee, result: row.ord.coverPlan, round: "r5" };
  if (/^定稿订单价/.test(row.ord.coverRule || "")) return pflOrder({ ...o, final: row.ord.coverPlan });
  const plain = { t: `${what} · ${row.name}`, f: [row.ord.coverRule || "", `= ${pfP(row.ord.coverPlan)}`], n: [] };
  if (String(row.cat).startsWith("菜")) { // 菜的回收价取烹饪页当前值；2026-12-23 起和其它物品一样按回收价 × 倍率
    const d = cook?.dishes?.find((x) => x.dish.id === row.id);
    return d ? pflOrder({ ...o, rec: d.price }) : plain;
  }
  return pflIs(row.rec.price) ? pflOrder(o) : plain;
}

function pflNbPool(x, part, ctx = {}) {
  if (!x) return null;
  const { tag, mult, level, cook, rate, shopMult } = ctx;
  if (part === "cur") {
    if (x.cur.pay == null) return null;
    return x.coverCur != null
      ? { t: `现配置实际结算价 · ${x.name}`, f: [`= ${pfP(x.coverCur)}（现覆盖价）`], n: ["服务端：有覆盖价就按覆盖价"] }
      : { t: `现配置实际结算价 · ${x.name}`, f: ["回收价 × ProductOrder_DeliverPayRate", `= ${pfP(x.vpCur)} × ${pfN(rate)} = ${pfP(x.cur.pay)}`], n: ["没有覆盖价，服务端按统一倍率结算"] };
  }
  const cover = x.coverPlan == null ? null : x.shop
    ? { t: `规划覆盖价 · ${x.name}`, f: ["回收价 × 当日商店倍率", `= ${pfP(x.vpPlan)} × ${pfN(shopMult)} = ${pfP(x.coverPlan)}`], n: ["当日商店类（购买食材、种子）：倍率 4 × 1.5"] }
    : pflTagCover(tag, mult, level, cook, "规划覆盖价");
  if (part === "cover") return cover;
  if (x.plan.pay == null) return null;
  if (x.coverPlan != null) return cover && { ...cover, t: `规划实际结算价 · ${x.name}`, n: ["池内每件都配覆盖价，结算价 = 覆盖价", ...cover.n] };
  return { t: `规划实际结算价 · ${x.name}`, f: ["回收价 × 统一倍率", `= ${pfP(x.vpPlan)} × ${pfN(rate)} = ${pfP(x.plan.pay)}`], n: ["没有规划覆盖价，按统一参数结算"] };
}

function pflNbItem(r, econ, part, mult, finalPay) {
  if (!r || r.pay == null) return null;
  const base = { name: r.name, rec: r.rec, mult, level: r.level, fee: r.fee, round: "r5" }; // econ 留着不用：2026-12-23 起菜不再按整条链净赚算
  if (part === "byMult") return pflOrder({ ...base, what: "按倍率算", result: r.byMult });
  return pflOrder({ ...base, what: "订单结算价", result: r.pay, final: finalPay ?? null });
}

function pflCgPrice(x, P) {
  const p = x?.p;
  if (!p || !pflIs(p.price) || !pflIs(x.B)) return null;
  const salt = p.cur === "盐晶石", sell = p.kind === "sell";
  if (!salt && !sell) return { t: `星钱等值 · ${x.name}`, f: [`= ${pfP(p.price)}（${p.src}）`], n: ["有买价按买价（D-285 ②）"] };
  return { t: `星钱等值 · ${x.name}`, f: [`${salt ? "盐晶石价 × 1 盐晶石等值星钱" : "回收价"}${sell ? " × 回收折买价倍数" : ""}`, `= ${pfP(p.price)}${salt ? ` × ${pfN(P.saltRate)}` : ""}${sell ? ` × ${pfN(P.sellMult)}` : ""} = ${pfP(x.B)}`],
    n: [`价格来源：${p.src}`, ...(sell ? ["没有买价按回收价 × 倍数折算（ANC-403、D-285 ②）"] : [])] };
}
function pflCgSum(title, items, total, note) {
  const xs = items.filter((x) => pflIs(x.B)).sort((a, b) => b.B - a.B);
  if (!xs.length || !pflIs(total)) return null;
  const shown = xs.slice(0, 8).map((x) => `${x.name} ${pfP(x.B)}`);
  return { t: title, f: [`Σ 各件星钱等值（${xs.length} 件，按价从高到低）`, `= ${shown.join(" + ")}${xs.length > 8 ? ` + …另 ${xs.length - 8} 件` : ""} = ${pfP(total)}`], n: [].concat(note || []) };
}
function pflCgMedian(title, items, med, note) {
  const v = items.map((x) => x.B).filter(pflIs).sort((a, b) => a - b);
  if (!v.length || !pflIs(med)) return null;
  const h = v.length >> 1;
  const mid = v.length % 2 ? `排序后第 ${h + 1} 个 = ${pfP(v[h])}` : `排序后中间两个 (${pfP(v[h - 1])} + ${pfP(v[h])}) ÷ 2 = ${pfP(med)}`;
  return { t: title, f: [`${v.length} 件星钱等值取中位数`, mid], n: [`范围 ${pfP(v[0])} ～ ${pfP(v[v.length - 1])}`, ...[].concat(note || [])] };
}

function pflCgAffCost(title, points, P, result, anchor = 5, am = 1) {
  if (!pflIs(result)) return null;
  return { t: title, f: ["锚点 × (点数 ÷ 锚点)^(1 ÷ 感受曲线) ÷ 每分钟好感 × 每分钟时间价值",
    `= ${pfN(anchor)} × (${pfN(points)} ÷ ${pfN(anchor)})^(1 ÷ ${pfN(P.affCurve)}) ÷ ${pfN(P.affPerMin)} × ${pfN(P.T)} = ${pfP(result)}`],
    n: [`锚点：${pfN(anchor)} 分钟活跃价值的礼物 = ${pfN(anchor)} 点（ANC-273）`, ...(am !== 1 ? [`本组好感倍率 ${pfN(am)}，5 点 = 曲线上 ${pfN(points)} 点`] : []), "每分钟时间价值 = B2"] };
}

function pflFlowStep(s) {
  const ls = (s?.lines || []).filter((l) => pflIs(l.value));
  if (!ls.length || !pflIs(s.cost)) return null;
  return { t: `${s.title} · 支出`, f: ["Σ 各项单价 × 数量", `= ${ls.map((l) => `${l.label} ${pfN(l.value)}`).join(" + ")} = ${pfN(s.cost)}`], n: [] };
}
function pflFlowNet(flow, name, price, src) {
  if (!pflIs(price) || !pflIs(flow?.cost)) return null;
  const side = flow.side || 0, net = price + side - flow.cost;
  return { t: `${name} · 净赚`, f: [`收入${side ? " + 顺带渔获" : ""} − 支出`, `= ${pfN(price)}${side ? ` + ${pfN(side)}` : ""} − ${pfN(flow.cost)} = ${pfN(net)}`], n: [].concat(src || []) };
}

function buildTaskModel(snapshot, quote, options={}) {
  const currency={Coin:'星钱',Diamond:'盐晶石',CityCoin:'城市币'};
  const order=Object.keys(currency);
  const primary=options.basis!=='main';
  const first=options.first||'露娜';
  const priced=new Map();
  const compare=(a,b)=>order.indexOf(a.coin)-order.indexOf(b.coin)||a.value-b.value||Number(a.id)-Number(b.id);
  for (const [id,row] of Object.entries(snapshot.items)) {
    const site=primary?quote(id,row):null;
    const offers=row.offers.filter(o=>o.price>0&&currency[o.currency]).map(o=>{
      const useSite=site?.cur===currency[o.currency]&&Number.isFinite(site.final)&&site.final>0&&!site.conflict;
      return {id,coin:o.currency,value:useSite?site.final:o.price,offer:o,
        source:useSite?(row.extra?'种植试算':'站内试算'):(primary?'配置补价':'main 商店')};
    }).sort(compare);
    priced.set(id,{id,name:row.name,extra:row.extra,siteName:site?.name,methods:site?.methods,
      value:null,source:'未找到在售入口',...offers[0]});
  }
  const pools={};
  for(const [key,pool] of Object.entries(snapshot.pools)){
    const members=pool.ids.map(id=>priced.get(id)).sort((a,b)=>
      a.value==null ? (b.value==null?Number(a.id)-Number(b.id):1) : b.value==null?-1:compare(a,b));
    const count=members.filter(m=>m.value!=null).length;
    const rep=members[0]||null;
    pools[key]={...pool,key,members,rep,count,fixed:key.startsWith('ItemId:'),match:new Set(pool.ids)};
  }
  const wallet=()=>({Coin:0,Diamond:0,CityCoin:0});
  const tasks=snapshot.tasks.map(t=>{
    const open=t.test?[]:t.gates.filter(g=>!g.off);
    const gate=open.find(g=>g.group===options.routes?.[t.parent||t.id])||open[0]||t.gates[0];
    const level=gate?.level,affectionLevel=gate?.affection;
    const label=t.test?'测试配置':!gate?'未找到入口':!open.length?'条件关闭':level?'家园 Lv.'+level:
      gate.group==='主线'&&t.person?t.person+' · 主线邮件':
      affectionLevel?(t.person||gate.who)+' · 好感 Lv.'+affectionLevel:gate.capacity?(gate.label||'入住人数待核').split(' 且 ')[0]:
      ((gate.label||'').length<=16?gate.label:gate.title)||'开启条件待核';
    const lines=Object.entries(t.parts).map(([k,qty])=>{
      const pool=pools[k],unit=pool.rep?.value??null,coin=pool.rep?.coin;
      return {pool,unit,coin,qty,subtotal:unit==null?null:unit*qty};
    });
    const demand=wallet();
    for(const l of lines) if(l.coin)demand[l.coin]+=l.subtotal;
    const gifts=(open.length?gate.gifts||[]:[]).filter(g=>!g.who||g.who===first).map((g,n)=>({
      ...g,item:priced.get(g.id)||{id:g.id,name:g.id},token:[g.line,g.step,g.source,g.id,n].join('/'),used:0}));
    const missing=lines.reduce((n,l)=>n+(l.unit==null?l.qty:0),0);
    return {...t,open,gate,level,affectionLevel,label,group:t.parent?'选做提案':gate?.group||'无入口',
      person:t.person||gate?.who||'',lines,gifts,demand,missing,qty:lines.reduce((n,l)=>n+l.qty,0),
      total:missing||!lines.length?null:demand.Coin,gem:demand.Diamond};
  });
  const byId=new Map(tasks.map(t=>[t.id,t]));
  const seriesLevel=t=>t.level??(t.gate?.capacity?Infinity:0);
  function source(a,b) {
    if(a===b||a.parent||!a.open.length||a.gate.capacity||!b.open.length)return '';
    if(b.parent)return a.id===b.parent?'所属必做':'';
    if(b.gate.prior?.includes(a.id))return '解锁前置';
    if(b.gate.line&&b.gate.line===a.gate.line&&a.gate.step<b.gate.step)return '同线前序';
    if(a.person&&a.person===b.person&&a.affectionLevel&&a.affectionLevel<b.affectionLevel)
      return '同萌友低好感任务';
    if(a.id.length===6&&b.id.length===6&&a.id.slice(0,3)===b.id.slice(0,3)&&
       seriesLevel(a)<=seriesLevel(b)&&a.qty<b.qty)return '同系列';
    return '';
  }

  function assign(t,stock,all=false) {
    const empty=t.lines.map(()=>0);
    let states=new Map([[empty.join(','),{counts:empty,slots:t.lines.map(()=>[]),score:[0,0,0,0,0]}]]);
    const better=(x,y)=>!y||x.score.some((v,k)=>v!==y.score[k]&&v>y.score[k]&&x.score.slice(0,k).every((a,j)=>a===y.score[j]));
    for(const piece of stock){
      const next=all?new Map():new Map(states);
      for(const s of states.values())for(const [j,l] of t.lines.entries()){
        if(s.counts[j]>=l.qty||!l.pool.match.has(piece.id))continue;
        const counts=s.counts.slice(),score=s.score.slice();
        counts[j]++;
        if(l.unit==null)score[0]++;
        else score[{Diamond:1,CityCoin:2,Coin:3}[l.coin]]+=l.unit;
        if(piece.kind==='gift')score[4]++;
        const key=counts.join(',');
        if(!better({score},next.get(key)))continue;
        const slots=s.slots.slice();
        slots[j]=[...slots[j],piece];
        next.set(key,{counts,slots,score});
      }
      states=next;
    }
    let best=null;
    for(const state of states.values())if(better(state,best))best=state;
    return {best,better};
  }

  function resolve(t) {
    if(t.inventory)return;
    if(t.busy)throw Error('建造前置关系循环 '+t.id);
    t.busy=true;
    const grants=t.gifts.flatMap(g=>Array.from({length:Math.min(g.qty,t.qty)},(_,i)=>({
      id:g.id,item:g.item,kind:'gift',gift:g,token:g.token+'/'+i})));
    const tokens=new Set(grants.map(p=>p.token));
    let {best,better}=assign(t,grants);
    for(const a of tasks){
      const why=source(a,t);
      if(!why||(!t.parent&&a.qty>t.qty))continue;
      resolve(a);
      const kept=a.inventory.filter(p=>!tokens.has(p.token)).map(p=>({...p,kind:'keep'}));
      if(!t.parent&&(!kept.length||a.inventory.length<a.qty||!assign(t,kept,true).best))continue;
      const candidate=assign(t,[...grants,...kept]).best;
      if(better(candidate,best)){
        best=candidate;
        t.from={id:a.id,name:a.name,why};
      }
    }
    t.inventory=[];
    t.giftCut=wallet();t.keepCut=wallet();t.pay=wallet();
    t.given=0;t.kept=0;t.unpriced=0;t.extras=0;
    for(const [j,l] of t.lines.entries()){
      const used=best.slots[j];
      l.taken=used;
      l.given=used.filter(p=>p.kind==='gift').length;
      l.kept=used.length-l.given;
      l.buy=l.qty-used.length;
      l.paid=l.buy===0?0:l.unit==null?null:l.buy*l.unit;
      t.given+=l.given;
      t.kept+=l.kept;
      for(const p of used)if(p.kind==='gift')p.gift.used++;
      if(l.coin){
        t.giftCut[l.coin]+=l.given*l.unit;
        t.keepCut[l.coin]+=l.kept*l.unit;
        t.pay[l.coin]+=l.paid;
        if(l.pool.rep?.extra&&l.coin==='Coin')t.extras+=l.paid;
      } else t.unpriced+=l.buy;
      t.inventory.push(...used);
      if(l.coin)for(let k=0;k<l.buy;k++)t.inventory.push({id:l.pool.rep.id,item:l.pool.rep,kind:'buy',token:t.id+'/'+j+'/'+k});
    }
    if(t.from)t.from.used=t.kept;
    t.buy=t.qty-t.given-t.kept;
    t.added=t.unpriced||!t.lines.length?null:t.pay.Coin;
    t.reuse=t.keepCut.Coin;
    t.tier=t.added==null||t.pay.Diamond||t.pay.CityCoin?null:1+[1750,4200,8750,14000].filter(x=>t.added-t.extras>x).length;
    t.family=tasks.filter(x=>(x.parent||x.id)===(t.parent||t.id));
    t.search=[t.id,t.name,t.target,t.need,t.person,t.blueprint,byId.get(t.parent)?.name,
      ...t.gates.flatMap(g=>[g.label,g.title,g.line,g.who]),
      ...t.lines.flatMap(l=>[l.pool.label,l.pool.rep?.name,l.pool.rep?.id]),
      ...t.gifts.flatMap(g=>[g.id,g.item.name]),...t.inventory.flatMap(p=>[p.id,p.item.name])].join(' ').toLowerCase();
    delete t.busy;
  }
  tasks.forEach(resolve);
  return {tasks,byId,pools,priced};
}

function buildTaskPriceChange(site,main){
  if(!Number.isFinite(site)||!Number.isFinite(main))return {direction:'unknown',label:'待核'};
  if(site===main)return {direction:'flat',label:'持平'};
  if(!main)return {direction:'up',label:'新增支出'};
  const tenths=Math.abs(site-main)*1000/main;
  const value=tenths<1?'<0.1%':(Math.round(tenths)/10).toFixed(1)+'%';
  return site>main?{direction:'up',label:'涨 '+value}:{direction:'down',label:'降 '+value};
}

function buildTaskComparison(snapshot,quote,options={}){
  const site=buildTaskModel(snapshot,quote,{...options,basis:'site'});
  const main=buildTaskModel(snapshot,quote,{...options,basis:'main'});
  const active=options.basis==='main'?main:site;
  for(const t of active.tasks){
    const a=site.byId.get(t.id),b=main.byId.get(t.id);
    t.changes={demand:{},pay:{}};
    for(const [key,total] of [['demand','total'],['pay','added']]){
      if(a[total]==null||b[total]==null)continue;
      const coins=Object.keys(a[key]).filter(k=>a[key][k]||b[key][k]);
      if(!coins.length)coins.push('Coin');
      for(const k of coins){
        const trial=a[key][k],retail=b[key][k];
        t.changes[key][k]={trial,retail,...buildTaskPriceChange(trial,retail)};
      }
    }
  }
  return active;
}

function shopFurnitureGroups(data) {
  const catalog = data.furnitureCbt1?.items || [];
  const byId = new Map(catalog.filter(it => it.id).map(it => [String(it.id), it]));
  const groups = new Map();
  const register = (item, key, page, label, defaultPrice, cur = "星钱", divisor = 1) => {
    const group = groups.get(key) || {key, page, label, defaultPrice, cur, divisor, ids: []};
    if (group.cur !== cur || group.defaultPrice !== defaultPrice || group.divisor !== divisor)
      throw new Error("同款售价或币种冲突 " + label);
    group.ids.push(String(item.id));
    groups.set(key, group);
    return group;
  };
  for (const t of data.fishing?.tanks || []) {
    const size = {大型:"L",中型:"M",小型:"S"}[t.size];
    if (size) register(t, "fish-shopTank-" + size, "fish", t.size+"水族箱");
  }

  for (const t of data.cooking?.tools || []) {
    const sale=t.sale?.filter(s=>Number(s.shop)===43 && s.priceId==="Coin")||[];
    if (sale.length || byId.has(String(t.id))) {
      const g=register(t,"cook-tool-"+t.id,"cook",t.name);
      if(sale.length)g.cookGoods=sale.map(s=>String(s.goods));
    }
  }
  for (const b of data.planting?.boxes || []) {
    if (b.sale?.length) register(b,"plant-box","plant",b.name);
  }
  const players = data.shops?.find(shop=>shop.id===25)?.goods || [];
  const audio = new Map();
  for (const g of players) {
    const item = byId.get(String(g.gainId));
    if (!item?.family) continue;
    const name = ["大音箱","小音箱","唱片机"].find(label=>g.name.endsWith(label));
    if (!name) continue;
    const prior = audio.get(item.family);
    if (prior && (prior.price!==g.price || prior.name!==name)) throw new Error("播放设备价格不一致 " + name);
    audio.set(item.family,{name,price:g.price});
  }
  for (const item of catalog) {
    if (!item.id) continue;
    const player=audio.get(item.family);
    if (player) register(item,"shop-unit-audio-"+player.name,"record",player.name,player.price);
    if (item.kind==="涂装硬装" && ["墙纸","地板"].includes(item.minor)) {
      register(item,"shop-unit-surface-"+encodeURIComponent(item.family+"|"+item.currency),
        "surface",item.minor+" · "+item.suite,undefined,item.currency,item.minor==="地板"?2:4);
    }
  }

  const owned=new Set([...groups.values()].flatMap(g=>g.ids));
  for(const {id,shop,cur} of data.furnitureSpecialty||[]){
    const item=byId.get(String(id));
    if(!item?.family || item.currency!==cur)throw Error("专店商品缺少同币种家具资料 "+id);
    if(owned.has(String(id)))continue;
    const page=shop==="55"||shop==="56"?"plant":"frog";
    const key="shop-unit-store-"+shop+"-"+encodeURIComponent(item.family+"|"+cur);
    const label=shop==="55"?item.name.trim().replace(/^白色/,""):item.name.trim();
    const group=register(item,key,page,label,item.fixed?.amount,cur);
    group.shop=shop;
  }
  return [...groups.values()];
}
function shopUnitValue(value) {
  return Number.isSafeInteger(Number(value)) && Number(value)>0 && Number(value)<=2147483647;
}
function shopUnitQuotes(groups, get, formula, external) {
  const prices = new Map();
  for (const g of groups) {
    const value = get(g.key);
    for (const id of g.ids) {
      const reference = formula(id);
      const auto = g.page==="surface" ? Math.round(reference?.final/(g.divisor*10))*10 :
        g.shop ? g.defaultPrice??reference?.final :
        g.page==="record" ? g.defaultPrice : external.get(id)?.auto;
      const manual = shopUnitValue(value) && (g.key!=="plant-box" || Number(value)!==auto);
      const amount = manual ? Number(value) : auto;
      if (!shopUnitValue(amount) || (reference?.cur && reference.cur!==g.cur)) continue;
      prices.set(id, {id, key:g.key, page:g.page, label:g.label, cur:g.cur, formula:reference?.final??null,
        auto, manual, final:amount,...(g.shop?{shop:g.shop}:{}),
        ...(g.cookGoods?{shop:"43",goods:g.cookGoods}:{})});
    }
  }
  return prices;
}

function furnitureDisplayRows(data) {
  const original=data.furnitureCbt1?.items||[], home=data.home||[];
  const directory=new Map(home.filter(i=>i.id&&i.state==="已纳入").map(i=>[String(i.id),i]));
  const byAsset=new Map([...directory.values()].map(i=>[i.asset,i]));
  const known=new Set(original.filter(i=>i.id).map(i=>String(i.id)));
  const rows=original.map(item=>{
    if(item.id)return item;
    const match=byAsset.get(item.asset);

    const id=match && match.name===item.name?String(match.id):
      item.asset==="prop_furniture_nordicsimplicity01_clothhanger_04h"&&item.name==="深绿极简晾衣架"?"1510100053":"";
    if(!id||known.has(id))return item;
    known.add(id);
    return {...item,id,localBinding:true};
  });
  const tools=new Set((data.cooking?.tools||[]).filter(t=>t.sale?.some(s=>Number(s.shop)===43)).map(t=>String(t.id)));
  const priced=new Map((data.furn?.rows||[]).map(t=>[String(t.A),t]));
  for(const [id,h] of directory){
    if(known.has(id))continue;
    const row=priced.get(id),cook=tools.has(id);
    if(!cook && (!data.furnitureExtraIds?.includes(id) || !row?.D || !row.G))continue;
    const source=cook?"烹饪工具":"家具店";
    rows.push({...h,id,methods:[source],production:"全量家装补充",catalogOnly:true,priceState:source+"试算",rmb:row?.D});
  }
  return rows;
}

function furnitureToolReference(item,prices) {
  if(!item?.util || item.play!=="烹饪")return;
  const candidates=[...prices.values()].filter(({pl})=>pl.live && pl.u===item.util &&
    pl.cur===item.currency && pl.final>0).sort((a,b)=>a.pl.final-b.pl.final);
  const match=candidates[Math.floor((candidates.length-1)/2)];
  if(!match)return;
  return {...match.pl,medianOf:match.it.B,medianCount:candidates.length};
}

function furnImpact(rows) {
  const buckets=new Map(),types=new Map(),skipped={missing:0,base:0,currency:0,conflict:0};
  function add(groups,key,cur,name,now,was) {
    const g=groups.get(key)||{cur,name,n:0,now:0,was:0,up:0,down:0,flat:0};
    g.n++;g.now+=now;g.was+=was;
    g[now>was?'up':now<was?'down':'flat']++;
    groups.set(key,g);
  }
  const valid=p=>p?.cur && Number.isFinite(p.final) && p.final>0;
  for(const {price,prior,util,label} of rows){
    if(!valid(price)){skipped.missing++;continue;}
    if(prior?.conflict){skipped.conflict++;continue;}
    if(!valid(prior)){skipped.base++;continue;}
    if(price.cur!==prior.cur){skipped.currency++;continue;}
    const c=price.cur;
    add(buckets,c,c,c,price.final,prior.final);
    add(types,c+'|'+(util||''),c,label||'未分类',price.final,prior.final);
  }
  const pack=items=>[...items.values()].map(g=>({...g,diff:g.now-g.was,ratio:(g.now-g.was)/g.was}))
    .sort((a,b)=>a.cur===b.cur?Math.abs(b.diff)-Math.abs(a.diff)||b.n-a.n||a.name.localeCompare(b.name,'zh'):
      a.cur==='星钱'?-1:b.cur==='星钱'?1:a.cur.localeCompare(b.cur,'zh'));
  const totals=pack(buckets);
  return {totals,types:pack(types),skipped,size:rows.length,count:totals.reduce((s,g)=>s+g.n,0)};
}

function furnImpactHtml(result,options,escape) {
  const {totals,types,skipped,size,count}=result;
  const {scope,baseline,caption,open,status}=options;
  const num=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:1});
  const branch=options.branch||'分支';
  const bases={head:branch+' 已提交',local:branch+' 本地导表',round:'本轮开始',previous:'上一保存版',sheet:'飞书现价'};
  const useBranch=baseline==='head'||baseline==='local';
  const except=[[skipped.missing,'件缺试算价'],[skipped.base,'件无对照价'],[skipped.currency,'件换币'],[skipped.conflict,'件价格待核']].filter(([n])=>n).map(([n,k])=>num(n)+' '+k).join('、');
  function row(g,grouped){
    const tone=g.diff>0?'up':g.diff<0?'down':'flat';
    const sign=g.diff>0?'+':g.diff<0?'−':'';
    const percent=Math.abs(g.diff)*100/g.was;
    const change=g.diff===0?'持平':(g.diff>0?'涨 ':'降 ')+(percent<0.1?'&lt;0.1':(Math.round(Math.abs(g.diff)*1000/g.was)/10).toFixed(1))+'%';
    const title=(grouped?g.name+' · ':'')+g.cur+' · '+num(g.was)+' → '+num(g.now);
    return `<tr data-note="调价统计 · ${escape(title)}" data-impact-cur="${escape(g.cur)}">
      <td>${grouped?`<b>${escape(g.name)}</b> `:''}<span class="${g.cur==='星钱'?'star':'salt'}">${escape(g.cur)}</span></td>
      <td>${num(g.n)}</td><td>${num(g.was)}</td><td><strong>${num(g.now)}</strong></td>
      <td class="fi-${tone}">${sign}${num(Math.abs(g.diff))}</td>
      <td><span class="fi-chip fi-${tone}">${change}</span></td>
      <td>${num(g.was/g.n)} <span class="fi-dim">→</span> ${num(g.now/g.n)}</td>
      <td><span class="fi-up">${g.up}</span> / <span class="fi-down">${g.down}</span> / ${g.flat}</td></tr>`;
  }
  const table=(data,grouped)=>`<div class="fi-scroll"><table class="olist" id="furn-impact-${grouped?'types':'summary'}" aria-label="${grouped?'各功能类型价格变化':'家具整体价格变化'}">
    <thead><tr>${[grouped?'功能类型':'币种','可比件数',useBranch?'配置总价':'对照总价','试算总价','总差额','涨跌幅','均价变化','涨 / 降 / 平'].map(h=>`<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${data.map(g=>row(g,grouped)).join('')}</tbody></table></div>`;
  return `<section class="fi-stats" aria-label="调价统计" data-note="参数与曲线 · 调价统计">
    <div class="fi-head"><h2>调价统计</h2>
    <span class="fi-dim" role="status">${status?'':`${num(count)} / ${num(size)} 件可比`}</span>
    <div class="fi-controls"><select aria-label="统计范围" data-impact="scope">
    ${[['filtered','当前筛选'],['all','全部家具']].map(([v,label])=>`<option value="${v}"${scope===v?' selected':''}>${label}</option>`).join('')}</select>
    <label>对比 <select data-impact="baseline" aria-label="对比基准">${Object.entries(bases).map(([v,label])=>`<option value="${v}"${baseline===v?' selected':''}>${escape(label)}</option>`).join('')}</select></label>
    ${useBranch?`<button type="button" data-impact-refresh ${options.loading?'disabled':''}>刷新配置</button>`:''}</div></div>
    ${status?`<p role="status">${escape(status)}</p>`:`<div class="fi-dim fi-caption">${escape(caption)}${except?' · 未计入 '+except:''}</div>
    ${count?table(totals,false)+`<details data-impact-types${open?' open':''}>
      <summary>按功能类型查看 <span class="fi-dim">同币种按总差额绝对值排序</span></summary>
      ${table(types,true)}</details>`:`<p>${size?'没有同币种的可比单品':'当前筛选下没有家具'}</p>`}`}
  </section>`;
}


const CITY_EMOTE_RATES = { 玩咖币: 0.025, 盐晶石: 0.1 };
const cityEmoteSource = [

  [0, 10005, "哭哭", "单人", "N", "玩咖币", 2],
  [0, 10007, "困惑", "单人", "N", "玩咖币", 2],
  [0, 10008, "生气", "单人", "N", "玩咖币", 2],
  [0, 10012, "搞气氛", "单人", "N", "玩咖币", 2],
  [0, 10026, "害羞", "单人", "N", "玩咖币", 2],
  [0, 10040, "双手比耶", "单人", "N", "玩咖币", 2],
  [0, 10016, "拜托你了嘛", "单人", "R", "盐晶石", 8.8],
  [0, 10054, "气氛组", "单人", "R", "盐晶石", 8.8],
  [0, 10055, "不看不看", "单人", "R", "盐晶石", 8.8],
  [0, 10056, "对手指", "单人", "R", "盐晶石", 8.8],
  [0, 10013, "吵架舞", "单人", "SR", "盐晶石", 18.8],
  [0, 10057, "摆手舞", "单人", "SR", "盐晶石", 18.8],
  [8, 10009, "难过", "单人", "N", "玩咖币", 2],
  [8, 10014, "胜利之舞", "单人", "N", "玩咖币", 2],
  [8, 10017, "伙伴增加啦", "单人", "N", "玩咖币", 2],
  [8, 10025, "尴尬", "单人", "N", "玩咖币", 2],
  [8, 10029, "害怕", "单人", "N", "玩咖币", 2],
  [8, 10045, "许愿", "单人", "N", "玩咖币", 2],
  [8, 10048, "中二病", "单人", "R", "盐晶石", 8.8],
  [8, 10058, "捂嘴惊讶", "单人", "R", "盐晶石", 8.8],
  [8, 10059, "震惊脸", "单人", "R", "盐晶石", 8.8],
  [8, 10060, "泪流满面鼓掌", "单人", "R", "盐晶石", 8.8],
  [8, 10011, "行行好吧", "单人", "SR", "盐晶石", 18.8],
  [8, 20011, "一起Diss", "双人", "SR", "盐晶石", 18.8],
  [8, 10015, "叮叮当当舞", "单人", "SSR", "盐晶石", 38.8],
  [13, 10022, "孤单", "单人", "N", "玩咖币", 2],
  [13, 10030, "无奈", "单人", "N", "玩咖币", 2],
  [13, 10049, "没办法", "单人", "N", "玩咖币", 2],
  [13, 10083, "人工集尘", "单人", "N", "玩咖币", 2, true],
  [13, 10084, "天女散花", "单人", "N", "玩咖币", 2, true],
  [13, 10061, "苍天呐！", "单人", "R", "盐晶石", 8.8],
  [13, 10062, "心机哭", "单人", "R", "盐晶石", 8.8],
  [13, 10063, "瘫倒", "单人", "R", "盐晶石", 8.8],
  [13, 10071, "我求你了", "单人", "R", "盐晶石", 8.8],
  [13, 10077, "刷我的卡", "单人", "SR", "盐晶石", 18.8],
  [13, 20012, "抱抱\"欺诈\"", "双人", "SR", "盐晶石", 18.8],
  [13, 10072, "星光闪闪舞", "单人", "SSR", "盐晶石", 38.8],
  [18, 10067, "满头大汗", "单人", "N", "玩咖币", 2],
  [18, 10068, "没睡好", "单人", "N", "玩咖币", 2],
  [18, 10085, "陛下请坐", "单人", "N", "玩咖币", 2, true],
  [18, 10086, "一人乐队", "单人", "N", "玩咖币", 2, true],
  [18, 10075, "急了", "单人", "R", "盐晶石", 8.8],
  [18, 10078, "滑跪", "单人", "R", "盐晶石", 8.8],
  [18, 10082, "画圈圈", "单人", "R", "盐晶石", 8.8],
  [18, 10079, "拳打脚踢", "单人", "SR", "盐晶石", 18.8],
  [18, 10080, "王八拳", "单人", "SR", "盐晶石", 18.8],
  [18, 10081, "撒泼打滚", "单人", "SR", "盐晶石", 18.8],
  [18, 20026, "托脸杀", "双人", "SR", "盐晶石", 18.8],
  [18, 20013, "掌掴", "双人", "SSR", "盐晶石", 38.8],
];

function cityEmoteSubtotal(rows) {
  const coin = rows.filter(r => r.currency === "玩咖币");
  const salt = rows.filter(r => r.currency === "盐晶石");
  const sum = list => list.reduce((s, r) => s + r.price, 0);
  return { count: rows.length, coins: sum(coin), coinCount: coin.length, salt: sum(salt), saltCount: salt.length };
}

function cityEmotePreview(city) {
  const previous = new Map(), others = [];
  city.items.forEach(({ g, premium }, i) => {
    if (Number(g.shop) === 104 && g.gainType === "Emote") {
      previous.set(Number(g.gainId), g);
    } else {
      others.push({ currency: premium ? "盐晶石" : "玩咖币", price: city.res.price[i] });
    }
  });
  const ids = new Set();
  const rows = cityEmoteSource.map(([level, id, name, type, rarity, currency, yuan, tenant = false]) => {
    const price = Math.round(yuan * 1000) / Math.round(CITY_EMOTE_RATES[currency] * 1000);
    if (ids.has(id) || !Number.isInteger(price) || price <= 0) throw Error("请核对城市商店动作 " + id);
    ids.add(id);
    return { level, id, name, type, rarity, currency, yuan, price, tenant, buyLimit: 1, goods: previous.get(id)?.goods };
  });
  const levels = [...new Set(rows.map(r => r.level))].sort((a, b) => a - b);
  const batches = levels.map(level => ({
    level, label: level ? "市民 Lv" + level : "开店即售",
    ...cityEmoteSubtotal(rows.filter(r => r.level === level)),
    cumulative: rows.filter(r => r.level <= level).length,
  }));
  const tierMap = new Map();
  for (const {currency, price, yuan} of rows) {
    const key = currency + price;
    if (!tierMap.has(key)) tierMap.set(key, { currency, price, yuan, count: 0 });
    tierMap.get(key).count++;
  }
  const tiers = [...tierMap.values()].sort((a, b) => a.yuan - b.yuan);
  const total = cityEmoteSubtotal(rows);
  const other = cityEmoteSubtotal(others.filter(r => Number.isFinite(r.price)));
  const missing = others.length - other.count;
  other.count = others.length;
  const combined = { count: rows.length + others.length, coins: other.coins + total.coins, salt: other.salt + total.salt };
  return { rows, batches, tiers, total, other, missing, combined };
}

