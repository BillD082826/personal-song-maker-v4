import test from 'node:test';import assert from 'node:assert/strict';
import {FacebookHostedWorker} from '../lib/facebook-hosted-worker.mjs';
import {InstagramHostedWorker} from '../lib/instagram-hosted-worker.mjs';
import {PinterestHostedWorker} from '../lib/pinterest-hosted-worker.mjs';
for(const [platform,Worker] of Object.entries({facebook:FacebookHostedWorker,instagram:InstagramHostedWorker,pinterest:PinterestHostedWorker})){
 test(platform+' persists safe reason, never repeats uncertain dispatch, and returns it to Admin',async()=>{
  let enabled=true,sends=0,code;const queries=[];
  const db={release(){},async query(sql,args){queries.push([sql,args]);
   if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:true}]};
   if(sql===`SELECT enabled FROM ad_scheduler_${platform}_worker WHERE id=1`)return {rows:[{enabled}]};
   if(sql.startsWith('SELECT paused'))return {rows:[{paused:false}]};
   if(sql.includes('SELECT a.plan_id,a.scheduled_at'))return {rows:[{plan_id:'test-id',scheduled_at:'2026-12-01T18:00:00Z'}]};
   if(sql.includes('enabled=FALSE')){enabled=false;code=args[2];}
   if(sql.includes('to_regclass'))return {rows:[{relation:'worker'}]};
   if(sql.startsWith('SELECT enabled,last_tick'))return {rows:[{enabled,last_outcome:'needs_review',last_error_code:code,last_tick:'2026-12-01T18:00:00Z'}]};
   return {rows:[],rowCount:1};
  }};
  const env={DATABASE_URL:'test',AD_SCHEDULER_ENABLED:'true',AD_SCHEDULER_META_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_PIN_REVIEW_ENABLED:'true',[`AD_SCHEDULER_${platform.toUpperCase()}_WORKER_ENABLED`]:'true'};
  const w=new Worker({connect:async()=>db,query:db.query.bind(db)},{env,clock:()=>new Date('2026-12-01T18:00:00Z'),readApproval:async()=>({}),dispatch:async()=>{sends++;throw Object.assign(Error('PRIVATE_TOKEN'),{diagnostic:{kind:'http_error',http_status:401,message:'PRIVATE_TOKEN'}});}});
  await w.tick();await w.tick();assert.equal(sends,1);assert.equal(enabled,false);assert.equal(code,'connection_review');assert(!JSON.stringify(queries).includes('PRIVATE_TOKEN'));
  const status=await w.status();assert.equal(status.last_error_code,code);assert.match(status.last_error,/connection/);assert.equal(status.needs_attention,true);
 });
}

import {EventEmitter} from 'node:events';
import {protectDatabasePool,databaseClientFailed} from '../lib/database-pool-safety.mjs';
for(const [platform,Worker] of Object.entries({facebook:FacebookHostedWorker,instagram:InstagramHostedWorker,pinterest:PinterestHostedWorker}))test(platform+' survives a checked-out database disconnect and saves OFF using a fresh connection without repeating dispatch',async()=>{
 let enabled=true,sends=0,code,destroyed=false;
 const pool=new EventEmitter(),client=new EventEmitter();protectDatabasePool(pool,{log:()=>{}});
 client.release=broken=>{destroyed=broken===true;};
 client.query=async(sql,args)=>{
  if(databaseClientFailed(client))throw Error('PRIVATE disconnected connection');
  if(sql.includes('pg_try_advisory_lock'))return {rows:[{locked:true}]};
  if(sql===`SELECT enabled FROM ad_scheduler_${platform}_worker WHERE id=1`)return {rows:[{enabled}]};
  if(sql.startsWith('SELECT paused'))return {rows:[{paused:false}]};
  if(sql.includes('SELECT a.plan_id,a.scheduled_at'))return {rows:[{plan_id:'test-id',scheduled_at:'2026-12-01T18:00:00Z'}]};
  return {rows:[],rowCount:1};
 };
 const fresh={release(){},async query(sql,args){if(sql.startsWith('SELECT platform,state'))return {rows:[{platform,state:'publishing'}]};assert.match(sql,/enabled=FALSE/);enabled=false;code=args[2];return {rowCount:1};}};let connects=0;pool.connect=async()=>{if(connects++)return fresh;pool.emit('connect',client);return client;};
 pool.query=async(sql,args)=>{assert.match(sql,/enabled=FALSE/);enabled=false;code=args[2];return {rowCount:1};};
 const env={DATABASE_URL:'test',AD_SCHEDULER_ENABLED:'true',AD_SCHEDULER_META_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_CONNECTIONS_ENABLED:'true',AD_SCHEDULER_PINTEREST_PIN_REVIEW_ENABLED:'true',[`AD_SCHEDULER_${platform.toUpperCase()}_WORKER_ENABLED`]:'true'};
 const w=new Worker(pool,{env,clock:()=>new Date('2026-12-01T18:00:00Z'),readApproval:async()=>({}),dispatch:async()=>{sends++;client.emit('error',Error('PRIVATE'));throw Error('PRIVATE');}});
 assert.equal((await w.tick()).outcome,'needs_review');assert.equal(sends,1);assert.equal(enabled,false);assert.equal(code,'database_connection');assert.equal(destroyed,true);assert.equal(w.stopping,false);
});
