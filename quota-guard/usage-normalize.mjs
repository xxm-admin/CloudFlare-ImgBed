const A=new Set(['ListBuckets','PutBucket','ListObjects','PutObject','CopyObject','CompleteMultipartUpload','CreateMultipartUpload','LifecycleStorageTierTransition','ListMultipartUploads','UploadPart','UploadPartCopy','ListParts','PutBucketEncryption','PutBucketCors','PutBucketLifecycleConfiguration']);
const B=new Set(['HeadBucket','HeadObject','GetObject','UsageSummary','GetBucketEncryption','GetBucketLocation','GetBucketCors','GetBucketLifecycleConfiguration']);
const FREE=new Set(['DeleteObject','DeleteBucket','AbortMultipartUpload']);
function amount(value){if(typeof value!=='number'||!Number.isFinite(value)||value<0||!Number.isSafeInteger(Math.ceil(value)))throw Error('INVALID_ANALYTICS_AMOUNT');return Math.ceil(value);}
export function normalizeUsage(raw,{periodStart,periodEnd,now=Date.now()}={}){
 if(!Number.isSafeInteger(periodStart)||!Number.isSafeInteger(periodEnd)||periodStart>now||periodEnd<=now||periodEnd-periodStart>32*86400000)throw Error('INVALID_VERIFIED_BILLING_PERIOD');
 if(!raw||!Array.isArray(raw.operations)||!Array.isArray(raw.storage)||Date.parse(raw.from)!==periodStart||!Number.isFinite(Date.parse(raw.to))||Date.parse(raw.to)>now||Date.parse(raw.to)<=periodStart||now-Date.parse(raw.to)>120000||!Number.isSafeInteger(raw.fetchedAt)||raw.fetchedAt>now||now-raw.fetchedAt>600000)throw Error('INVALID_ANALYTICS_WINDOW');
 let classA=0,classB=0,unknownRequests=0;
 const unknownActions=new Set();
 for(const row of raw.operations){
  const action=row?.dimensions?.actionType,count=amount(row?.sum?.requests);
  if(typeof action!=='string'||!action)throw Error('INVALID_ANALYTICS_ACTION');
  if(A.has(action))classA+=count;else if(B.has(action))classB+=count;
  else if(!FREE.has(action)){unknownRequests+=count;unknownActions.add(action);}
 }
 // Latest snapshot per bucket, not a sum across historical time buckets.
 const latest=new Map();
 for(const row of raw.storage){
  const name=row?.dimensions?.bucketName,time=Date.parse(row?.dimensions?.datetime);
  if(typeof name!=='string'||!name||!Number.isFinite(time)||time>now)throw Error('INVALID_STORAGE_SNAPSHOT');
  const size=amount(row.max?.payloadSize)+amount(row.max?.metadataSize);
  if(!latest.has(name)||time>latest.get(name).time)latest.set(name,{time,size});
 }
 const storageBytes=[...latest.values()].reduce((sum,row)=>sum+row.size,0);
 if(![classA,classB,unknownRequests,storageBytes].every(Number.isSafeInteger))throw Error('ANALYTICS_OVERFLOW');
 return{periodStart,periodEnd,classA,classB,unknownRequests,unknownActions:[...unknownActions].sort(),storageBytes,checkedAt:raw.fetchedAt,coveredThrough:Date.parse(raw.to),validUntil:Math.min(raw.fetchedAt+600000,periodEnd)};
}
