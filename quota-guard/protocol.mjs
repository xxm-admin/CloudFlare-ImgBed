export const UPLOAD_PROTOCOL='merchantdesk-image-lock-v1';

// Public readiness probe, no credentials/config dump. Nonces prevent stale cache
// responses from authorizing a cleanup after Pages has been rolled back.
export async function protocolResponse({request,env}){
 const headers={'Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const nonce=new URL(request.url).searchParams.get('nonce')||'';
 try{
  if(env.IMAGE_GUARD_ENABLED!=='true'||!env.IMAGE_GUARD_RESOURCE_ID||env.img_url?.get||!env.img_d1?.prepare||!env.img_r2?.put||!env.img_r2?.delete)throw Error('disabled');
  const ready=await env.img_d1.prepare('SELECT id FROM image_guard_cleanup WHERE id=1').first();
  if(!ready)throw Error('schema missing');
  return new Response(JSON.stringify({protocol:UPLOAD_PROTOCOL,enabled:true,schemaReady:true,resourceId:env.IMAGE_GUARD_RESOURCE_ID,nonce}),{headers});
 }catch{return new Response(JSON.stringify({enabled:false,protocol:UPLOAD_PROTOCOL}),{status:503,headers});}
}

export async function verifyUploadProtocol(env,fetchImpl=fetch){
 try{
  const url=new URL(env.IMAGE_GUARD_PAGES_URL);
  if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!env.IMAGE_GUARD_RESOURCE_ID)return false;
  url.pathname='/api/image-guard';const nonce=crypto.randomUUID();url.searchParams.set('nonce',nonce);
  const response=await fetchImpl(url,{headers:{'Cache-Control':'no-cache'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))return false;
  const raw=await response.json();
  return raw.protocol===UPLOAD_PROTOCOL&&raw.enabled===true&&raw.schemaReady===true&&raw.nonce===nonce&&raw.resourceId===env.IMAGE_GUARD_RESOURCE_ID;
 }catch{return false;}
}
