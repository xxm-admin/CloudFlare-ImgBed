import test from 'node:test';import assert from 'node:assert/strict';
import {database} from './support/guard-sqlite.mjs';
import {D1Database} from '../functions/utils/d1Database.js';
import {CleanupStore} from '../quota-guard/cleanup-store.mjs';
import {withUploadProtection} from '../quota-guard/runtime.mjs';
import {protocolResponse,verifyUploadProtocol} from '../quota-guard/protocol.mjs';
const schema=new URL('./fixtures/image-guard-base.sql',import.meta.url),guard=new URL('../quota-guard/cleanup-schema.sql',import.meta.url);
async function fixture(action){const db=await database(schema,guard);try{await action(db,new D1Database(db),new CleanupStore(db));}finally{await db.close();}}
const metadata={TimeStamp:Date.now(),FileName:'test.png',FileType:'image/png',FileSizeBytes:1000,FileSize:'0.00',Channel:'CloudflareR2',ChannelName:'R2_env'};
test('2.7.8 adapter updates the same file without double counting deployed summary triggers',()=>fixture(async(db,adapter,store)=>{
 await adapter.putFile('test.png','',{metadata});assert.equal(await store.bytes(),1000);
 await adapter.putFile('test.png','',{metadata});assert.equal(await store.bytes(),1000);
 await adapter.putFile('test.png','',{metadata:{...metadata,Label:'safe',FileSizeBytes:2000}});assert.equal(await store.bytes(),2000);
 assert.equal((await db.prepare("SELECT count FROM file_usage WHERE kind='CloudflareR2'").first()).count,1);
 await adapter.deleteFile('test.png');assert.equal(await store.bytes(),0);
}));
test('2.7.8 metadata save stays inside the same R2 object lock and releases on completion',()=>fixture(async(db,adapter,store)=>{
 const env={img_d1:db,img_r2:{delete:async()=>{},put:async()=>{}},IMAGE_GUARD_ENABLED:'true'};
 await withUploadProtection({env},async context=>{
  await context.env.img_r2.put('new.png','bytes');assert.equal(await store.lock('object','new.png','cleanup'),null);
  await adapter.putFile('new.png','',{metadata});assert.equal(await store.bytes(),1000);
 });
 const unlocked=await store.lock('object','new.png','cleanup');assert.ok(unlocked);await store.unlock(unlocked);
}));
test('readiness verifies deployed schema and refuses a different resource identity',()=>fixture(async(db)=>{
 const env={img_d1:db,img_r2:{put(){},delete(){}},IMAGE_GUARD_ENABLED:'true',IMAGE_GUARD_PAGES_URL:'https://images.example',IMAGE_GUARD_RESOURCE_ID:'test-resource'};
 assert.equal(await verifyUploadProtocol(env,async url=>protocolResponse({request:new Request(url),env})),true);
 assert.equal(await verifyUploadProtocol({...env,IMAGE_GUARD_RESOURCE_ID:'other'},async url=>protocolResponse({request:new Request(url),env})),false);
}));
