import {databaseFailure,failureForWorker,recoverWorker,releaseWorkerClient,observeWorker,projectWorkerHealth} from './worker-recovery.mjs';
import {workerFailure,workerFailureCode,workerFailureMessage} from './safe-read-retry.mjs';
import {safeTrialDiagnostic} from './pinterest-test-pin.mjs';
// Disabled by default. Runs only saved, explicitly approved Pinterest work.
import {validateDeliveryInstallation} from './ad-delivery-records.mjs';
import {PinterestVideoUploads} from './pinterest-video-uploads.mjs';
import {pinterestVideoEnabled} from './scheduled-videos.mjs';
import {readApprovedPinterest} from './pinterest-scheduler-approved.mjs';
export const WORKER_SCHEMA=`CREATE TABLE IF NOT EXISTS ad_scheduler_pinterest_worker(
 id INTEGER PRIMARY KEY CHECK(id=1),enabled BOOLEAN NOT NULL DEFAULT FALSE,
 last_tick TIMESTAMPTZ,last_outcome TEXT,last_plan_id UUID
);
ALTER TABLE ad_scheduler_pinterest_worker ADD COLUMN IF NOT EXISTS last_error_code TEXT;
INSERT INTO ad_scheduler_pinterest_worker(id,enabled) VALUES(1,FALSE) ON CONFLICT(id) DO NOTHING;`;
export function workerConfigured(env){try{validateDeliveryInstallation(env);}catch{return false;}return env.AD_SCHEDULER_PINTEREST_WORKER_ENABLED==='true'&&env.AD_SCHEDULER_ENABLED==='true'&&env.AD_SCHEDULER_PINTEREST_CONNECTIONS_ENABLED==='true'&&env.AD_SCHEDULER_PINTEREST_PIN_REVIEW_ENABLED==='true'&&Boolean(env.DATABASE_URL);}
export class PinterestHostedWorker{
 constructor(pool,{env=process.env,clock=()=>new Date(),dispatch,readApproval=readApprovedPinterest,videoUploads=null}={}){this.platform='pinterest';this.pendingFailure=null;this.pool=pool;this.videoUploads=videoUploads||new PinterestVideoUploads(pool,{env,clock});this.env=env;this.clock=clock;this.dispatch=dispatch;this.readApproval=readApproval;this.stopping=false;this.active=null;this.timer=null;}
 async install(){validateDeliveryInstallation(this.env);await this.pool.query(WORKER_SCHEMA);}
 async status(){
  const exists=(await this.pool.query("SELECT to_regclass('ad_scheduler_pinterest_worker') AS relation")).rows[0];if(!exists?.relation)return {mode:'pinterest_hosted_worker_status',configured:workerConfigured(this.env),enabled:false,setup_required:true,last_tick:null,last_outcome:null,needs_attention:false};
  const r=(await this.pool.query('SELECT enabled,last_tick,last_outcome,last_plan_id,last_error_code FROM ad_scheduler_pinterest_worker WHERE id=1')).rows[0];
  const enabled=workerConfigured(this.env)&&r?.enabled===true;
  const time=r?.last_tick?new Date(r.last_tick):null;
  const outcome=['idle','paused','waiting','verified','needs_review','reconnecting'].includes(r?.last_outcome)?r.last_outcome:null;
  return {mode:'pinterest_hosted_worker_status',configured:workerConfigured(this.env),enabled,last_tick:time&&Number.isFinite(+time)?time.toISOString():null,last_outcome:outcome,last_error_code:workerFailureMessage(r?.last_error_code)?r.last_error_code:null,last_error:workerFailureMessage(r?.last_error_code)||null,...projectWorkerHealth(this.pool,'pinterest',r,workerConfigured(this.env),this.clock())};
 }
 async setEnabled(enabled,{approved=false}={}){
  validateDeliveryInstallation(this.env);if(typeof enabled!=='boolean'||approved!==true||(enabled&&!workerConfigured(this.env)))throw Error('Explicit hosted worker setup approval required.');
  const r=await this.pool.query('UPDATE ad_scheduler_pinterest_worker SET enabled=$1 WHERE id=1 RETURNING id',[enabled]);if(r.rowCount!==1)throw Error('Worker storage is unavailable.');return {enabled,posts_changed:0};
 }
 async tick(){
  if(this.stopping||!workerConfigured(this.env))return {outcome:'disabled',provider_requests:0};
  validateDeliveryInstallation(this.env);
  if(this.pendingFailure)return recoverWorker(this);
  let db;try{db=await this.pool.connect();}catch{observeWorker(this,'reconnecting','database_connection');return {outcome:'connection_unavailable',provider_requests:0};}let locked=false,planId=null,released=false;
  try{
   locked=(await db.query("SELECT pg_try_advisory_lock(hashtext('lyribop-pinterest-hosted-worker-v1')) AS locked")).rows[0]?.locked===true;
   if(!locked)return {outcome:'another_worker_active'};
   const state=(await db.query('SELECT enabled FROM ad_scheduler_pinterest_worker WHERE id=1')).rows[0];if(state?.enabled!==true){observeWorker(this,'disabled');return {outcome:'disabled'};}
   const now=this.clock();if(!Number.isFinite(+now))throw Error('Clock unavailable.');
   const beat=async outcome=>{observeWorker(this,outcome);await db.query('UPDATE ad_scheduler_pinterest_worker SET last_tick=$1,last_outcome=$2,last_plan_id=$3,last_error_code=NULL WHERE id=1',[now.toISOString(),outcome,planId]);return {outcome,plan_id:planId};};
   const setting=(await db.query('SELECT paused FROM ad_scheduler_settings WHERE id=1')).rows[0];if(setting?.paused!==false)return await beat('paused');
   const unfinished=(await db.query("SELECT plan_id,claim_id,state FROM ad_scheduler_deliveries WHERE platform='pinterest' AND state NOT IN ('verified','closed_unverified') AND (state='needs_review' OR updated_at<$1) ORDER BY updated_at LIMIT 1",[new Date(+now-90000).toISOString()])).rows[0];
   if(unfinished){
    planId=unfinished.plan_id;
    if(unfinished.state!=='needs_review')await db.query("UPDATE ad_scheduler_deliveries SET state='needs_review',updated_at=$1 WHERE plan_id=$2 AND claim_id=$3 AND state=$4",[now.toISOString(),planId,unfinished.claim_id,unfinished.state]);
    throw workerFailure('Unfinished prior delivery requires review.','unfinished_delivery');
   }
   // A permanent claim excludes a plan forever, regardless of delivery outcome.
   const uploadsReady=pinterestVideoEnabled(this.env)&&await this.videoUploads.available();
   const videoFilter=uploadsReady?" AND (p.snapshot->>'format' IS DISTINCT FROM 'video' OR EXISTS(SELECT 1 FROM ad_scheduler_pinterest_video_uploads u WHERE u.plan_id=p.id AND u.state='ready' AND u.snapshot_sha256=a.snapshot_sha256 AND u.scheduled_at=p.scheduled_at AND a.scheduled_at<=$1 AND a.scheduled_at>=$2))":" AND p.snapshot->>'format' IS DISTINCT FROM 'video'";
   const prepareVideo=async allowUpload=>{if(uploadsReady)await this.videoUploads.step({allowUpload});};
   const due=(await db.query(`SELECT a.plan_id,a.scheduled_at FROM ad_scheduler_pinterest_approvals a JOIN ad_scheduler_plans p ON p.id=a.plan_id LEFT JOIN ad_scheduler_deliveries d ON d.plan_id=a.plan_id WHERE a.status='approved' AND p.status='planned' AND p.platform='pinterest' AND d.plan_id IS NULL AND a.scheduled_at>=$2 AND $1::timestamptz IS NOT NULL ${videoFilter} ORDER BY a.scheduled_at LIMIT 1`,[now.toISOString(),new Date(+now-60000).toISOString()])).rows[0];
   if(!due){await prepareVideo(true);return await beat('idle');}planId=due.plan_id;const at=+new Date(due.scheduled_at);if(!Number.isFinite(at))throw workerFailure('Invalid schedule.','invalid_schedule');
   if(at>+now){await prepareVideo(at-+now>240000);return await beat('waiting');}if(+now-at>60000)throw workerFailure('Missed delivery requires review.','missed_window');
   if(this.stopping)return {outcome:'stopping'};
   let approval;try{approval=await this.readApproval(this.pool,planId);}catch(error){if(databaseFailure(error))throw error;throw workerFailure('Saved approval needs review.','approval_review');}
   if(this.stopping)return {outcome:'stopping'};
   const result=await this.dispatch(approval);
   if(result?.status!=='verified'||result.plan_id!==planId)throw Error('Delivery requires review.');
   return await beat('verified');
  }catch(error){
   this.pendingFailure=failureForWorker(this,error,db,planId);
   console.error('pinterest worker recovery',JSON.stringify({plan_id:planId,code:this.pendingFailure.code}));
   // Release before requesting a fresh connection; simultaneous failures must not
   // retain every pool slot while waiting for recovery to borrow another one.
   released=true;await releaseWorkerClient(db,locked,this.platform,{broken:this.pendingFailure.code==='database_connection'});
   return recoverWorker(this);
  }finally{if(!released)await releaseWorkerClient(db,locked,this.platform);}

 }
 runOnce(){if(this.active||this.stopping)return this.active||Promise.resolve({outcome:'stopping'});this.active=this.tick().catch(error=>{this.pendingFailure=failureForWorker(this,error,null,null);observeWorker(this,'reconnecting',this.pendingFailure.code);return {outcome:'needs_review'};}).finally(()=>{this.active=null;});return this.active;}
 start(){if(!workerConfigured(this.env)||this.timer)return false;try{validateDeliveryInstallation(this.env);}catch{this.stopping=true;return false;}this.timer=setInterval(()=>{void this.runOnce();},15000);this.timer.unref?.();void this.runOnce();return true;}
 async stop(){this.stopping=true;if(this.timer)clearInterval(this.timer);this.timer=null;await this.active;}
}
