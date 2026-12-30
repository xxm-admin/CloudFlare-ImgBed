import {cleanupPlan,limits} from './policy.mjs';

// No ListObjects, HEAD, thumbnails, or automatic retries of ambiguous writes.
// Caller must install the matching upload lock middleware before enabling cleanup.
export async function runCleanup({store,bucket,now=()=>Date.now(),dryRun=true,batchSize=20}){
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>limits.cleanupBatchSize)throw Error('Invalid cleanup batch size');
 const lease=await store.lock('job','cleanup');
 if(!lease)return{status:'busy',deleted:0};
 let deleted=0,deletedBytes=0;
 try{
  const state=await store.state();
  if(!state)throw Error('CLEANUP_SCHEMA_MISSING');
  let capacity=await store.bytes();
  if(!state.active&&capacity<=limits.storageTriggerBytes)return{status:'idle',deleted:0,bytes:capacity};
  if(capacity<=limits.cleanupTargetBytes){if(!dryRun)await store.status(false,'complete');return{status:'complete',deleted:0,bytes:capacity};}
  const cutoff=now()-86400000;
  const files=await store.candidates(cutoff,batchSize+1);
  const plan=cleanupPlan(files,capacity,now(),{continuing:true,batchSize});
  if(dryRun)return{status:'preview',deleted:0,bytes:capacity,plan};
  await store.status(true,'running');
  for(const item of plan.items){
   if(!await store.renew(lease))throw Error('CLEANUP_LEASE_LOST');
   const keyLease=await store.lock('object',item.key,'cleanup');
   // Do not skip busy old files and then delete younger ones in their place.
   if(!keyLease){await store.status(true,'object_busy');return{status:'object_busy',deleted,deletedBytes};}
   try{
    const current=await store.confirm(item);
    if(!current||current.uploadedAt!==item.uploadedAt||current.size!==item.size||current.uploadedAt>=now()-item.ageDays*86400000)continue;
    // Recount between deletions so other deletions or concurrent uploads are respected.
    capacity=await store.bytes();
    if(capacity<=limits.cleanupTargetBytes)break;
    if(!await store.renew(keyLease))throw Error('CLEANUP_OBJECT_LEASE_LOST');
    await bucket.delete(current.key);
    // Keep a failed database record for retry; never count an unconfirmed deletion twice.
    if(!await store.remove(current))throw Error('CLEANUP_RECORD_CHANGED');
    deleted++;deletedBytes+=current.size;
   }finally{await store.unlock(keyLease);}
  }
  const remaining=await store.bytes();
  const hasMore=remaining>limits.cleanupTargetBytes&&(await store.candidates(now()-86400000,1)).length>0;
  const status=remaining<=limits.cleanupTargetBytes?'complete':hasMore?'continuing':'insufficient_old_images';
  await store.status(hasMore,status);
  return{status,deleted,deletedBytes,bytes:remaining};
 }catch(error){
  if(!dryRun)await store.status(true,'error').catch(()=>{});
  // No file names, content, tokens, or upstream responses in scheduled logs.
  throw Error('Image cleanup failed; progress retained for retry',{cause:error});
 }finally{await store.unlock(lease);}
}
