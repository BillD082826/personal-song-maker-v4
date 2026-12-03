// Isolated embedded PostgreSQL. SQL is real; disconnects are injected at the adapter boundary.
import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {FacebookHostedWorker} from '../lib/facebook-hosted-worker.mjs';import {InstagramHostedWorker} from '../lib/instagram-hosted-worker.mjs';import {PinterestHostedWorker} from '../lib/pinterest-hosted-worker.mjs';
const modulePath=process.env.SCHEDULER_PGLITE_MODULE;
const env={DATABASE_URL:'isolated-only',AD_SCHEDULER_ENABLED:'true',AD_SCHEDULER_META_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_PIN_REVIEW_ENABLED:'true',AD_SCHEDULER_FACEBOOK_WORKER_ENABLED:'true',AD_SCHEDULER_INSTAGRAM_WORKER_ENABLED:'true',AD_SCHEDULER_PINTEREST_WORKER_ENABLED:'true'};
for(const [platform,Worker] of Object.entries({facebook:FacebookHostedWorker,instagram:InstagramHostedWorker,pinterest:PinterestHostedWorker}))test(platform+' embedded PostgreSQL: missed slots do not block approved future work; interrupted claims never repeat',{skip:!modulePath},async()=>{
 const {PGlite}=await import(modulePath);const db=new PGlite();const now=new Date('2026-12-03T18:00:00Z'),old=randomUUID(),first=randomUUID(),second=randomUUID();let sends=0,inject=true,uncertain=false;
 const query=async(sql,args)=>args?.length?db.query(sql,args):(sql.includes(';')?(await db.exec(sql)).at(-1):db.query(sql));
 const pool={query,connect:async()=>({query,release(){}})};
 const table=`ad_scheduler_${platform==='facebook'?'facebook_pilot':platform}_approvals`;
 try{
  await query(`CREATE TABLE ad_scheduler_settings(id INT PRIMARY KEY,paused BOOLEAN);INSERT INTO ad_scheduler_settings VALUES(1,false);CREATE TABLE ad_scheduler_plans(id UUID PRIMARY KEY,platform TEXT,status TEXT,scheduled_at TIMESTAMPTZ,snapshot JSONB);CREATE TABLE ad_scheduler_deliveries(plan_id UUID PRIMARY KEY,claim_id UUID,state TEXT,platform TEXT,updated_at TIMESTAMPTZ);CREATE TABLE ${table}(plan_id UUID PRIMARY KEY,scheduled_at TIMESTAMPTZ,status TEXT);`);
  const add=async(id,at)=>{await query('INSERT INTO ad_scheduler_plans VALUES($1,$2,$3,$4,$5)',[id,platform,'planned',at,'{}']);await query(`INSERT INTO ${table} VALUES($1,$2,'approved')`,[id,at]);};
  await add(old,new Date(+now-120000));await add(first,now);
  const readApproval=async(_pool,id)=>{if(inject){inject=false;throw Error('Connection terminated unexpectedly');}return {id};};
  const dispatch=async({id})=>{await query("INSERT INTO ad_scheduler_deliveries VALUES($1,$2,'publishing',$3,$4)",[id,randomUUID(),platform,now]);sends++;if(uncertain)throw Error('Connection terminated unexpectedly');await query("UPDATE ad_scheduler_deliveries SET state='verified' WHERE plan_id=$1",[id]);return {status:'verified',plan_id:id};};
  const w=new Worker(pool,{env,clock:()=>now,readApproval,dispatch});await w.install();await w.setEnabled(true,{approved:true});
  assert.equal((await w.runOnce()).outcome,'connection_recovered');assert.equal(sends,0);assert.equal((await w.runOnce()).outcome,'verified');assert.equal((await w.runOnce()).outcome,'idle');assert.equal(sends,1);
  assert.equal((await query('SELECT count(*) FROM ad_scheduler_deliveries WHERE plan_id=$1',[old])).rows[0].count,0);
  assert.equal((await query(`SELECT status FROM ${table} WHERE plan_id=$1`,[old])).rows[0].status,'approved');
  await add(second,now);uncertain=true;assert.equal((await w.runOnce()).outcome,'needs_review');for(let i=0;i<3;i++)await w.runOnce();assert.equal(sends,2);
  assert.equal((await query(`SELECT enabled FROM ad_scheduler_${platform}_worker WHERE id=1`)).rows[0].enabled,false);
  assert.equal((await query('SELECT state FROM ad_scheduler_deliveries WHERE plan_id=$1',[second])).rows[0].state,'publishing');
 }finally{await db.close();}
});
