// Hold per-object write locks through BOTH R2 write and file-index commit.
// Different object keys continue uploading normally during cleanup.
export function lockUploads(bucket,store){
 const held=new Map();
 async function acquire(key){
  if(held.has(key))return held.get(key);
  const lock=await store.lock('object',key);
  if(!lock)throw Object.assign(Error('This image is being maintained; retry this upload'),{code:'IMAGE_OBJECT_BUSY',status:409});
  held.set(key,lock);return lock;
 }
 const proxy=new Proxy(bucket,{get(target,name){
  if(name==='put')return async(key,...args)=>{await acquire(key);return target.put(key,...args);};
  if(name==='createMultipartUpload')return async(key,...args)=>{
   // Creating parts does not replace an existing object; only completion does.
   return wrapMultipart(await target.createMultipartUpload(key,...args),key);
  };
  if(name==='resumeMultipartUpload')return(key,...args)=>wrapMultipart(target.resumeMultipartUpload(key,...args),key);
  const value=Reflect.get(target,name,target);return typeof value==='function'?value.bind(target):value;
 }});
 function wrapMultipart(upload,key){return new Proxy(upload,{get(target,name){
  if(name==='complete')return async(...args)=>{await acquire(key);return target.complete(...args);};
  const value=Reflect.get(target,name,target);return typeof value==='function'?value.bind(target):value;
 }});}
 return{bucket:proxy,async hold(keys){for(const key of [...new Set(keys)].sort())await acquire(key);},async release(){const locks=[...held.values()];held.clear();await Promise.all(locks.map(lock=>store.unlock(lock)));}};
}
