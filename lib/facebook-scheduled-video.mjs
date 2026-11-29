import {facebookCaptionsMatch} from './facebook-caption.mjs';
import {validateVideo,facebookVideoPermalink} from './scheduled-videos.mjs';
const PAGE='1271936012676830';
const fail=(code='FB_VIDEO_UPLOAD_REVIEW')=>{const error=Error('Facebook video needs review. Do not resend.');error.code=code;throw error;};
export async function uploadSavedFacebookVideo(page,snapshot,bytes){
 validateVideo(snapshot,bytes);
 const body=new FormData();body.set('source',new Blob([bytes],{type:'video/mp4'}),'lyribop-video.mp4');body.set('description',snapshot.caption);body.set('published','true');
 const response=await page.fetch('https://graph-video.facebook.com/v26.0/'+PAGE+'/videos',{method:'POST',headers:{Authorization:'Bearer '+page.token},body,redirect:'error',signal:AbortSignal.timeout(60000)});
 const result=await response.json();if(!response.ok||result.error||!/^\d+$/.test(result.id||''))fail();return result.id;
}
export async function verifySavedFacebookVideo(page,snapshot,id,{wait=ms=>new Promise(resolve=>setTimeout(resolve,ms)),attempts=12}={}){
 if(!/^\d+$/.test(id||'')||!Number.isInteger(attempts)||attempts<1||attempts>12)fail();
 let reason='FB_VIDEO_NOT_READY';
 for(let n=0;n<attempts;n++){
  let video;
  try{video=await page.call('/'+id+'?fields=id,from,description,published,status,permalink_url');}catch{reason='FB_VIDEO_READ_FAILED';}
  if(video){
   if((video.id&&video.id!==id)||(video.from?.id&&video.from.id!==PAGE))fail('FB_VIDEO_IDENTITY_MISMATCH');
   if(video.status?.video_status==='error')fail('FB_VIDEO_PROCESSING_ERROR');
   const captionMatches=facebookCaptionsMatch(video.description,snapshot.caption);
   const permalink=facebookVideoPermalink(video.permalink_url,id);
   if(video.id===id&&video.from?.id===PAGE&&captionMatches&&video.published===true&&video.status?.video_status==='ready'&&permalink)return permalink;
   reason=video.id!==id||video.from?.id!==PAGE?'FB_VIDEO_IDENTITY_INCOMPLETE':!captionMatches?'FB_VIDEO_CAPTION_NOT_CONFIRMED':!permalink?'FB_VIDEO_LINK_NOT_CONFIRMED':'FB_VIDEO_NOT_READY';
  }
  // Read-only polling of the same permanent video ID. Never upload again.
  if(n+1<attempts)await wait(5000);
 }
 fail(reason);
}
