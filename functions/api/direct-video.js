import {onRequest as upload} from '../upload/index.js';
const CHUNK=8*1024*1024;
function cors(origin){return{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type, X-Part-Index','Access-Control-Max-Age':'600','Cache-Control':'no-store','Vary':'Origin'};}
function response(status,message,origin='null'){return Response.json({success:false,message},{status,headers:cors(origin)});}
export async function onRequest(context){
 const {request,env}=context,origin=request.headers.get('Origin')||'';
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors(origin)});
 if(request.method!=='POST')return response(405,'不支持的操作',origin);
 if(!env.IMAGE_HOST_VIDEO_SIGNING_KEY||env.IMAGE_HOST_VIDEO_SIGNING_KEY.length<32)return response(503,'视频直传尚未配置',origin);
 const token=(request.headers.get('Authorization')||'').replace(/^Bearer /,''),parts=token.split('.');
 if(parts.length!==2||parts[0].length>4096||!/^[a-f0-9]{64}$/.test(parts[1]))return response(401,'直传授权无效',origin);
 let data;
 try{
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.IMAGE_HOST_VIDEO_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const signature=Uint8Array.from(parts[1].match(/../g),hex=>parseInt(hex,16));
  if(!await crypto.subtle.verify('HMAC',key,signature,new TextEncoder().encode(parts[0])))return response(401,'直传授权无效',origin);
  const raw=parts[0].replace(/-/g,'+').replace(/_/g,'/');data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw),c=>c.charCodeAt(0))));
 }catch{return response(401,'直传授权无效',origin)}
 if(data.origin!==origin||!origin||!Number.isSafeInteger(data.expires)||data.expires<Date.now()||data.expires>Date.now()+16*60000)return response(401,'直传授权已过期或来源不一致',origin);
 const image=String(data.mime).startsWith('image/'),extensions={'video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov','image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'};
 if(!Object.hasOwn(extensions,data.mime)||!new RegExp('^'+(image?'generated':'videos')+'/[a-f0-9]{32}$').test(data.folder||'')||!/^[a-f0-9]{64}\.(mp4|webm|mov|png|jpg|webp)$/.test(data.name||'')||!data.name.endsWith(extensions[data.mime])||typeof data.id!=='string'||!Number.isSafeInteger(data.size)||data.size<1||data.size>(image?20:200)*1024*1024||data.count!==Math.ceil(data.size/CHUNK))return response(401,'直传范围无效',origin);
 const index=Number(request.headers.get('X-Part-Index'));
 if(!request.headers.has('X-Part-Index')||!Number.isInteger(index)||index<0||index>=data.count)return response(400,'视频分块序号无效',origin);
 const expected=Math.min(CHUNK,data.size-index*CHUNK),reader=request.body?.getReader();
 if(!reader)return response(400,'缺少视频分块',origin);
 let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>expected){await reader.cancel();return response(413,'分块超过授权大小',origin)}chunks.push(value)}}finally{reader.releaseLock()}
 if(size!==expected)return response(400,'视频分块大小不一致',origin);
 // Construct every field from the verified capability, never from caller paths.
 const target=new URL('/upload',request.url);target.search=new URLSearchParams({uploadChannel:'cfr2',autoRetry:'false',chunked:'true',returnFormat:'full',uploadFolder:data.folder}).toString();
 const form=new FormData();for(const [key,value]of Object.entries({originalFileName:data.name,originalFileType:data.mime,totalChunks:data.count,uploadId:data.id,chunkIndex:index}))form.set(key,String(value));
 form.set('file',new Blob(chunks,{type:data.mime}),data.name);
 const safeRequest=new Request(target,{method:'POST',body:form});
 try{
  const result=await upload({...context,request:safeRequest,data:{...context.data,directVideoAuthorized:true}});
  const headers=new Headers(result.headers);for(const [key,value]of Object.entries(cors(origin)))headers.set(key,value);
  return new Response(result.body,{status:result.status,headers});
 }catch{return response(502,'视频直传失败，请重试，本地视频已保留',origin)}
}
