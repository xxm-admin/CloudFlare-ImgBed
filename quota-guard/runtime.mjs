import {CleanupStore} from './cleanup-store.mjs';
import {runCleanup} from './cleanup-runner.mjs';
import {lockUploads} from './upload-lock.mjs';
import {verifyUploadProtocol} from './protocol.mjs';
import {quotaBucket} from './quota-bucket.mjs';

export function enabled(env){return env.IMAGE_GUARD_ENABLED==='true';}
export function cleanupResources(env){
 if(!env.img_d1?.prepare||env.img_url?.get||!env.img_r2?.delete)throw Error('IMAGE_GUARD_REQUIRES_D1_AND_R2');
 return{store:new CleanupStore(env.img_d1),bucket:env.img_r2};
}
export async function maintainImages(env,{fetchImpl=fetch}={}){
 if(!enabled(env))return{status:'disabled',deleted:0};
 // Dual opt-in: deleting requires BOTH flags. Defaults remain preview-only.
 const dryRun=env.IMAGE_GUARD_DELETE_ENABLED!=='true';
 if(!dryRun&&!await verifyUploadProtocol(env,fetchImpl))return{status:'blocked_upload_protocol',deleted:0};
 return runCleanup({...cleanupResources(env),dryRun});
}
export function protectUploads(env){
 if(!enabled(env)&&env.IMAGE_QUOTA_ENABLED!=='true')return null;
 const {store,bucket}=cleanupResources(env);
 const limited=quotaBucket({...env,img_r2:bucket});
 return enabled(env)?lockUploads(limited,store):{bucket:limited,hold:async()=>{},release:async()=>{}};
}
export async function withUploadProtection(context,handler){
 const protection=protectUploads(context.env);
 if(!protection)return handler(context);
 // Never mutate the shared Cloudflare env object across concurrent requests.
 try{return await handler({...context,env:{...context.env,img_r2:protection.bucket},imageProtection:protection});}
 finally{await protection.release();}
}
