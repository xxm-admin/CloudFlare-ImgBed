const DAY=86400000;
export const limits=Object.freeze({storageTriggerBytes:9e9,cleanupTargetBytes:5e9,classAStop:8e5,classBStop:8e6,usageMaxAgeMs:600000,cleanupAgeDays:Object.freeze([5,3,1]),cleanupBatchSize:100});
const valid=n=>Number.isSafeInteger(n)&&n>=0;
// Storage thresholds trigger cleanup, not upload suspension. Request quotas remain separate.
export function admission(snapshot,reserved,request,now=Date.now()){
 if(!snapshot||!valid(snapshot.storageBytes)||!valid(snapshot.classA)||!valid(snapshot.classB)||!valid(snapshot.observedAt)||snapshot.observedAt>now||now-snapshot.observedAt>limits.usageMaxAgeMs)return{allowed:false,reason:'USAGE_UNAVAILABLE_OR_STALE'};
 if(!reserved||!['storageBytes','classA','classB'].every(k=>valid(reserved[k])))return{allowed:false,reason:'RESERVATIONS_UNAVAILABLE'};
 if(!request||!['put','get','head','list','delete'].includes(request.operation)||!valid(request.bytes??0)||(request.operation==='put'&&!valid(request.bytes)))return{allowed:false,reason:'INVALID_OPERATION'};
 if(request.operation==='delete')return{allowed:true};
 const a=snapshot.classA+reserved.classA,b=snapshot.classB+reserved.classB;
 if(['put','list'].includes(request.operation)&&a+1>limits.classAStop)return{allowed:false,reason:'CLASS_A_LIMIT'};
 if(['get','head'].includes(request.operation)&&b+1>limits.classBStop)return{allowed:false,reason:'CLASS_B_LIMIT'};
 if(request.operation==='put'&&snapshot.storageBytes+reserved.storageBytes+request.bytes>limits.storageTriggerBytes)return{allowed:true,cleanup:true};
 return{allowed:true};
}
// Preview only. Age is the criterion, even for referenced/unbacked-up images.
// Executor must serialize batches and persist the active cleanup session down to 5GB.
export function cleanupPlan(files,storageBytes,now=Date.now(),{continuing=false,batchSize=limits.cleanupBatchSize}={}){
 if(!valid(storageBytes))throw Error('Storage usage unavailable');
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>limits.cleanupBatchSize)throw Error('Invalid cleanup batch size');
 const empty={items:[],projectedBytes:storageBytes,blocked:false,hasMore:false,insufficient:false};
 if(storageBytes<=limits.cleanupTargetBytes||(!continuing&&storageBytes<=limits.storageTriggerBytes))return empty;
 const inventory=files.filter(f=>f&&typeof f.key==='string'&&f.key&&valid(f.size)&&f.size>0&&valid(f.uploadedAt)&&f.uploadedAt<now-DAY).sort((a,b)=>a.uploadedAt-b.uploadedAt||a.key.localeCompare(b.key));
 const candidates=[],seen=new Set();
 for(const ageDays of limits.cleanupAgeDays)for(const file of inventory){
  if(seen.has(file.key)||file.uploadedAt>=now-ageDays*DAY)continue;
  seen.add(file.key);candidates.push({key:file.key,size:file.size,uploadedAt:file.uploadedAt,ageDays});
 }
 let projected=storageBytes;const items=[];
 for(const file of candidates){
  if(projected<=limits.cleanupTargetBytes||items.length>=batchSize)break;
  items.push(file);projected-=file.size;
 }
 const hasMore=projected>limits.cleanupTargetBytes&&candidates.length>items.length;
 return{items,projectedBytes:Math.max(0,projected),blocked:false,hasMore,insufficient:projected>limits.cleanupTargetBytes&&!hasMore};
}
