import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {createHmac,webcrypto} from 'node:crypto';
globalThis.crypto??=webcrypto;
const secret='test-only-direct-video-signing-key-32',origin='https://workbench.test';
const source=(await readFile(new URL('../functions/api/direct-video.js',import.meta.url),'utf8')).replace("import {onRequest as upload} from '../upload/index.js';","const upload=context=>globalThis.directVideoTestUpload(context);");
const {onRequest}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function token(extra={}){const data={id:'session',folder:'videos/'+'a'.repeat(32),name:'b'.repeat(64)+'.mp4',mime:'video/mp4',size:3,count:1,origin,expires:Date.now()+60000,...extra};const raw=Buffer.from(JSON.stringify(data)).toString('base64url');return raw+'.'+createHmac('sha256',secret).update(raw).digest('hex');}
const context=(ticket=token(),extra={})=>({env:{IMAGE_HOST_VIDEO_SIGNING_KEY:secret},data:{},request:new Request('https://image.test/api/direct-video',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+ticket,'X-Part-Index':'0',...extra},body:new Uint8Array([1,2,3])})});
test('direct edge upload accepts only the exact signed destination and bounded raw chunk',async()=>{
 let calls=0;globalThis.directVideoTestUpload=async c=>{calls++;assert.equal(c.data.directVideoAuthorized,true);assert.equal(new URL(c.request.url).searchParams.get('uploadFolder'),'videos/'+'a'.repeat(32));const form=await c.request.formData();assert.equal(form.get('uploadId'),'session');assert.equal(form.get('file').size,3);assert.equal(c.request.headers.has('Authorization'),false);return Response.json({success:true});};
 const r=await onRequest(context());assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(calls,1);
 for(const input of [context(token({expires:Date.now()-1})),context(token(),{Origin:'https://evil.test'}),context(token({folder:'other-owner'})),context('invalid')])assert.equal((await onRequest(input)).status,401);
 assert.equal(calls,1);delete globalThis.directVideoTestUpload;
});
test('image capabilities cannot cross MIME, directory or size boundaries',async()=>{
 let calls=0;globalThis.directVideoTestUpload=async c=>{calls++;assert.equal(new URL(c.request.url).searchParams.get('uploadFolder'),'generated/'+'a'.repeat(32));return Response.json({success:true});};
 const image={folder:'generated/'+'a'.repeat(32),name:'b'.repeat(64)+'.webp',mime:'image/webp'};
 assert.equal((await onRequest(context(token(image)))).status,200);
 for(const change of [{folder:'videos/'+'a'.repeat(32)},{name:'b'.repeat(64)+'.mp4'},{size:21*1024*1024,count:3}])assert.equal((await onRequest(context(token({...image,...change})))).status,401);
 assert.equal(calls,1);delete globalThis.directVideoTestUpload;
});
