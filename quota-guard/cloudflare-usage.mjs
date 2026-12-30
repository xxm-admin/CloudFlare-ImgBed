const endpoint='https://api.cloudflare.com/client/v4/graphql';
// Read-only analytics. No R2 ListObjects, HeadObject or image fetch is used.
export async function fetchAccountUsage({accountId,token,from,to,fetchImpl=fetch}){
 if(!/^[a-f0-9]{32}$/i.test(accountId||'')||!token)throw Error('Cloudflare account ID and analytics token required');
 const start=Date.parse(from),end=Date.parse(to);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>31*86400000)throw Error('Analytics window must be within 31 days');
 const query=`query Usage($accountTag:string!,$start:Time!,$storageStart:Time!,$end:Time!){viewer{accounts(filter:{accountTag:$accountTag}){r2OperationsAdaptiveGroups(limit:10000,filter:{datetime_geq:$start,datetime_lt:$end}){dimensions{actionType}sum{requests}}r2StorageAdaptiveGroups(limit:10000,filter:{datetime_geq:$storageStart,datetime_lt:$end},orderBy:[datetime_DESC]){dimensions{bucketName datetime}max{payloadSize metadataSize objectCount}}}}}`;
 const response=await fetchImpl(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query,variables:{accountTag:accountId,start:new Date(start).toISOString(),storageStart:new Date(Math.max(start,end-86400000)).toISOString(),end:new Date(end).toISOString()}}),signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!response.ok)throw Error('Cloudflare analytics HTTP '+response.status);
 const result=await response.json();if(result.errors?.length)throw Error('Cloudflare analytics rejected the query; usage was not updated');
 const account=result.data?.viewer?.accounts?.[0];if(!account||!Array.isArray(account.r2OperationsAdaptiveGroups)||!Array.isArray(account.r2StorageAdaptiveGroups))throw Error('Cloudflare analytics result incomplete');
 if(account.r2OperationsAdaptiveGroups.length>=10000||account.r2StorageAdaptiveGroups.length>=10000)throw Error('Analytics result may be truncated; usage was not updated');
 return{fetchedAt:Date.now(),from:new Date(start).toISOString(),to:new Date(end).toISOString(),operations:account.r2OperationsAdaptiveGroups,storage:account.r2StorageAdaptiveGroups};
}
