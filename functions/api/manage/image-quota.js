import {QuotaStore} from '../../../quota-guard/quota-store.mjs';
import {limits} from '../../../quota-guard/policy.mjs';
export async function onRequestGet({env}){
 const headers={'Cache-Control':'no-store'};
 const enabled=env.IMAGE_QUOTA_ENABLED==='true';
 if(!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID||''))return Response.json({success:true,enabled,configured:false},{headers});
 try{
  const state=await new QuotaStore(env.img_d1,env.CLOUDFLARE_ACCOUNT_ID).state();
  if(!state)return Response.json({success:true,enabled,configured:true,snapshotAvailable:false},{headers});
  const protectionA=state.cloud_a+state.unknown_requests+state.reserved_a,protectionB=state.cloud_b+state.unknown_requests+state.reserved_b;
  return Response.json({success:true,enabled,configured:true,snapshotAvailable:true,stale:state.valid_until<=Date.now(),
   periodStart:state.period_start,periodEnd:state.period_end,checkedAt:state.checked_at,coveredThrough:state.covered_through,
   officialKnownClassA:state.cloud_a,officialKnownClassB:state.cloud_b,unknownRequests:state.unknown_requests,
   reservedA:state.reserved_a,reservedB:state.reserved_b,protectionA,protectionB,limitA:limits.classAStop,limitB:limits.classBStop,
   protectionRemainingA:Math.max(0,limits.classAStop-protectionA),protectionRemainingB:Math.max(0,limits.classBStop-protectionB),
   note:'保护值含预留及保守重复覆盖，不是实际计费或账单金额。'},{headers});
 }catch{return Response.json({success:false,code:'IMAGE_QUOTA_UNAVAILABLE',message:'用量统计暂不可用'},{status:503,headers});}
}
