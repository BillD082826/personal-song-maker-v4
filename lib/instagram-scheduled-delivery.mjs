import {safeReadFetch,workerFailure} from './safe-read-retry.mjs';
import {isCollection,validateCollection,readCollectionArtwork} from './story-collections.mjs';
import {isVideo,validateVideo,instagramVideoEnabled,validInstagramLink,VIDEO_LIMIT} from './scheduled-videos.mjs';
import {jpegDimensions} from './instagram-scheduler-media.mjs';
// Inactive delivery adapter. Invoked only by an explicitly enabled approved scheduler.
import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {createHash} from 'node:crypto';
import {DeliveryRecords,validateDelivery} from './ad-delivery-records.mjs';
import {validatePreparedInstagramMedia} from './instagram-scheduler-media.mjs';
import {InstagramTestGraph} from './instagram-test-post.mjs';
const ACCOUNT='17841431950776323',ORIGIN='https://personal-song-maker-v5-test.onrender.com';
const fail=()=>{throw Error('Scheduled Instagram delivery needs review. Do not resend.');};
const numeric=x=>typeof x==='string'&&/^\d+$/.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
export class InstagramDeliveryRecords extends DeliveryRecords{
 async rememberContainer(planId,claimId,id){
  if(!numeric(id))fail();const r=await this.pool.query("UPDATE ad_scheduler_deliveries SET container_id=$3,updated_at=$4 WHERE plan_id=$1 AND claim_id=$2 AND platform='instagram' AND state='creating' AND container_id IS NULL RETURNING plan_id",[planId,claimId,id,this.clock().toISOString()]);if(r.rowCount!==1)fail();
 }
 async checkSavedApproval(db,planId,hash,at,destination){
  const a=(await db.query('SELECT * FROM ad_scheduler_instagram_approvals WHERE plan_id=$1 FOR SHARE',[planId])).rows[0];
  if(destination!==ACCOUNT||!a||a.status!=='approved'||a.destination_id!==ACCOUNT||a.snapshot_sha256!==hash||+new Date(a.scheduled_at)!==+new Date(at))fail();
 }
 async checkWorker(db){if((await db.query('SELECT enabled FROM ad_scheduler_instagram_worker WHERE id=1 FOR SHARE')).rows[0]?.enabled!==true)fail();}
}
export async function readScheduledInstagramArtwork(plan,png,publicRoot=resolve('public')){
 if(isVideo(plan?.snapshot)){validateVideo(plan.snapshot,png);return {bytes:png,url:ORIGIN+plan.snapshot.publishing_media.path,video:true};}
 if(isCollection(plan?.snapshot)){
  const items=[];
  for(const panel of validateCollection(plan.snapshot)){
   const m=panel.publishing_media;
   if(m?.format!=='jpeg'||m.source_sha256!==panel.image_sha256||! /^[a-f0-9]{64}$/.test(m.sha256||'')||m.path!==`/social-scheduler/${m.sha256}.jpg`)fail();
   const bytes=await readFile(resolve(publicRoot,'social-scheduler',m.sha256+'.jpg')),size=jpegDimensions(bytes);
   if(sha(bytes)!==m.sha256||bytes.length>8*1024*1024||size.width!==m.width||size.height!==m.height||size.width<320||size.width>1440||size.width/size.height<.8||size.width/size.height>1.91)fail();
   items.push({bytes,url:ORIGIN+m.path});
  }
  if(new Set(items.map(a=>{const s=jpegDimensions(a.bytes);return `${s.width}x${s.height}`;})).size!==1)fail();
  return {...items[0],items};
 }
 const m=plan?.snapshot?.publishing_media;
 if(m?.format!=='jpeg'||! /^[a-f0-9]{64}$/.test(m.sha256||'')||m.path!==`/social-scheduler/${m.sha256}.jpg`)fail();
 const jpeg=await readFile(resolve(publicRoot,'social-scheduler',m.sha256+'.jpg'));
 validatePreparedInstagramMedia({source_sha256:m.source_sha256,jpeg_sha256:m.sha256,path:m.path,width:m.width,height:m.height},png,jpeg);
 return {bytes:jpeg,url:ORIGIN+m.path};
}
export async function checkPublicInstagramArtwork(art,fetchImpl=fetch){
 if(art.items){for(const item of art.items)await checkPublicInstagramArtwork(item,fetchImpl);return;}
 if(typeof art?.url!=='string'||!new RegExp('^'+ORIGIN.replaceAll('.','\\.')+(art.video?'/social-scheduler-video/[a-f0-9]{64}\\.mp4$':'/social-scheduler/[a-f0-9]{64}\\.jpg$')).test(art.url))fail();
 const response=await safeReadFetch(fetchImpl)(art.url,{redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok||!response.headers.get('content-type')?.toLowerCase().startsWith(art.video?'video/mp4':'image/jpeg')||!response.body)fail();
 const chunks=[];let length=0;const reader=response.body.getReader();
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.length;if(length>(art.video?VIDEO_LIMIT:8*1024*1024)){await reader.cancel();fail();}chunks.push(Buffer.from(r.value));}}finally{reader.releaseLock();}
 if(sha(Buffer.concat(chunks))!==sha(art.bytes))fail();
}
export class ScheduledInstagramGraph extends InstagramTestGraph{
 createReel(account,url,caption){return this.call('/'+account+'/media',{media_type:'REELS',video_url:url,caption,share_to_feed:'true'});}
 createChild(account,url){return this.call('/'+account+'/media',{image_url:url,is_carousel_item:'true'});}
 createCarousel(account,children,caption){return this.call('/'+account+'/media',{media_type:'CAROUSEL',children:children.join(','),caption});}
 verify(id){return this.call('/'+id+'?fields=id,owner,permalink,caption,username,media_type,children{id,media_type}');}
 recent(account){return this.call('/'+account+'/media?fields=id,owner,username,caption,media_type,timestamp&limit=100');}
}
// All confirmation retries are GETs. A create or publish POST is never repeated.
const CONFIRM_INTERVAL=60000,CONFIRM_WINDOW=300000,CONFIRM_READS=5;
const within=(clock,deadline)=>{const now=+clock();return Number.isFinite(now)&&Number.isFinite(deadline)&&now>=deadline-CONFIRM_WINDOW&&now<deadline;};
async function confirmRead(read,inspect,{clock,wait,deadline}){
 for(let attempt=0;attempt<CONFIRM_READS;attempt++){
  if(!within(clock,deadline))fail();
  let result,available=false;
  try{result=await read();available=true;}catch{} // A read can be temporarily unavailable.
  if(!within(clock,deadline))fail();
  // Explicit mismatches throw immediately; only absent data or failed reads wait.
  if(available){const confirmed=inspect(result);if(confirmed!==null)return confirmed;}
  if(attempt<CONFIRM_READS-1){if(+clock()+CONFIRM_INTERVAL>=deadline)fail();await wait(CONFIRM_INTERVAL);}
 }
 fail();
}
function inspectPost(post,id,plan){
 if(!post||typeof post!=='object')return null;
 const expected={id,username:'lyribop',caption:plan.snapshot.caption,media_type:isVideo(plan.snapshot)?'VIDEO':isCollection(plan.snapshot)?'CAROUSEL_ALBUM':'IMAGE'};
 for(const [key,value] of Object.entries(expected))if(post[key]!==undefined&&post[key]!==null&&post[key]!==value)fail();
 if(post.owner?.id!==undefined&&post.owner.id!==ACCOUNT)fail();
 let link;
 if(post.permalink!==undefined&&post.permalink!==null&&post.permalink!==''){
  try{link=new URL(post.permalink);}catch{fail();}
  if(!validInstagramLink(link.href,isVideo(plan.snapshot)))fail();
 }
 if(Object.keys(expected).some(key=>post[key]===undefined||post[key]===null)||post.owner?.id===undefined||!link)return null;
 if(isCollection(plan.snapshot)){
  const children=post.children?.data;
  if(children===undefined)return null;
  if(!Array.isArray(children)||children.length!==4||children.some(c=>!numeric(c.id)||c.media_type!=='IMAGE')||new Set(children.map(c=>c.id)).size!==4)fail();
 }
 if(!link.pathname.endsWith('/'))link.pathname+='/';return link.href;
}
async function recoverPublishedMedia(graph,containerId,plan,startedAt,clock,wait){
 const type=isVideo(plan.snapshot)?'VIDEO':isCollection(plan.snapshot)?'CAROUSEL_ALBUM':'IMAGE';
 return confirmRead(async()=>{
  const status=await graph.status(containerId);
  return {status,list:status.status_code==='PUBLISHED'?await graph.recent(ACCOUNT):null};
 },({status,list})=>{
  if(!['FINISHED','IN_PROGRESS','PUBLISHED'].includes(status.status_code))fail();
  if(status.status_code!=='PUBLISHED')return null;
  const end=+clock();
  if(!Array.isArray(list?.data)||list.data.length>100||end<startedAt)fail();
  if(list.data.length===100&&list.data.every(p=>Date.parse(p.timestamp)>=startedAt-5000))fail();
  const matches=list.data.filter(p=>p.caption===plan.snapshot.caption&&p.media_type===type&&Date.parse(p.timestamp)>=startedAt-5000&&Date.parse(p.timestamp)<=end+5000);
  if(matches.length>1)fail();
  if(!matches.length)return null;
  const post=matches[0];if(!numeric(post.id)||post.owner?.id!==ACCOUNT||post.username!=='lyribop')fail();return {id:post.id};
 },{clock,wait,deadline:startedAt+CONFIRM_WINDOW});
}
export async function runScheduledInstagramDelivery({pool,records,connections,approval,requireWorkerEnabled=true,env=process.env,readArtwork=readScheduledInstagramArtwork,checkPublic=checkPublicInstagramArtwork,graphFactory=token=>new ScheduledInstagramGraph(token),wait=ms=>new Promise(r=>setTimeout(r,ms)),clock=()=>new Date()}){
 if(approval?.approved!==true||approval.platform!=='instagram'||approval.destination!==ACCOUNT||! /^[a-f0-9]{64}$/.test(approval.snapshot_sha256||'')||!Number.isFinite(Date.parse(approval.scheduled_at)))fail();
 const plan=(await pool.query('SELECT * FROM ad_scheduler_plans WHERE id=$1',[approval.plan_id])).rows[0];
 const png=(await pool.query('SELECT image FROM ad_scheduler_media WHERE sha256=$1',[plan?.snapshot?.image_sha256])).rows[0]?.image;
 if(plan?.platform!=='instagram'||validateDelivery(plan,png,ACCOUNT)!==approval.snapshot_sha256||+new Date(plan.scheduled_at)!==+new Date(approval.scheduled_at))fail();
 if(isVideo(plan.snapshot)&&!instagramVideoEnabled(env))throw Error('Instagram video publishing setup requires a separate test.');
 if(isCollection(plan.snapshot))await readCollectionArtwork(pool,plan.snapshot);
 let art;try{art=await readArtwork(plan,png);await checkPublic(art);}catch{throw workerFailure('Public Instagram media check failed.','media_check');}
 return connections.withCheckedConnection('instagram',async({token,accountId})=>{
  if(accountId!==ACCOUNT)fail();const graph=graphFactory(token);
  const claim=await records.reserve({planId:plan.id,destination:ACCOUNT,approved:true,expectedHash:approval.snapshot_sha256,expectedScheduledAt:approval.scheduled_at,requireSavedApproval:true,requireWorkerEnabled});
  let state='reserved',containerId=null;
  const advance=async(to,extra={})=>{await records.advance({planId:plan.id,claimId:claim.claim_id,from:state,to,requireSavedApproval:true,requireWorkerEnabled,...extra});state=to;};
  try{
   await advance('creating');
   let container;
   if(isVideo(plan.snapshot)){await records.checkCreating({planId:plan.id,claimId:claim.claim_id,requireWorkerEnabled});container=await graph.createReel(ACCOUNT,art.url,plan.snapshot.caption);}
   else if(isCollection(plan.snapshot)){
    if(!Array.isArray(art.items)||art.items.length!==4)fail();const children=[];
    for(const item of art.items){await records.checkCreating({planId:plan.id,claimId:claim.claim_id,requireWorkerEnabled});const child=await graph.createChild(ACCOUNT,item.url);if(!numeric(child.id)||children.includes(child.id))fail();children.push(child.id);let ready=false;for(let n=0;n<5;n++){const status=await graph.status(child.id);if(status.status_code==='FINISHED'){ready=true;break;}if(status.status_code!=='IN_PROGRESS')fail();if(n<4)await wait(3000);}if(!ready)fail();}
    await records.checkCreating({planId:plan.id,claimId:claim.claim_id,requireWorkerEnabled});
    container=await graph.createCarousel(ACCOUNT,children,plan.snapshot.caption);
   }else container=await graph.create({account_id:ACCOUNT,image_url:art.url,caption:plan.snapshot.caption});
   if(!numeric(container.id))fail();containerId=container.id;
   // Save the returned ID immediately, before checking readiness; permanent claim prevents retries.
   await records.rememberContainer(plan.id,claim.claim_id,containerId);
   if(isVideo(plan.snapshot)){
    const deadline=Math.min(+clock()+CONFIRM_WINDOW,+new Date(plan.scheduled_at)+CONFIRM_WINDOW);
    for(let attempt=0;;attempt++){
     // Recheck pause/revocation and the existing five-minute send window before each read.
     if(attempt>=CONFIRM_READS||!within(clock,deadline))fail();
     await records.checkCreating({planId:plan.id,claimId:claim.claim_id,requireWorkerEnabled});
     const status=await graph.status(containerId);
     if(!within(clock,deadline))fail();
     if(status.status_code==='FINISHED')break;
     if(status.status_code!=='IN_PROGRESS'||attempt===CONFIRM_READS-1||+clock()+CONFIRM_INTERVAL>=deadline)fail();
     await wait(CONFIRM_INTERVAL);
    }
   }else{
    let ready=false;for(let attempt=0;attempt<5;attempt++){const status=await graph.status(containerId);if(status.status_code==='FINISHED'){ready=true;break;}if(status.status_code!=='IN_PROGRESS')fail();if(attempt<4)await wait(3000);}if(!ready)fail();
   }
   await advance('container_ready',{containerId});if(isVideo(plan.snapshot)&&!instagramVideoEnabled(env))fail();await advance('publishing');
   const startedAt=+clock();let media;
   try{media=await graph.publish(ACCOUNT,containerId);if(!numeric(media?.id))fail();}
   catch{media=await recoverPublishedMedia(graph,containerId,plan,startedAt,clock,wait);}
   await advance('verifying',{remoteId:media.id});
   const permalink=await confirmRead(()=>graph.verify(media.id),post=>inspectPost(post,media.id,plan),{clock,wait,deadline:startedAt+CONFIRM_WINDOW});
   await advance('verified',{permalink});return {plan_id:plan.id,status:'verified',permalink};
  }catch(error){console.error('instagram delivery review',JSON.stringify({plan_id:plan.id,stage:state}));try{await advance('needs_review');}catch{}throw error;}
 });
}
