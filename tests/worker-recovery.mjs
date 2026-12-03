import test from 'node:test';
import assert from 'node:assert/strict';
import {FacebookHostedWorker} from '../lib/facebook-hosted-worker.mjs';
import {InstagramHostedWorker} from '../lib/instagram-hosted-worker.mjs';
import {PinterestHostedWorker} from '../lib/pinterest-hosted-worker.mjs';
import {recoverWorker,projectWorkerHealth,observeWorker,linkWorkerStatusPools} from '../lib/worker-recovery.mjs';
import {postingPoolOptions} from '../lib/database-pool-safety.mjs';
const now=new Date('2026-12-03T18:00:00Z');
const env={DATABASE_URL:'test-only',AD_SCHEDULER_ENABLED:'true',AD_SCHEDULER_META_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_PIN_REVIEW_ENABLED:'true',AD_SCHEDULER_FACEBOOK_WORKER_ENABLED:'true',AD_SCHEDULER_INSTAGRAM_WORKER_ENABLED:'true',AD_SCHEDULER_PINTEREST_WORKER_ENABLED:'true'};
for(const [platform,Worker] of Object.entries({facebook:FacebookHostedWorker,instagram:InstagramHostedWorker,pinterest:PinterestHostedWorker})){
 function fixture({claim=null,failRead=false,failDispatch=false,failBeat=false,offline=0}={}){
  let enabled=true,sends=0,released=0,borrowed=0,recoveries=0,checks=0,receipt=claim,fail=true;const sqls=[];
  const pool={async connect(){
   // Simulate a max=1 pool: recovery must release the original before borrowing.
   assert.equal(borrowed,0,'recovery held a pool slot');
   if(released&&recoveries++<offline)throw Error('Connection terminated unexpectedly');
   borrowed++;let dead=false;
   return {release(destroy){assert.equal(borrowed,1);borrowed--;released++;if(dead)assert.equal(destroy,true);},async query(sql,args){
    sqls.push(sql);
    if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:true}]};
    if(sql.startsWith('SELECT enabled FROM'))return {rows:[{enabled}]};
    if(sql.startsWith('SELECT paused'))return {rows:[{paused:false}]};
    if(sql.includes('SELECT a.plan_id,a.scheduled_at')){assert(sql.includes('a.scheduled_at>='));return {rows:receipt?[]:[{plan_id:'approved-plan',scheduled_at:now}]};}
    if(sql.startsWith('SELECT platform,state'))return {rows:receipt?[{platform,state:receipt}]:[]};
    if(sql.includes('last_error_code=NULL')&&failBeat&&fail){fail=false;dead=true;throw Error('Query read timeout');}
    if(sql.includes('enabled=FALSE'))enabled=false;
    return {rows:[],rowCount:1};
   }};
  }};
  const worker=new Worker(pool,{env,clock:()=>now,readApproval:async()=>{checks++;if(failRead&&fail){fail=false;throw Error('Connection terminated unexpectedly');}return {};},dispatch:async()=>{sends++;if(failDispatch){receipt='publishing';throw Error('Connection terminated unexpectedly');}receipt='verified';return {status:'verified',plan_id:'approved-plan'};}});
  return {worker,pool,sqls,enabled:()=>enabled,disable:()=>{enabled=false;},sends:()=>sends,checks:()=>checks,borrowed:()=>borrowed};
 }
 test(platform+': recovers a disconnect before the permanent claim, then sends once',async()=>{
  const f=fixture({failRead:true});assert.equal((await f.worker.runOnce()).outcome,'connection_recovered');assert.equal(f.enabled(),true);assert.equal(f.sends(),0);
  assert.equal((await f.worker.runOnce()).outcome,'verified');await f.worker.runOnce();assert.equal(f.sends(),1);assert.equal(f.borrowed(),0);assert.equal(f.worker.stopping,false);
 });
 test(platform+': prolonged database outage retains recovery and honors a later manual OFF',async()=>{
  const f=fixture({failRead:true,offline:3});assert.equal((await f.worker.runOnce()).outcome,'connection_unavailable');
  f.disable();for(let i=0;i<2;i++)assert.equal((await f.worker.runOnce()).outcome,'connection_unavailable');
  assert.equal((await f.worker.runOnce()).outcome,'connection_recovered');assert.equal((await f.worker.runOnce()).outcome,'disabled');assert.equal(f.sends(),0);assert.equal(f.enabled(),false);assert(!f.sqls.some(x=>x.includes('enabled=TRUE')&&!x.includes('WHERE id=1 AND enabled=TRUE')));
 });
 test(platform+': uncertain provider result is permanently guarded through reconnects',async()=>{
  const f=fixture({failDispatch:true,offline:2});assert.equal((await f.worker.runOnce()).outcome,'connection_unavailable');await f.worker.runOnce();assert.equal((await f.worker.runOnce()).outcome,'needs_review');
  for(let i=0;i<4;i++)await f.worker.runOnce();assert.equal(f.sends(),1);assert.equal(f.enabled(),false);assert.equal(f.worker.timer,null);assert.equal(f.worker.stopping,false);
 });
 test(platform+': verified receipt plus failed heartbeat recovers without repeating the provider call',async()=>{
  const f=fixture({failBeat:true});assert.equal((await f.worker.runOnce()).outcome,'connection_recovered');await f.worker.runOnce();assert.equal(f.sends(),1);assert.equal(f.enabled(),true);
 });
 test(platform+': supervision remains scheduled across recovery failure; shutdown stops it',async()=>{
  const f=fixture({failRead:true,offline:20});assert.equal(f.worker.start(),true);await f.worker.active;assert(f.worker.timer);assert.equal(f.worker.stopping,false);await f.worker.stop();assert.equal(f.worker.timer,null);assert.equal((await f.worker.runOnce()).outcome,'stopping');assert.equal(f.sends(),0);
 });
}
test('a recovery read timeout destroys its connection and keeps the review pending',async()=>{
 let destroyed;const worker={pool:{connect:async()=>({query:async()=>{throw Error('Query read timeout');},release:x=>{destroyed=x;}})},platform:'facebook',clock:()=>now,pendingFailure:{code:'database_connection',planId:'test'}};
 assert.equal((await recoverWorker(worker)).outcome,'connection_unavailable');assert.equal(destroyed,true);assert(worker.pendingFailure);
});
test('unknown or foreign delivery claims cannot authorize recovery',async()=>{
 for(const claim of [{platform:'instagram',state:'verified'},{platform:'facebook',state:'publishing'},{platform:'facebook',state:'needs_review'}]){
  let stopped=false;const worker={pool:{connect:async()=>({query:async sql=>sql.startsWith('SELECT')?{rows:[claim]}:(stopped=true,{rowCount:1}),release(){}})},platform:'facebook',clock:()=>now,pendingFailure:{code:'database_connection',planId:'test'}};
  assert.equal((await recoverWorker(worker)).outcome,'needs_review');assert.equal(stopped,true);
 }
});
test('dashboard reports stale or recovering workers truthfully across separate pools',()=>{
 const reader={},writer={};linkWorkerStatusPools(reader,writer);const row={enabled:true,last_tick:new Date(+now-120000)};
 let status=projectWorkerHealth(reader,'facebook',row,true,now);assert.equal(status.enabled,false);assert.equal(status.requested_enabled,true);assert.match(status.status_label,/overdue/);
 observeWorker({pool:writer,platform:'facebook',clock:()=>now},'reconnecting');status=projectWorkerHealth(reader,'facebook',{...row,last_tick:now},true,now);assert.equal(status.enabled,false);assert.equal(status.recovering,true);
 observeWorker({pool:writer,platform:'facebook',clock:()=>now},'waiting');assert.equal(projectWorkerHealth(reader,'facebook',{...row,last_tick:now},true,now).enabled,true);
});
test('posting database connections have bounded waits and a separate small pool',()=>{
 const opts=postingPoolOptions('test-only');assert.equal(opts.max,6);assert(opts.connectionTimeoutMillis>0);assert(opts.statement_timeout>0);assert(opts.query_timeout>opts.statement_timeout);assert.equal(opts.keepAlive,true);
});

