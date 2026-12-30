import {QuotaStore} from './quota-store.mjs';
// Small, bounded per-isolate leases. No per-request SQL rows or image copies.
// Unused/failed reservations are never refunded; protection totals are not bills.
const caches=new Map();
const QUOTA_BUCKET=Symbol.for('merchantdesk.quota-bucket');
function error(code,status){return Object.assign(Error(code==='IMAGE_QUOTA_EXHAUSTED'?'R2 请求次数已达保护阈值，请联系管理员':'R2 用量统计暂不可用，请稍后重试'),{code,status});}
export function clearQuotaLeaseCache(){caches.clear();}
export function quotaBucket(env,{now=()=>Date.now()}={}){
 const bucket=env.img_r2;if(env.IMAGE_QUOTA_ENABLED!=='true')return bucket;
 if(bucket?.[QUOTA_BUCKET])return bucket;
 if(!env.img_d1?.prepare||!env.IMAGE_GUARD_RESOURCE_ID||!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID||''))throw error('IMAGE_QUOTA_UNAVAILABLE',503);
 const store=new QuotaStore(env.img_d1,env.CLOUDFLARE_ACCOUNT_ID,{now});
 const resource=env.IMAGE_GUARD_RESOURCE_ID+':'+env.CLOUDFLARE_ACCOUNT_ID;
 if(!caches.has(resource)){if(caches.size>=8)caches.clear();caches.set(resource,{A:{left:0},B:{left:0}});}
 const budget=caches.get(resource);
 async function consume(kind){
  const slot=budget[kind];
  // Serialize only token acquisition, not the actual R2 request.
  const previous=slot.queue||Promise.resolve();let release;slot.queue=new Promise(resolve=>release=resolve);await previous;
  try{
   if(slot.left>0&&slot.expires>now()){slot.left--;return;}
   const units=kind==='A'?8:64;
   let lease=await store.reserve(kind,units),granted=units;
   if(!lease){lease=await store.reserve(kind,1);granted=1;}
   if(!lease){const state=await store.state();if(!state||state.valid_until<=now())throw error('IMAGE_QUOTA_UNAVAILABLE',503);throw error('IMAGE_QUOTA_EXHAUSTED',429);}
   slot.left=granted-1;slot.expires=Math.min(now()+60000,lease.valid_until,lease.period_end);
  }catch(e){if(e.code?.startsWith('IMAGE_QUOTA_'))throw e;throw error('IMAGE_QUOTA_UNAVAILABLE',503);}
  finally{release();}
 }
 function multipart(upload){return new Proxy(upload,{get(target,name){
  const value=Reflect.get(target,name,target);
  if(['uploadPart','uploadPartCopy','complete'].includes(name))return async(...args)=>{await consume('A');return value.apply(target,args);};
  if(name==='abort')return value.bind(target);
  if(typeof value==='function')return()=>{throw error('IMAGE_QUOTA_UNSUPPORTED_OPERATION',503);};
  return value;
 }});}
 return new Proxy(bucket,{get(target,name){
  if(name===QUOTA_BUCKET)return true;
  if(name==='resumeMultipartUpload')return(...args)=>multipart(target.resumeMultipartUpload(...args));
  if(name==='createMultipartUpload')return async(...args)=>{await consume('A');return multipart(await target.createMultipartUpload(...args));};
  const value=Reflect.get(target,name,target);
  // Legacy upload code compares the binding with an empty string. Preserve
  // ordinary object coercion; these methods never issue storage requests.
  if(name===Symbol.toPrimitive||name==='valueOf'||name==='toString')return typeof value==='function'?value.bind(target):value;
  const operations={put:'A',list:'A',get:'B',head:'B'};
  const kind=Object.hasOwn(operations,name)?operations[name]:undefined;
  if(kind)return async(...args)=>{await consume(kind);return value.apply(target,args);};
  if(name==='delete')return value.bind(target); // DeleteObject is free; cleanup must remain available.
  if(typeof value==='function')return()=>{throw error('IMAGE_QUOTA_UNSUPPORTED_OPERATION',503);};
  return value;
 }});
}
export function quotaFailureResponse(error){return Response.json({success:false,code:error.code,message:error.message},{status:error.status||503,headers:{'Cache-Control':'no-store','Retry-After':'60'}});}
