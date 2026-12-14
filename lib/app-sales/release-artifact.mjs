import https from 'node:https';
import {createHash} from 'node:crypto';
export function releaseUrl(value){
 let url;try{url=new URL(value);}catch{}
 if(!url||url.protocol!=='https:'||url.hostname!=='lyribop.com'||url.port||url.username||url.password||url.search||url.hash||!/^\/downloads\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/.test(url.pathname))throw Object.assign(Error('Use an HTTPS ZIP file under lyribop.com/downloads/.'),{status:400});
 return url.href;
}
// Stream only from the approved download host. Never follow redirects or buffer
// the customer installer in memory. The checksum is the one reviewed by Admin.
export function verifyReleaseArtifact(value,expected,{get=https.get,maxBytes=512*1024*1024,timeout=30000}={}){
 const url=releaseUrl(value);
 if(!/^[a-f0-9]{64}$/.test(expected||''))throw Object.assign(Error('Enter the full SHA-256 checksum.'),{status:400});
 return new Promise((resolve,reject)=>{
  let settled=false,request;
  const fail=message=>{if(settled)return;settled=true;reject(Object.assign(Error(message),{status:400}));};
  request=get(url,{headers:{Accept:'application/zip','Accept-Encoding':'identity'}},response=>{
   if(response.statusCode!==200){response.resume();fail('The release ZIP must be directly available with HTTP 200. Redirects are not accepted.');return;}
   if(Number(response.headers['content-length'])>maxBytes){response.destroy();fail('The release ZIP exceeds the permitted size.');return;}
   let bytes=0,signature=Buffer.alloc(0);const hash=createHash('sha256');
   response.on('data',chunk=>{if(settled)return;bytes+=chunk.length;if(bytes>maxBytes){response.destroy();fail('The release ZIP exceeds the permitted size.');return;}hash.update(chunk);if(signature.length<4)signature=Buffer.concat([signature,chunk]).subarray(0,4);});
   response.on('error',()=>fail('The release download was interrupted. The draft remains unpublished.'));
   response.on('aborted',()=>fail('The release download was interrupted. The draft remains unpublished.'));
   response.on('end',()=>{if(settled)return;if(signature.toString('hex')!=='504b0304'){fail('The hosted file is not a supported ZIP archive.');return;}const actual=hash.digest('hex');if(actual!==expected){fail('The hosted ZIP checksum does not match the reviewed release.');return;}settled=true;resolve({sha256:actual,bytes});});
  });
  request.setTimeout(timeout,()=>{fail('The release download timed out. The draft remains unpublished.');request.destroy();});
  request.on('error',()=>fail('The release file could not be reached. The draft remains unpublished.'));
 });
}
