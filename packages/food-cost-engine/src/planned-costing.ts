/** Deterministic planned costing. No I/O; units normalize to g/ml/each. */
export type Provenance='proposed'|'observed'|'verified';
export type Dimension='weight'|'volume'|'each';
export type Bridges={densityGPerMl?:number;gramsPerEach?:number;mlPerEach?:number};
export type Pack={id:string;ingredientId:string;selected:boolean;price:number|null;quantity:number|null;unit:string;yieldDecimal:number|null;provenance:Provenance;bridges?:Bridges};
export type Line={key:string;kind:'ingredient'|'component'|'packaging'|'nonpurchase'|'marker';refId?:string;quantity:number|null;unit:string;basis?:'AP'|'EP'|'as-served';optional?:boolean;bridges?:Bridges};
export type Recipe={id:string;lines:Line[];output:{quantity:number|null;unit:string;provenance:Provenance}|null;provenance:Provenance};
export type Book={packs:Pack[];recipes:Recipe[];decisions?:Record<string,boolean>};
type Qty={dimension:Dimension;amount:number};
type Cost={id:string;food:number|null;packaging:number|null;perUnitFood:number|null;perUnitPackaging:number|null;output:Qty|null;provenance:Provenance;issues:string[]};
const W:Record<string,number>={g:1,kg:1000,oz:28.349523125,lb:453.59237,lbs:453.59237};
const V:Record<string,number>={ml:1,l:1000,'fl oz':29.5735295625,tsp:4.92892159375,tbsp:14.78676478125,cup:236.5882365,cups:236.5882365,qt:946.352946,gal:3785.411784};
const E=['each','ea','ct','pc','piece','set'];
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const positive=(n:unknown):n is number=>valid(n)&&n>0;
const rank:Record<Provenance,number>={proposed:0,observed:1,verified:2};
const weakest=(a:Provenance,b:Provenance)=>rank[a]<=rank[b]?a:b;
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const up=(n:number)=>Math.ceil((n-Number.EPSILON)*100)/100;
export function normalize(quantity:number|null,unit:string):Qty{
 if(!valid(quantity))throw Error('missing or invalid quantity');
 const u=unit.trim().toLowerCase();
 const weight=Object.hasOwn(W,u)?W[u]:undefined;
 const volume=Object.hasOwn(V,u)?V[u]:undefined;
 if(weight!==undefined)return {dimension:'weight',amount:quantity*weight};
 if(volume!==undefined)return {dimension:'volume',amount:quantity*volume};
 if(E.includes(u))return {dimension:'each',amount:quantity};
 throw Error('unknown unit: '+unit);
}
function bridge(q:Qty,target:Dimension,b:Bridges={}):number{
 if(q.dimension===target)return q.amount;
 const x=q.dimension+':'+target;
 const m=x==='volume:weight'?b.densityGPerMl:x==='each:weight'?b.gramsPerEach:x==='each:volume'?b.mlPerEach:undefined;
 const d=x==='weight:volume'?b.densityGPerMl:x==='weight:each'?b.gramsPerEach:x==='volume:each'?b.mlPerEach:undefined;
 if(positive(m))return q.amount*m;if(positive(d))return q.amount/d;
 throw Error('missing explicit dimension bridge '+x);
}
export function convertQuantity(quantity:number,from:string,to:string,bridges?:Bridges):number{
 const target=normalize(1,to);return bridge(normalize(quantity,from),target.dimension,bridges)/target.amount;
}
export function costPack(pack:Pack,quantity:number|null,unit:string,basis:'AP'|'EP'|'as-served',bridges?:Bridges):number{
 if(!valid(pack.price)||!positive(pack.quantity))throw Error('missing or invalid pack price/size');
 const size=normalize(pack.quantity,pack.unit),used=bridge(normalize(quantity,unit),size.dimension,{...pack.bridges,...bridges});
 const out=basis==='AP'?size.amount:positive(pack.yieldDecimal)&&pack.yieldDecimal<=1?size.amount*pack.yieldDecimal:NaN;
 if(!positive(out))throw Error('missing or invalid usable yield');
 const cost=pack.price*used/out;if(!valid(cost))throw Error('cost overflow');return cost;
}
export function costGraph(book:Book):Map<string,Cost>{
 const packs=new Map<string,Pack>(),recipeMap=new Map<string,Recipe>(),ids=new Set<string>();
 for(const p of book.packs){if(ids.has(p.id))throw Error('duplicate pack id '+p.id);ids.add(p.id);if(p.selected){if(packs.has(p.ingredientId))throw Error('duplicate selected offer '+p.ingredientId);packs.set(p.ingredientId,p);}}
 for(const r of book.recipes){if(recipeMap.has(r.id))throw Error('duplicate recipe '+r.id);recipeMap.set(r.id,r);}
 const cache=new Map<string,Cost>(),visiting=new Set<string>();
 function visit(id:string):Cost{
  if(visiting.has(id))throw Error('cycle '+id);
  const existing=cache.get(id);if(existing)return existing;
  const recipe=recipeMap.get(id);if(!recipe)throw Error('unknown recipe '+id);
  visiting.add(id);let food=0,packaging=0,foodKnown=true,pkgKnown=true,provenance=recipe.provenance;
  const issues:string[]=[],lineKeys=new Set<string>();let output:Qty|null=null;
  try{if(!recipe.output||!positive(recipe.output.quantity))throw Error('missing usable batch output');output=normalize(recipe.output.quantity,recipe.output.unit);provenance=weakest(provenance,recipe.output.provenance);}catch(e){issues.push(String(e));}
  for(const l of recipe.lines){
   if(lineKeys.has(l.key)){foodKnown=false;pkgKnown=false;issues.push('duplicate line '+l.key);continue;}lineKeys.add(l.key);
   try{
    if(l.optional){const d=book.decisions?.[id+':'+l.key];if(d===false)continue;if(d!==true)throw Error('optional line owner choice missing');}
    if(l.kind==='marker'||l.kind==='nonpurchase')continue;
    if(!l.refId)throw Error('missing reference');
    if(l.kind==='component'){
     const child=visit(l.refId);if(!child.output)throw Error('child output missing; '+child.issues.join('; '));
     const q=bridge(normalize(l.quantity,l.unit),child.output.dimension,l.bridges);
     if(child.perUnitFood===null){foodKnown=false;issues.push(l.key+': child food cost incomplete; '+child.issues.join('; '));}else food+=q*child.perUnitFood;
     if(child.perUnitPackaging===null){pkgKnown=false;issues.push(l.key+': child packaging incomplete');}else packaging+=q*child.perUnitPackaging;
     provenance=weakest(provenance,child.provenance);
    }else{
     const p=packs.get(l.refId);if(!p)throw Error('missing selected pack '+l.refId);
     if(!l.basis)throw Error('missing AP/EP basis');
     const c=costPack(p,l.quantity,l.unit,l.basis,l.bridges);
     if(l.kind==='packaging')packaging+=c;else food+=c;
     provenance=weakest(provenance,p.provenance);
    }
   }catch(e){issues.push(l.key+': '+String(e));if(l.kind==='packaging')pkgKnown=false;else{foodKnown=false;if(l.kind==='component')pkgKnown=false;}}
  }
  visiting.delete(id);if(!valid(food)){foodKnown=false;issues.push('food overflow');}if(!valid(packaging)){pkgKnown=false;issues.push('packaging overflow');}
  const result:Cost={id,food:foodKnown?food:null,packaging:pkgKnown?packaging:null,perUnitFood:foodKnown&&output?food/output.amount:null,perUnitPackaging:pkgKnown&&output?packaging/output.amount:null,output,provenance,issues};cache.set(id,result);return result;
 }
 for(const r of book.recipes)visit(r.id);return cache;
}
export function portion(cost:Cost,quantity:number,unit:string,target=.3,bridges?:Bridges){
 if(!positive(target)||target>1||!positive(quantity))throw Error('invalid target or portion');
 if(!cost.output)return {food:null,packaging:null,total:null,targetPrice:null,issues:cost.issues};
 const q=bridge(normalize(quantity,unit),cost.output.dimension,bridges);
 const f=cost.perUnitFood===null?null:q*cost.perUnitFood,p=cost.perUnitPackaging===null?null:q*cost.perUnitPackaging;
 return {food:f===null?null:round(f),packaging:p===null?null:round(p),total:f===null||p===null?null:round(f+p),targetPrice:f===null?null:up(f/target),issues:cost.issues};
}
export function truckScenario(i:{food:number|null;packaging:number|null;fixedPerDay:number|null;feePct:number|null;volume:number|null;targetPct?:number;profitPerDay?:number;menuPrice?:number}){
 const target=i.targetPct??.3,profit=i.profitPerDay??0;
 if(!valid(i.food)||!valid(i.packaging)||!valid(i.fixedPerDay)||!valid(i.feePct)||i.feePct>=1||!positive(i.volume)||!positive(target)||target>1||!valid(profit))return {suggestedPrice:null,floorPrice:null,foodTarget:null,issues:['missing or invalid scenario inputs']};
 const floor=(i.food+i.packaging+(i.fixedPerDay+profit)/i.volume)/(1-i.feePct),foodTarget=i.food/target,suggestedPrice=up(Math.max(floor,foodTarget)),price=i.menuPrice??suggestedPrice;
 if(!valid(price))throw Error('invalid menu price');
 const contribution=price*(1-i.feePct)-i.food-i.packaging;
 return {suggestedPrice,floorPrice:up(floor),foodTarget:up(foodTarget),dailyAfterFixed:round(contribution*i.volume-i.fixedPerDay),contribution:round(contribution),breakEvenUnits:contribution>0?Math.ceil(i.fixedPerDay/contribution):null,issues:[]};
}
