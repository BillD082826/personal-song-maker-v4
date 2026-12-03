// Opt-in isolated-schema fault test. Fake dispatch only: no provider or production plan writes.
import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {FacebookHostedWorker} from '../lib/facebook-hosted-worker.mjs';import {InstagramHostedWorker} from '../lib/instagram-hosted-worker.mjs';import {PinterestHostedWorker} from '../lib/pinterest-hosted-worker.mjs';
import {protectDatabasePool,postingPoolOptions} from '../lib/database-pool-safety.mjs';
const url=process.env.SCHEDULER_TEST_DATABASE_URL;
const env={DATABASE_URL:'isolated-test',AD_SCHEDULER_ENABLED:'true',AD_SCHEDULER_META_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_PIN_REVIEW_ENABLED:'true',AD_SCHEDULER_FACEBOOK_WORKER_ENABLED:'true',AD_SCHEDULER_INSTAGRAM_WORKER_ENABLED:'true',AD_SCHEDULER_PINTEREST_WORKER_ENABLED:'true'};
for(const [platform,Worker] of Object.entries({facebook:FacebookHostedWorker,instagram:InstagramHostedWorker,pinterest:PinterestHostedWorker}))test(platform+' real PostgreSQL: backend disconnects, missed slots, permanent claims and two instances',{skip:!url},async()=>{
 const schema='recovery_'+platform+'_'+randomUUID().replaceAll('-',''),admin=new pg.Pool({connectionString:url,max:1,connectionTimeoutMillis:10000});
 let pool;const now=new Date();const id=randomUUID(),old=randomUUID();let mode='before',sends=0,workerPid;
 try{
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=protectDatabasePool(new pg.Pool({...postingPoolOptions(url),max:2,options:'-c search_path='+schema}),{log:()=>{}});
  // Capture only the connection holding the worker session lock.
  pool.on('acquire',client=>{const original=client.query; if(client._recoveryWrapped)return;client._recoveryWrapped=true;client.query=function(sql,...args){if(typeof sql==='string'&&sql.includes('pg_try_advisory_lock'))workerPid=client.processID;return original.call(this,sql,...args);};});
  await pool.query(`CREATE TABLE ad_scheduler_settings(id INT PRIMARY KEY,paused BOOLEAN);INSERT INTO ad_scheduler_settings VALUES(1,false);CREATE TABLE ad_scheduler_plans(id UUID PRIMARY KEY,platform TEXT,status TEXT,scheduled_at TIMESTAMPTZ,snapshot JSONB);CREATE TABLE ad_scheduler_deliveries(plan_id UUID PRIMARY KEY,claim_id UUID,state TEXT,platform TEXT,updated_at TIMESTAMPTZ);CREATE TABLE ad_scheduler_${platform==='facebook'?'facebook_pilot':platform}_approvals(plan_id UUID PRIMARY KEY,scheduled_at TIMESTAMPTZ,status TEXT);`);
  const add=async(plan,time)=>{await pool.query('INSERT INTO ad_scheduler_plans VALUES($1,$2,$3,$4,$5)',[plan,platform,'planned',time,'{}']);await pool.query(`INSERT INTO ad_scheduler_${platform==='facebook'?'facebook_pilot':platform}_approvals VALUES($1,$2,'approved')`,[plan,time]);};
  await add(old,new Date(+now-120000));await add(id,now);
  const readApproval=async()=>{if(mode==='before'){mode='normal';await admin.query('SELECT pg_terminate_backend($1)',[workerPid]);throw Error('Connection terminated unexpectedly');}return {};};
  const dispatch=async()=>{
   await pool.query("INSERT INTO ad_scheduler_deliveries VALUES($1,$2,'publishing',$3,$4)",[id,randomUUID(),platform,now]);sends++;
   if(mode==='uncertain'){await admin.query('SELECT pg_terminate_backend($1)',[workerPid]);throw Error('Connection terminated unexpectedly');}
   await pool.query("UPDATE ad_scheduler_deliveries SET state='verified' WHERE plan_id=$1",[id]);
   if(mode==='heartbeat'){await admin.query('SELECT pg_terminate_backend($1)',[workerPid]);await new Promise(r=>setTimeout(r,20));}
   return {status:'verified',plan_id:id};
  };
  const worker=new Worker(pool,{env,clock:()=>now,readApproval,dispatch});await worker.install();await worker.setEnabled(true,{approved:true});
  assert.equal((await worker.runOnce()).outcome,'connection_recovered');assert.equal(sends,0);
  const outcomes=await Promise.all([worker.runOnce(),new Worker(pool,{env,clock:()=>now,readApproval,dispatch}).runOnce()]);assert.equal(outcomes.filter(x=>x.outcome==='verified').length,1);assert.equal(sends,1);
  assert.equal((await pool.query('SELECT count(*) FROM ad_scheduler_deliveries WHERE plan_id=$1',[old])).rows[0].count,'0');assert.equal((await worker.runOnce()).outcome,'idle');assert.equal(sends,1);
  // Reset disposable fixture only; never remove a real plan's claim.
  await pool.query('TRUNCATE ad_scheduler_deliveries');mode='heartbeat';assert.equal((await worker.runOnce()).outcome,'connection_recovered');assert.equal((await worker.runOnce()).outcome,'idle');assert.equal(sends,2);
  await pool.query('TRUNCATE ad_scheduler_deliveries');mode='uncertain';assert.equal((await worker.runOnce()).outcome,'needs_review');assert.equal((await worker.runOnce()).outcome,'disabled');assert.equal(sends,3);
  assert.equal((await pool.query(`SELECT enabled FROM ad_scheduler_${platform}_worker WHERE id=1`)).rows[0].enabled,false);
 }finally{if(pool)await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();}
});
