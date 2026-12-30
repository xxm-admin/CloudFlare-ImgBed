import {fetchAccountUsage} from './cloudflare-usage.mjs';
import {normalizeUsage} from './usage-normalize.mjs';
import {QuotaStore} from './quota-store.mjs';
export async function refreshQuota(env,{fetchImpl=fetch,now=()=>Date.now()}={}){
 if(env.IMAGE_QUOTA_MONITOR_ENABLED!=='true')return{status:'disabled'};
 // Never silently infer calendar months or copy a deployment OAuth token.
 if(!env.CLOUDFLARE_ANALYTICS_TOKEN||!env.CLOUDFLARE_ACCOUNT_ID||!env.img_d1?.prepare)return{status:'not_configured'};
 const explicit=value=>typeof value==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value);
 if(!explicit(env.IMAGE_QUOTA_PERIOD_START)||!explicit(env.IMAGE_QUOTA_PERIOD_END))return{status:'period_not_configured'};
 const periodStart=Date.parse(env.IMAGE_QUOTA_PERIOD_START),periodEnd=Date.parse(env.IMAGE_QUOTA_PERIOD_END),time=now();
 if(!Number.isFinite(periodStart)||!Number.isFinite(periodEnd)||periodStart>=time||periodEnd<=time||periodEnd-periodStart>32*86400000)return{status:'period_invalid_or_expired'};
 const raw=await fetchAccountUsage({accountId:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_ANALYTICS_TOKEN,from:new Date(periodStart).toISOString(),to:new Date(time).toISOString(),fetchImpl});
 const normalized=normalizeUsage(raw,{periodStart,periodEnd,now:now()});
 const store=new QuotaStore(env.img_d1,env.CLOUDFLARE_ACCOUNT_ID,{now});await store.snapshot(normalized);
 return{status:'updated',officialClassA:normalized.classA,officialClassB:normalized.classB,unknownRequests:normalized.unknownRequests,checkedAt:normalized.checkedAt};
}