test('approval reads and delivery transactions preserve the original database fault and destroy timed-out clients',async()=>{
 const {readApprovedPilot}=await import('../lib/facebook-timed-pilot.mjs');const {readApprovedInstagram}=await import('../lib/instagram-scheduler-approved.mjs');const {readApprovedPinterest}=await import('../lib/pinterest-scheduler-approved.mjs');const {DeliveryRecords}=await import('../lib/ad-delivery-records.mjs');const {PinterestVideoUploads}=await import('../lib/pinterest-video-uploads.mjs');
 for(const operation of [p=>readApprovedPilot(p,'12345678-1234-4234-8234-123456789012'),p=>readApprovedInstagram(p,'12345678-1234-4234-8234-123456789012'),p=>readApprovedPinterest(p,'12345678-1234-4234-8234-123456789012'),p=>new DeliveryRecords(p).transaction(async()=>{throw Error('Query read timeout');}),p=>new PinterestVideoUploads(p).transaction(async()=>{throw Error('Query read timeout');})]){
  let destroyed;const pool={connect:async()=>({query:async sql=>{if(sql.startsWith('BEGIN'))return {};throw Error(sql==='ROLLBACK'?'second error':'Query read timeout');},release:x=>{destroyed=x;}})};
  await assert.rejects(operation(pool),/Query read timeout/);assert.equal(destroyed,true);
 }
});
