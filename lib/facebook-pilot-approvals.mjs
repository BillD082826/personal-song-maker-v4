import {withSchedulerMediaAccess} from './scheduler-media-review.mjs';
import {isVideo,facebookVideoEnabled} from './scheduled-videos.mjs';
// Explicit single-pilot authorization storage. No provider calls or publishing.
import {validateDelivery} from './ad-delivery-records.mjs';
const PAGE='1271936012676830';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
export const FACEBOOK_APPROVAL_SCHEMA=`CREATE TABLE IF NOT EXISTS ad_scheduler_facebook_pilot_approvals(
 plan_id UUID PRIMARY KEY REFERENCES ad_scheduler_plans(id),snapshot_sha256 TEXT NOT NULL,
 destination_id TEXT NOT NULL CHECK(destination_id='1271936012676830'),scheduled_at TIMESTAMPTZ NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('approved','revoked')),approved_at TIMESTAMPTZ NOT NULL,revoked_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS ad_scheduler_one_facebook_pilot ON ad_scheduler_facebook_pilot_approvals ((true)) WHERE status='approved';`;
export class FacebookPilotApprovals{
 constructor(pool,{clock=()=>new Date()}={}){this.pool=pool;this.clock=clock;}
 async install(){await this.pool.query(FACEBOOK_APPROVAL_SCHEMA);}
 async transaction(fn){const db=await this.pool.connect();try{await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(hashtext('lyribop-facebook-pilot-approval-v1'))");const result=await fn(db);await db.query('COMMIT');return result;}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
 async installWeekly(){
  return this.transaction(async db=>{
   const worker=(await db.query("SELECT enabled FROM ad_scheduler_facebook_worker WHERE id=1 FOR UPDATE")).rows[0];
   if(!worker||worker.enabled!==false)throw Error("Switch the Facebook worker off before installing weekly approvals.");
   await db.query("CREATE TABLE IF NOT EXISTS ad_scheduler_facebook_weekly_approvals(id INTEGER PRIMARY KEY CHECK(id=1)); INSERT INTO ad_scheduler_facebook_weekly_approvals VALUES(1) ON CONFLICT DO NOTHING; DROP INDEX IF EXISTS ad_scheduler_one_facebook_pilot");
   return {status:"weekly_approval_storage_installed",posts_changed:0};
  });
 }
 async approveBatch(input){
  if(input?.confirm!==true||!Array.isArray(input.posts)||input.posts.length<1||input.posts.length>21||new Set(input.posts.map(p=>p?.plan_id?.toLowerCase())).size!==input.posts.length)throw Error("Review between one and 21 distinct Facebook posts.");
  for(const p of input.posts)this.validateInput({...p,confirm:true});
  return withSchedulerMediaAccess(()=>this.transaction(async db=>{
   const ready=(await db.query("SELECT to_regclass('ad_scheduler_facebook_weekly_approvals') IS NOT NULL AS ready")).rows[0]?.ready;
   if(!ready)throw Error("Weekly approval storage requires installation.");
   const outstanding=(await db.query("SELECT count(*)::int AS count FROM ad_scheduler_facebook_pilot_approvals a LEFT JOIN ad_scheduler_deliveries d ON d.plan_id=a.plan_id WHERE a.status='approved' AND d.plan_id IS NULL")).rows[0]?.count;
   if(!Number.isInteger(outstanding)||outstanding+input.posts.length>42)throw Error("Review outstanding approvals before exceeding 42 Facebook posts.");
   for(const p of [...input.posts].sort((a,b)=>a.plan_id.localeCompare(b.plan_id)))await this.approveInTransaction(db,{...p,confirm:true},true);
   return {status:"approved",approved_count:input.posts.length,posts_changed:0};
  }));
 }
 validateInput(input){
  if(input?.confirm!==true||!uuid(input.plan_id)||! /^[a-f0-9]{64}$/.test(input.snapshot_sha256||'')||typeof input.scheduled_at!=='string'||!Number.isFinite(Date.parse(input.scheduled_at)))throw Error('Review the exact post before approving.');
 }
 async approve(input){
  this.validateInput(input);
  return this.transaction(db=>this.approveInTransaction(db,input));
 }
 async approveInTransaction(db,input,weekly=false){
   const settings=(await db.query('SELECT paused FROM ad_scheduler_settings WHERE id=1 FOR SHARE')).rows[0];
   const plan=(await db.query('SELECT * FROM ad_scheduler_plans WHERE id=$1 FOR UPDATE',[input.plan_id])).rows[0];
   const now=this.clock(),at=+new Date(plan?.scheduled_at);
   if(!settings||settings.paused||!Number.isFinite(+now)||!plan||plan.status!=='planned'||plan.platform!=='facebook'||!Number.isFinite(at)||at<=+now||at>+now+15*86400000)throw Error('Post is paused, canceled, past due or outside the pilot window.');
   if(isVideo(plan.snapshot)&&!facebookVideoEnabled(process.env))throw Error('Video publishing requires setup and a reviewed test.');
   const image=(await db.query('SELECT image FROM ad_scheduler_media WHERE sha256=$1',[plan.snapshot.image_sha256])).rows[0]?.image;
   if(validateDelivery(plan,image,PAGE)!==input.snapshot_sha256||at!==Date.parse(input.scheduled_at))throw Error('Saved content or time changed. Review again.');
   if((await db.query('SELECT plan_id FROM ad_scheduler_deliveries WHERE plan_id=$1',[plan.id])).rowCount)throw Error('A delivery record already exists. Do not resend.');
   if((await db.query("SELECT plan_id FROM ad_scheduler_facebook_pilot_approvals WHERE "+(weekly?"plan_id=$1":"status='approved' OR plan_id=$1"),[plan.id])).rowCount)throw Error('A pilot approval already exists. Review or revoke it first; use a new plan after revocation.');
   await db.query("INSERT INTO ad_scheduler_facebook_pilot_approvals(plan_id,snapshot_sha256,destination_id,scheduled_at,status,approved_at) VALUES($1,$2,$3,$4,'approved',$5)",[plan.id,input.snapshot_sha256,PAGE,plan.scheduled_at,now.toISOString()]);
   return {status:'approved',plan_id:plan.id,publishing_enabled:false,posts_changed:0};
 }
 async revoke(input){
  if(input?.confirm!==true||!uuid(input.plan_id))throw Error('Choose the approval to revoke.');
  return this.transaction(async db=>{
   const r=await db.query("UPDATE ad_scheduler_facebook_pilot_approvals SET status='revoked',revoked_at=$2 WHERE plan_id=$1 AND status='approved' RETURNING plan_id",[input.plan_id,this.clock().toISOString()]);
   if(r.rowCount!==1)throw Error('No active pilot approval was found.');
   return {status:'revoked',plan_id:input.plan_id,publishing_enabled:false,posts_changed:0};
  });
 }
}
