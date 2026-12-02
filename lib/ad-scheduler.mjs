import {PinterestVideoUploads} from './pinterest-video-uploads.mjs';
import {isVideo,validateVideo,VIDEO_LIMIT} from './scheduled-videos.mjs';
import {validateCollection,validatePanel} from './story-collections.mjs';
import {campaignConversions} from './campaign-conversions.mjs';
import {readPinterestReview} from './pinterest-scheduler-review.mjs';
import { PinterestApprovals } from './pinterest-scheduler-approvals.mjs';
import { PinterestHostedWorker } from './pinterest-hosted-worker.mjs';
import {weeklySchedulerReport} from './scheduler-weekly-report.mjs';
import {InstagramHostedWorker} from './instagram-hosted-worker.mjs';
import {InstagramApprovals} from './instagram-scheduler-approvals.mjs';
import {readInstagramReview} from './instagram-scheduler-review.mjs';
import {preparedInstagramMedia} from './instagram-scheduler-media.mjs';
import {FacebookHostedWorker} from './facebook-hosted-worker.mjs';
import {scheduledDeliveryReport} from './scheduled-delivery-report.mjs';
import {FacebookPilotApprovals} from './facebook-pilot-approvals.mjs';
import {readFacebookPilotReview} from './facebook-pilot-review.mjs';
import {readSchedulerDryRun} from './ad-scheduler-dry-run.mjs';
import {verifiedFacebookTests} from './facebook-test-post.mjs';
import {verifiedInstagramTests} from './instagram-test-post.mjs';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const ROOT = fileURLToPath(new URL('../marketing/advertising-dashboard/', import.meta.url));
const ZONE = 'America/New_York';
const eastern = new Intl.DateTimeFormat('en-CA', {timeZone:ZONE, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function parts(date) { return Object.fromEntries(eastern.formatToParts(date).filter(p=>p.type!=='literal').map(p=>[p.type,p.value])); }
export function easternDay(date) {const p=parts(date);return `${p.year}-${p.month}-${p.day}`;}
export function resolveScheduledTime(day, time, now=new Date()) {
  if(typeof day!=='string'||typeof time!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('Choose a valid date and time.');
  const naive=new Date(`${day}T${time}:00Z`);
  if(!Number.isFinite(+naive)||naive.toISOString().slice(0,10)!==day)throw new Error('Choose a valid date.');
  const offsets=new Set();
  for(const shift of [-24,0,24]){
    const sample=new Date(+naive+shift*3600000),p=parts(sample);
    offsets.add(Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`)-Math.floor(+sample/60000)*60000);
  }
  const candidates=[...offsets].map(offset=>new Date(+naive-offset)).filter(date=>{const p=parts(date);return easternDay(date)===day&&`${p.hour}:${p.minute}`===time;});
  if(candidates.length!==1)throw new Error('That Eastern time is skipped or repeated by daylight saving. Choose another time.');
  const last=new Date(easternDay(now)+'T12:00:00Z');last.setUTCDate(last.getUTCDate()+14);
  if(day<easternDay(now)||day>last.toISOString().slice(0,10)||+candidates[0]<=+now)throw new Error('Choose a future time today or the next fourteen Eastern calendar days.');
  return candidates[0].toISOString();
}
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS ad_scheduler_settings (id INTEGER PRIMARY KEY CHECK(id=1),paused BOOLEAN NOT NULL DEFAULT FALSE);
INSERT INTO ad_scheduler_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ad_scheduler_media (sha256 TEXT PRIMARY KEY,image BYTEA NOT NULL);
CREATE TABLE IF NOT EXISTS ad_scheduler_plans (
 id UUID PRIMARY KEY,platform TEXT NOT NULL CHECK(platform IN ('facebook','instagram','pinterest')),
 scheduled_at TIMESTAMPTZ NOT NULL,local_day TEXT NOT NULL,local_time TEXT NOT NULL,
 snapshot JSONB NOT NULL,status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','canceled')),
 created_at TIMESTAMPTZ NOT NULL,canceled_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ad_scheduler_active_slot ON ad_scheduler_plans(platform,scheduled_at) WHERE status='planned';
`;
function tagFacebookCaption(caption, adId) {
  return caption.replace(/https:\/\/(?:(?:personal-song-maker-v5-test|lyribop)\.onrender\.com|lyribop\.com)(?=\/|\s|$)[^\s<>]*/g, link => {
    const url = new URL(link);
    for (const [key, value] of Object.entries({
      utm_source: 'facebook', utm_medium: 'social',
      utm_campaign: String(adId).startsWith('video-')?'scheduled-video':'scheduled-static', utm_content: 'ad-' + adId
    })) {
      if (!url.searchParams.has(key)) url.searchParams.set(key, value);
    }
    return url.href;
  });
}

export async function loadSchedulerCatalog(root=ROOT) {
  const [singles,captions,statuses,allAds]=await Promise.all(['ads.json','captions.json','ad-status.json','all-ads.json'].map(async f=>{try{return JSON.parse(await readFile(resolve(root,f),'utf8'));}catch(e){if(f==='all-ads.json'&&e.code==='ENOENT')return [];throw e;}}));
  const ads=[...singles.filter(a=>!a.images),...allAds.filter(a=>Array.isArray(a.images)&&a.images.length===4)];
  const staticCatalog=ads.map(a=>{
    const c=captions[a.platform]?.[String(a.id)]||'';
    const caption = typeof c === 'string' ? c : c.description || '';
    return {...a,format:a.images?'story_collection':'single_image',caption:a.platform === 'facebook' ? tagFacebookCaption(caption, a.id) : caption,pin_title:typeof c==='object'?c.title||'':'',destination:typeof c==='object'?c.link||'':'',ready:statuses[`static-${a.id}`]==='Ready to Post'};
  });
  const [videos,videoCaptions]=await Promise.all(['videos.json','video-captions.json'].map(async name=>{try{return JSON.parse(await readFile(resolve(root,name),'utf8'));}catch(e){if(e.code==='ENOENT')return name==='videos.json'?[]:{};throw e;}}));
  const prepared=JSON.parse(await readFile(resolve(root,'instagram-videos.json'),'utf8').catch(e=>{if(e.code==='ENOENT')return '[]';throw e;}));
  return [...staticCatalog,...videos.flatMap(v=>['facebook','instagram','pinterest'].flatMap(platform=>{const m=prepared.find(m=>m.id===v.id);if(platform==='instagram'&&!m)return [];return [{...v,...(platform==='instagram'?{video:m.video,prepared_video:m}:{}),platform,format:'video',caption:platform==='facebook'?tagFacebookCaption(videoCaptions.facebook?.[String(v.id)]||'', 'video-'+v.id):(platform==='instagram'?videoCaptions.instagram?.[String(v.id)]||'':videoCaptions.pinterest?.[String(v.id)]?.description||''),pin_title:platform==='pinterest'?videoCaptions.pinterest?.[String(v.id)]?.title||'':'',destination:platform==='pinterest'?videoCaptions.pinterest?.[String(v.id)]?.link||'':'',ready:statuses['video-'+v.id]==='Ready to Post'}];}))];
}
export function validatePlan(data,catalog,now=new Date()) {
  if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Invalid plan.');
  const ad=catalog.find(a=>Number.isInteger(data.ad_id)&&a.id===data.ad_id&&a.platform===data.platform&&a.ready&&(a.format==='video'?data.format==='video':data.format!=='video'));
  if(!ad)throw new Error('Choose an advertisement saved as Ready to Post for this platform.');
  if(!Array.isArray(data.slots)||!data.slots.length||data.slots.length>21)throw new Error('Choose between 1 and 21 times for one platform.');
  const caption=data.caption??ad.caption,title=data.pin_title??ad.pin_title,destination=data.destination??ad.destination;
  if(typeof caption!=='string'||!caption.trim()||caption.length>12000)throw new Error('Enter a caption of up to 12,000 characters.');
  if(typeof title!=='string'||title.length>100||typeof destination!=='string'||destination.length>2048)throw new Error('Check the Pinterest title and destination.');
  if(ad.platform==='pinterest'){
    let url;try{url=new URL(destination);}catch{}
    if(!title.trim()||!url||url.protocol!=='https:'||url.username||url.password)throw new Error('Pinterest needs a title and a valid HTTPS destination.');
  }
  const slots=data.slots.map(s=>{
    if(!s||typeof s!=='object')throw new Error('Invalid time slot.');
    return {day:s.day,time:s.time,instant:resolveScheduledTime(s.day,s.time,now)};
  });
  if(new Set(slots.map(s=>s.instant)).size!==slots.length)throw new Error('Choose different time slots.');
  return {ad,caption,title,destination,slots};
}
export class HostedScheduler {
  constructor(pool, {root=ROOT, clock=()=>new Date(),pinterestBoards=null}={}) {this.pool=pool;this.root=root;this.clock=clock;this.pinterestBoards=pinterestBoards;this.initializing=null;}
  async ready(){
    if(!this.pool)throw new Error('Scheduler database is not configured.');
    if(!this.initializing)this.initializing=this.pool.query(SCHEMA).catch(e=>{this.initializing=null;throw e;});
    await this.initializing;
  }
  async state(){
    await this.ready();
    const [settings,rows,catalog]=await Promise.all([this.pool.query('SELECT paused FROM ad_scheduler_settings WHERE id=1'),this.pool.query('SELECT * FROM ad_scheduler_plans ORDER BY scheduled_at,platform'),loadSchedulerCatalog(this.root)]);
    const worker=await this.facebookWorkerStatus(),instagramWorker=await this.instagramWorkerStatus(),pinterestWorker=await this.pinterestWorkerStatus(),paused=Boolean(settings.rows[0].paused),now=this.clock(),deliveryRows=await scheduledDeliveryReport(this.pool),receipts=new Map(deliveryRows.map(r=>[r.plan_id,r]));
    const videoUploads=await new PinterestVideoUploads(this.pool,{clock:this.clock}).statuses();
    const videoLabels={registering:'Video upload starting — not published',uploading:'Video upload checking — not published',processing:'Pinterest is processing this video — not published',ready:'Video ready for its approved scheduled time',needs_review:'Video needs review — not published automatically'};
    const plans=rows.rows.map(p=>({...p,scheduled_at:new Date(p.scheduled_at).toISOString(),delivery:receipts.get(p.id)||null,display_status:receipts.get(p.id)?.display_status||(p.status==='canceled'?'Canceled':+new Date(p.scheduled_at)<=+now?'Past due — review required':paused?'Paused — publishing not connected':p.snapshot?.format==='video'?(p.platform==='pinterest'&&videoUploads.has(p.id)?videoLabels[videoUploads.get(p.id)]:'Video draft — publishing setup required'):p.platform==='pinterest'?(p.snapshot.pinterest_board?'Pinterest planned — review and approve':'Pinterest draft — choose a board'):((p.platform==='facebook'?worker.enabled:p.platform==='instagram'?instagramWorker.enabled:false)?'Planned — explicit approval required':'Planned — automatic posting off'))}));
    return {plans,catalog,paused,hosting_mode:'hosted',publishing_enabled:worker.enabled||instagramWorker.enabled||pinterestWorker.enabled,pinterest_worker:pinterestWorker,facebook_worker:worker,instagram_worker:instagramWorker,verified_posts:[...await verifiedInstagramTests(this.pool),...await verifiedFacebookTests(this.pool)],time_zone:ZONE,today:easternDay(now)};
  }
  async add(data){
    const now=this.clock(),plan=validatePlan(data,await loadSchedulerCatalog(this.root),now);
    if(plan.ad.format==='video')return this.addVideo(plan,now,data);
    const imagePath=resolve(this.root,plan.ad.image);
    if(!imagePath.startsWith(resolve(this.root,'assets/images')+'/')||extname(imagePath).toLowerCase()!=='.png')throw new Error('The selected advertisement image is unavailable.');
    const bytes=await readFile(imagePath);
    if(bytes.length>12*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new Error('The selected image must be a PNG up to 12 MB.');
    const digest=createHash('sha256').update(bytes).digest('hex');
    const snapshot={ad_id:plan.ad.id,name:plan.ad.name,platform:plan.ad.platform,image:plan.ad.image,image_sha256:digest,caption:plan.caption,pin_title:plan.title,destination:plan.destination,time_zone:ZONE};
    const media=[{digest,bytes}];
    if(plan.ad.format==='story_collection'){
      snapshot.format='story_collection';snapshot.panels=[];
      if(plan.ad.platform==='pinterest')snapshot.pinterest_collection_text='caption_v1';
      for(const path of plan.ad.images){
        const file=resolve(this.root,path);if(!file.startsWith(resolve(this.root,'assets/images')+'/')||extname(file)!=='.png')throw Error('The selected story panel is unavailable.');
        const panelBytes=await readFile(file),panelHash=createHash('sha256').update(panelBytes).digest('hex');validatePanel(panelBytes,panelHash);
        const panel={image:path,image_sha256:panelHash};
        if(plan.ad.platform==='instagram')panel.publishing_media=await preparedInstagramMedia(resolve(this.root,'../../public'),panelBytes);
        snapshot.panels.push(panel);media.push({digest:panelHash,bytes:panelBytes});
      }
      snapshot.image=snapshot.panels[0].image;snapshot.image_sha256=snapshot.panels[0].image_sha256;
      validateCollection(snapshot);
      if(new Set(media.map(m=>`${m.bytes.readUInt32BE(16)}x${m.bytes.readUInt32BE(20)}`)).size!==1)throw Error('The selected story panels must have matching dimensions.');
    }
    if(plan.ad.platform==='instagram'){const prepared=snapshot.panels?.[0].publishing_media||await preparedInstagramMedia(resolve(this.root,'../../public'),bytes);if(prepared)snapshot.publishing_media=prepared;}
    if(plan.ad.platform==='pinterest'&&data.board_id){if(!/^\d+$/.test(data.board_id)||!this.pinterestBoards)throw Error('Choose an available Pinterest board.');const result=await this.pinterestBoards();const board=result.boards.find(b=>b.id===data.board_id);if(!board)throw Error('Choose an available Pinterest board.');snapshot.pinterest_board={id:board.id,name:board.name,account:'lyribop'};}
    await this.ready();const db=await this.pool.connect();
    try{
      await db.query('BEGIN');
      for(const item of new Map(media.map(m=>[m.digest,m])).values())await db.query('INSERT INTO ad_scheduler_media(sha256,image) VALUES($1,$2) ON CONFLICT DO NOTHING',[item.digest,item.bytes]);
      for(const slot of plan.slots)await db.query('INSERT INTO ad_scheduler_plans(id,platform,scheduled_at,local_day,local_time,snapshot,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),plan.ad.platform,slot.instant,slot.day,slot.time,JSON.stringify(snapshot),now.toISOString()]);
      await db.query('COMMIT');return plan.slots.length;
    }catch(e){await db.query('ROLLBACK');if(e.code==='23505')throw new Error('This platform already has a plan at one of those times. No new plans were saved.');throw e;}
    finally{db.release();}
  }
  async addVideo(plan,now,data={}){
    const file=resolve(this.root,plan.ad.video);
    if(!file.startsWith(resolve(this.root,'assets/videos')+'/')||extname(file)!=='.mp4')throw Error('The selected video is unavailable.');
    const {stat}=await import('node:fs/promises');if((await stat(file)).size>VIDEO_LIMIT)throw Error('The selected video exceeds 32 MB.');
    const bytes=await readFile(file),digest=createHash('sha256').update(bytes).digest('hex');
    const snapshot={format:'video',ad_id:plan.ad.id,name:plan.ad.name,platform:plan.ad.platform,video:plan.ad.video,video_bytes:bytes.length,video_sha256:digest,image_sha256:digest,caption:plan.caption,pin_title:plan.title,destination:plan.destination,time_zone:ZONE};if(plan.ad.platform==='instagram'){if(plan.ad.prepared_video?.sha256!==digest||plan.ad.prepared_video.bytes!==bytes.length)throw Error('Prepared Instagram video changed.');snapshot.publishing_media={format:'mp4',sha256:digest,path:`/social-scheduler-video/${digest}.mp4`};}if(plan.ad.platform==='pinterest'){snapshot.video_cover_time=1;if(data.board_id){if(!/^\d+$/.test(data.board_id)||!this.pinterestBoards)throw Error('Choose an available Pinterest board.');const result=await this.pinterestBoards(),board=result.boards.find(b=>b.id===data.board_id);if(!board)throw Error('Choose an available Pinterest board.');snapshot.pinterest_board={id:board.id,name:board.name,account:'lyribop'};}}validateVideo(snapshot,bytes);
    await this.ready();const db=await this.pool.connect();
    try{await db.query('BEGIN');await db.query('INSERT INTO ad_scheduler_media(sha256,image) VALUES($1,$2) ON CONFLICT DO NOTHING',[digest,bytes]);for(const slot of plan.slots)await db.query('INSERT INTO ad_scheduler_plans(id,platform,scheduled_at,local_day,local_time,snapshot,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),plan.ad.platform,slot.instant,slot.day,slot.time,JSON.stringify(snapshot),now.toISOString()]);await db.query('COMMIT');return plan.slots.length;}catch(e){await db.query('ROLLBACK');if(e.code==='23505')throw Error('This platform already has a plan at one of those times. No new plans were saved.');throw e;}finally{db.release();}
  }
  async video(digest){if(!/^[a-f0-9]{64}$/.test(digest))return null;await this.ready();const row=(await this.pool.query("SELECT m.image,p.snapshot FROM ad_scheduler_media m JOIN ad_scheduler_plans p ON p.snapshot->>'video_sha256'=m.sha256 WHERE m.sha256=$1 LIMIT 1",[digest])).rows[0];if(!row)return null;validateVideo(row.snapshot,row.image);return row.image;}
  async pinterestBoardChoices(){if(!this.pinterestBoards)throw Error('Pinterest board access unavailable.');return this.pinterestBoards();}
  async pinterestWorkerStatus(){return new PinterestHostedWorker(this.pool,{clock:this.clock}).status();}
  async instagramWorkerStatus(){return new InstagramHostedWorker(this.pool,{clock:this.clock}).status();}
  async approveInstagramBatch(input){return new InstagramApprovals(this.pool,{clock:this.clock}).approveBatch(input);}
  async revokeInstagramApproval(input){return new InstagramApprovals(this.pool,{clock:this.clock}).revoke(input);}
  async instagramReview(){const result=await readInstagramReview(this.pool,this.clock());result.worker_enabled=(await this.instagramWorkerStatus()).enabled;if(result.worker_enabled)for(const item of result.items)if(item.approval_matches)item.reasons=item.reasons.map(x=>x==='Approval saved; Instagram scheduling is off'?'Approval saved; Instagram scheduling is enabled':x);return result;}
  async facebookWorkerStatus(){return new FacebookHostedWorker(this.pool,{clock:this.clock}).status();}
  async approveFacebookBatch(input){return new FacebookPilotApprovals(this.pool,{clock:this.clock}).approveBatch(input);}
  async approveFacebookPilot(input){return new FacebookPilotApprovals(this.pool,{clock:this.clock}).approve(input);}
  async revokeFacebookPilot(input){return new FacebookPilotApprovals(this.pool,{clock:this.clock}).revoke(input);}
  async facebookPilotReview(){const result=await readFacebookPilotReview(this.pool,this.clock());const worker=await this.facebookWorkerStatus();result.worker_enabled=worker.enabled;if(worker.enabled)for(const item of result.items)if(item.approval_matches)item.reasons=item.reasons.map(x=>x==='Pilot approval saved; timed execution is not enabled'?'Pilot approval saved; unattended Facebook scheduling is enabled':x);return result;}
  async dryRun(){return readSchedulerDryRun(this.pool,this.clock());}
  async pause(paused){if(typeof paused!=='boolean')throw new Error('Invalid pause setting.');await this.ready();await this.pool.query('UPDATE ad_scheduler_settings SET paused=$1 WHERE id=1',[paused]);}
  async cancel(id){
    if(typeof id!=='string'||! /^[0-9a-f-]{36}$/i.test(id))throw new Error('Invalid plan identifier.');
    await this.ready();const r=await this.pool.query("UPDATE ad_scheduler_plans SET status='canceled',canceled_at=$1 WHERE id=$2 AND status='planned'",[this.clock().toISOString(),id]);
    if(!r.rowCount)throw new Error('This plan is unavailable or already canceled.');
  }
  async artwork(digest){if(!/^[0-9a-f]{64}$/.test(digest))return null;await this.ready();return (await this.pool.query('SELECT image FROM ad_scheduler_media WHERE sha256=$1',[digest])).rows[0]?.image||null;}
}
export function schedulerRouter({store,requireAdmin,enabled=false,publicOrigin,adminOriginAllowed=value=>value===publicOrigin,performance,controls,scheduledPerformance,weeklyEmail}){
  const router=express.Router();router.use(requireAdmin);router.use((_req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled)return res.status(503).json({error:'Hosted scheduler is not enabled. Local plans are unchanged.'});next();});
  const handle=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){const known=/^(Choose|Enter|Check|Pinterest|Invalid|That Eastern|This plan|This platform|The selected)/.test(e.message);res.status(known?400:503).json({error:known?e.message:'Scheduler is unavailable. Saved plans are retained.'});}};
  router.get('/',handle(async(_req,res)=>res.json(await store.state())));
  router.get('/instagram-weekly-performance',async(req,res)=>{try{if(!scheduledPerformance)return res.status(503).json({error:'Scheduled insights unavailable.'});res.json(await scheduledPerformance(req.query.start,Number(req.query.offset||0)));}catch{res.status(503).json({error:'Instagram audience figures could not be read. No posts changed.'});}});
  router.get('/weekly-email-status',handle(async(_req,res)=>{if(!weeklyEmail)throw Error('Weekly email unavailable.');res.json(await weeklyEmail.status());}));
  router.get('/weekly-report',handle(async(req,res)=>{
    const report=weeklySchedulerReport(await store.state(),req.query.start);
    const conversions=await campaignConversions(store.pool,report).catch(()=>null);
    res.json({...report,conversions});
  }));
  router.get('/controls',handle(async(_req,res)=>{if(!controls)throw Error('Scheduler controls unavailable.');res.json({platforms:await Promise.all(['facebook','instagram','pinterest'].map(p=>controls.inspect(p)))});}));
  router.get('/pinterest-board-choices',handle(async(_req,res)=>res.json(await store.pinterestBoardChoices())));
  router.get('/pinterest-review',handle(async(_req,res)=>{
    const result=await readPinterestReview(store.pool,store.clock());
    result.worker_enabled=(await new PinterestHostedWorker(store.pool).status()).enabled;
    res.json(result);
  }));
  router.get('/pinterest-worker-status',handle(async(_req,res)=>res.json(await new PinterestHostedWorker(store.pool).status())));
  router.get('/instagram-worker-status',handle(async(_req,res)=>res.json(await store.instagramWorkerStatus())));
  router.get('/instagram-review',handle(async(_req,res)=>res.json(await store.instagramReview())));
  router.get('/facebook-worker-status',handle(async(_req,res)=>res.json(await store.facebookWorkerStatus())));
  router.get('/performance',async(_req,res)=>{try{if(!performance)return res.status(503).json({error:'Performance reporting is unavailable.'});res.json(await performance());}catch{res.status(503).json({error:'Performance figures could not be read. No posts changed.'});}});
  router.get('/facebook-pilot-review',handle(async(_req,res)=>res.json(await store.facebookPilotReview())));
  router.get('/dry-run',handle(async(_req,res)=>res.json(await store.dryRun())));
  router.get('/video/:digest',handle(async(req,res)=>{const bytes=await store.video(req.params.digest);if(!bytes)return res.sendStatus(404);res.type('mp4').set('X-Content-Type-Options','nosniff').set('Accept-Ranges','bytes');const range=req.get('Range');if(!range)return res.send(bytes);const match=/^bytes=(\d*)-(\d*)$/.exec(range);let start,end;if(match&&(match[1]||match[2])){if(!match[1]){const suffix=Number(match[2]);start=Math.max(0,bytes.length-suffix);end=bytes.length-1;if(suffix===0)start=bytes.length;}else{start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),bytes.length-1):bytes.length-1;}}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=bytes.length||end<start)return res.status(416).set('Content-Range','bytes */'+bytes.length).end();return res.status(206).set('Content-Range',`bytes ${start}-${end}/${bytes.length}`).send(bytes.subarray(start,end+1));}));
  router.get('/artwork/:digest',handle(async(req,res)=>{const bytes=await store.artwork(req.params.digest);if(!bytes)return res.status(404).json({error:'Saved artwork not found.'});res.type('png').set('X-Content-Type-Options','nosniff').send(bytes);}));
  router.use((req,res,next)=>{if(req.get('X-LyriBop-Scheduler')!=='1'||!req.is('application/json')||!adminOriginAllowed(req.get('Origin')))return res.status(403).json({error:'Use the scheduler inside your signed-in LyriBop page.'});next();});
  router.post('/weekly-email-settings',handle(async(req,res)=>{if(!weeklyEmail)throw Error('Weekly email unavailable.');res.json(await weeklyEmail.setEnabled(req.body?.enabled,{confirm:req.body?.confirm}));}));
  router.post('/weekly-email-test',handle(async(req,res)=>{if(!weeklyEmail||req.body?.confirm!==true)throw Error('Confirm the test email.');res.json(await weeklyEmail.run({test:true,confirm:true}));}));
  router.post('/controls',handle(async(req,res)=>{if(!controls)throw Error('Scheduler controls unavailable.');res.json(await controls.change(req.body));}));
  router.post('/pinterest-weekly-approve',handle(async(req,res)=>res.json(await new PinterestApprovals(store.pool,{clock:store.clock}).approveBatch(req.body))));
  router.post('/pinterest-approval-revoke',handle(async(req,res)=>res.json(await new PinterestApprovals(store.pool,{clock:store.clock}).revoke(req.body))));
  router.post('/instagram-weekly-approve',handle(async(req,res)=>res.json(await store.approveInstagramBatch(req.body))));
  router.post('/instagram-approval-revoke',handle(async(req,res)=>res.json(await store.revokeInstagramApproval(req.body))));
  router.post('/facebook-weekly-approve',handle(async(req,res)=>res.json(await store.approveFacebookBatch(req.body))));
  router.post('/facebook-pilot-approve',handle(async(req,res)=>res.json(await store.approveFacebookPilot(req.body))));
  router.post('/facebook-pilot-revoke',handle(async(req,res)=>res.json(await store.revokeFacebookPilot(req.body))));
  router.post('/plans',handle(async(req,res)=>res.status(201).json({saved:await store.add(req.body)})));
  router.post('/pause',handle(async(req,res)=>{await store.pause(req.body?.paused);res.json({saved:true});}));
  router.post('/cancel',handle(async(req,res)=>{await store.cancel(req.body?.id);res.json({saved:true});}));
  return router;
}
export function schedulerPages({requireAdmin,enabled=false}){
  const router=express.Router();router.use(requireAdmin);router.use((_req,res,next)=>{res.set('Cache-Control','no-store');if(!enabled)return res.status(503).send('Hosted scheduler is not enabled.');next();});
  router.get('/',(_req,res)=>res.sendFile(resolve(ROOT,'scheduler.html')));
  router.get('/index.html',(_req,res)=>res.redirect('http://127.0.0.1:8765/index.html'));
  for(const file of ['scheduler.js','scheduler.css'])router.get('/'+file,(_req,res)=>res.sendFile(resolve(ROOT,file)));
  router.get('/assets/videos/*path',async(req,res)=>{try{const name=decodeURIComponent(req.path.slice(1)),catalog=await loadSchedulerCatalog();if(!catalog.some(a=>a.format==='video'&&a.video===name))return res.sendStatus(404);res.sendFile(resolve(ROOT,name));}catch{res.sendStatus(503);}});
  // Serve only catalog-selected images, never the repository or local private data.
  router.get('/assets/images/*path',async(req,res)=>{try{const catalog=await loadSchedulerCatalog();const name=decodeURIComponent(req.path.slice(1));if(!catalog.some(a=>a.image===name||a.images?.includes(name)))return res.sendStatus(404);res.sendFile(resolve(ROOT,name));}catch{res.sendStatus(503);}});
  return router;
}
