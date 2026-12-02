import {createHash} from 'node:crypto';
import {collectWeeklyMarketingReport,renderWeeklyMarketingReport,weeklyEmailWindow,REPORT_RECIPIENT} from './weekly-marketing-report.mjs';
import {createTransactionalEmailFetch,transactionalEmailReady} from './transactional-email.mjs';
export const WEEKLY_EMAIL_SCHEMA=`
CREATE TABLE IF NOT EXISTS ad_scheduler_weekly_email_settings(id INTEGER PRIMARY KEY CHECK(id=1),enabled BOOLEAN NOT NULL DEFAULT FALSE,recipient TEXT NOT NULL CHECK(recipient='lyribop@gmail.com'),enabled_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
INSERT INTO ad_scheduler_weekly_email_settings(id,enabled,recipient) VALUES(1,FALSE,'lyribop@gmail.com') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS ad_scheduler_weekly_email_runs(week_start DATE NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('weekly','test')),recipient TEXT NOT NULL CHECK(recipient='lyribop@gmail.com'),state TEXT NOT NULL CHECK(state IN ('preparing','sending','accepted','uncertain','failed')),report JSONB,provider_message_id TEXT,error_code TEXT,attempted_at TIMESTAMPTZ,accepted_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(week_start,kind,recipient));`;
const safeCode=code=>['report_unavailable','email_rejected','email_uncertain'].includes(code)?code:null;
export class WeeklyMarketingEmail{
 constructor(pool,{env=process.env,clock=()=>new Date(),collect=collectWeeklyMarketingReport,send=createTransactionalEmailFetch({env}),configured=()=>transactionalEmailReady(env),log=console.error}={}){Object.assign(this,{pool,env,clock,collect,send,configured,log});this.active=null;this.timer=null;this.stopping=false;}
 async install(){if(!this.pool)throw Error('Report database unavailable.');await this.pool.query(WEEKLY_EMAIL_SCHEMA);return {installed:true,emails_sent:0};}
 async status(){
  const base={recipient:REPORT_RECIPIENT,schedule:'Mondays at 9 a.m. Eastern',next_at:weeklyEmailWindow(this.clock()).next_at,report_start:weeklyEmailWindow(this.clock()).start,email_configured:this.configured(),enabled:false,setup_required:true,last_weekly:null,last_test:null};
  if(!this.pool||(await this.pool.query("SELECT to_regclass('ad_scheduler_weekly_email_settings') AS relation")).rows[0]?.relation==null)return base;
  const setting=(await this.pool.query('SELECT enabled,enabled_at FROM ad_scheduler_weekly_email_settings WHERE id=1')).rows[0];
  const rows=(await this.pool.query("SELECT week_start::text,kind,state,error_code,attempted_at,accepted_at,updated_at FROM ad_scheduler_weekly_email_runs ORDER BY week_start DESC,updated_at DESC LIMIT 20")).rows;
  const project=r=>r?{...r,error_code:safeCode(r.error_code),state:r.state==='sending'&&+this.clock()-Date.parse(r.updated_at)>600000?'uncertain':r.state}:null;
  return {...base,setup_required:!setting,enabled:setting?.enabled===true,last_weekly:project(rows.find(r=>r.kind==='weekly')),last_test:project(rows.find(r=>r.kind==='test'))};
 }
 async setEnabled(enabled,{confirm=false}={}){
  if(typeof enabled!=='boolean'||confirm!==true)throw Error('Confirm the weekly email setting.');
  if(enabled&&!this.configured())throw Error('Weekly email is not configured.');
  const r=await this.pool.query('UPDATE ad_scheduler_weekly_email_settings SET enabled=$1,enabled_at=CASE WHEN $1 AND NOT enabled THEN $2 ELSE enabled_at END,updated_at=$2 WHERE id=1 RETURNING enabled',[enabled,this.clock().toISOString()]);if(r.rowCount!==1)throw Error('Install weekly report storage first.');return this.status();
 }
 async preview(){const window=weeklyEmailWindow(this.clock());return this.collect({pool:this.pool,start:window.start,end:window.end,now:this.clock()});}
 run({test=false,confirm=false}={}){
  if(test&&confirm!==true)return Promise.reject(Error('Confirm this test email.'));
  if(this.active)return this.active;if(this.stopping)return Promise.resolve({state:'stopping'});
  this.active=this.perform(test).finally(()=>{this.active=null;});return this.active;
 }
 async perform(test){
  if(!this.pool||!this.configured())return {state:'not_configured',emails_sent:0};
  let db,locked=false,week,kind=test?'test':'weekly',preparing=false,sending=false;
  try{
   db=await this.pool.connect();locked=(await db.query("SELECT pg_try_advisory_lock(hashtext('lyribop-weekly-marketing-email-v1')) AS locked")).rows[0]?.locked===true;if(!locked)return {state:'another_report_active',emails_sent:0};
   const exists=(await db.query("SELECT to_regclass('ad_scheduler_weekly_email_settings') AS relation")).rows[0]?.relation;if(!exists)return {state:'setup_required',emails_sent:0};
   const settings=(await db.query('SELECT enabled,enabled_at,recipient FROM ad_scheduler_weekly_email_settings WHERE id=1')).rows[0],now=this.clock(),window=weeklyEmailWindow(now);week=window.start;
   if(settings?.recipient!==REPORT_RECIPIENT)throw Error('Report recipient needs review.');
   // Never send an overdue week when the user first enables on a later day.
   if(!test&&(!settings.enabled||!settings.enabled_at||+now<Date.parse(window.due_at)||Date.parse(window.due_at)<+new Date(settings.enabled_at)))return {state:'waiting',emails_sent:0};
   const existing=(await db.query('SELECT state FROM ad_scheduler_weekly_email_runs WHERE week_start=$1 AND kind=$2 AND recipient=$3',[week,kind,REPORT_RECIPIENT])).rows[0];
   if(existing&&existing.state!=='preparing')return {state:existing.state,already_recorded:true,emails_sent:0};
   await db.query("INSERT INTO ad_scheduler_weekly_email_runs(week_start,kind,recipient,state) VALUES($1,$2,$3,'preparing') ON CONFLICT DO NOTHING",[week,kind,REPORT_RECIPIENT]);preparing=true;
   const report=await this.collect({pool:this.pool,start:window.start,end:window.end,now});
   if(this.stopping)return {state:'preparing',emails_sent:0};
   const claim=await db.query(`UPDATE ad_scheduler_weekly_email_runs SET state='sending',report=$4,attempted_at=$5,updated_at=$5,error_code=NULL WHERE week_start=$1 AND kind=$2 AND recipient=$3 AND state='preparing' AND ($6 OR EXISTS(SELECT 1 FROM ad_scheduler_weekly_email_settings WHERE id=1 AND enabled=TRUE AND recipient=$3)) RETURNING week_start`,[week,kind,REPORT_RECIPIENT,JSON.stringify(report),this.clock().toISOString(),test]);
   if(claim.rowCount!==1)return {state:'not_claimed',emails_sent:0};sending=true;
   const email=renderWeeklyMarketingReport(report,{test}),key=createHash('sha256').update([week,kind,REPORT_RECIPIENT].join(':')).digest('hex');
   let accepted=false,providerId=null,errorCode='email_uncertain',state='uncertain';
   try{
    const response=await this.send('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+(this.env.RESEND_API_KEY||'gmail-transport'),'Content-Type':'application/json','Idempotency-Key':'lyribop-weekly-'+key},body:JSON.stringify({from:this.env.RESEND_FROM_EMAIL||'LyriBop <onboarding@resend.dev>',to:[REPORT_RECIPIENT],...email}),signal:AbortSignal.timeout(30000)});
    if(response.ok){const result=await response.json();if(typeof result.id==='string'&&result.id&&result.id.length<=512){accepted=true;providerId=result.id;state='accepted';errorCode=null;}}
    else if(response.status>=400&&response.status<500&&response.status!==409&&response.status!==429){state='failed';errorCode='email_rejected';}
   }catch{}
   await this.pool.query("UPDATE ad_scheduler_weekly_email_runs SET state=$4,provider_message_id=$5,error_code=$6,accepted_at=CASE WHEN $4='accepted' THEN $7::timestamptz ELSE NULL END,updated_at=$7 WHERE week_start=$1 AND kind=$2 AND recipient=$3 AND state='sending'",[week,kind,REPORT_RECIPIENT,state,providerId,errorCode,this.clock().toISOString()]);
   return {state,week_start:week,kind,recipient:REPORT_RECIPIENT,emails_sent:accepted?1:0};
  }catch{
   if(week&&preparing)try{await this.pool.query("UPDATE ad_scheduler_weekly_email_runs SET state=$4,error_code=$5,updated_at=$6 WHERE week_start=$1 AND kind=$2 AND recipient=$3 AND state=$7",[week,kind,REPORT_RECIPIENT,sending?'uncertain':'preparing',sending?'email_uncertain':'report_unavailable',this.clock().toISOString(),sending?'sending':'preparing']);}catch{}
   try{this.log('Weekly marketing report needs review.',JSON.stringify({week_start:week||null,kind,state:sending?'uncertain':'preparing'}));}catch{}
   return {state:sending?'uncertain':'preparing',emails_sent:0};
  }finally{
   if(db){let released=false;if(locked)try{await db.query("SELECT pg_advisory_unlock(hashtext('lyribop-weekly-marketing-email-v1'))");}catch{db.release(true);released=true;}if(!released)db.release();}
  }
 }
 start(){if(!this.pool||this.timer)return false;this.timer=setInterval(()=>{void this.run().catch(()=>{});},60000);this.timer.unref?.();void this.run().catch(()=>{});return true;}
 async stop(){this.stopping=true;if(this.timer)clearInterval(this.timer);this.timer=null;await this.active;}
}
