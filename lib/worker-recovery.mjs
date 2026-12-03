import {databaseClientFailed,databaseFailure} from './database-pool-safety.mjs';
import {workerFailureCode} from './safe-read-retry.mjs';
const aliases=new WeakMap(),observations=new WeakMap();
const key=pool=>aliases.get(pool)||pool;
export function linkWorkerStatusPools(reader,workers){aliases.set(reader,workers);}
export function observeWorker(worker,mode,code=null){
 const pool=key(worker.pool);let states=observations.get(pool);if(!states){states=new Map();observations.set(pool,states);}
 states.set(worker.platform,{mode,code,at:worker.clock().toISOString()});
}
export function failureForWorker(worker,error,client,planId){return {planId,code:databaseClientFailed(client)||databaseFailure(error)?'database_connection':workerFailureCode(error)};}
export async function releaseWorkerClient(client,locked,platform,{broken=false}={}){
 let destroy=broken||databaseClientFailed(client);
 if(locked&&!destroy)try{await client.query(`SELECT pg_advisory_unlock(hashtext('lyribop-${platform}-hosted-worker-v1'))`);}catch{destroy=true;}
 client.release(destroy);
}
// This path never calls a provider. Permanent delivery claims are never removed.
// A database interruption can recover only after a fresh read proves no claim,
// or proves that the existing claim is already terminal. Uncertain claims latch OFF.
export async function recoverWorker(worker){
 const failure=worker.pendingFailure;if(!failure)return {outcome:'idle'};
 observeWorker(worker,'reconnecting',failure.code);let client,broken=false;
 try{
  client=await worker.pool.connect();
  if(failure.code==='database_connection'){
   const claim=failure.planId?(await client.query('SELECT platform,state FROM ad_scheduler_deliveries WHERE plan_id=$1',[failure.planId])).rows[0]:null;
   if(!claim||(claim.platform===worker.platform&&['verified','closed_unverified'].includes(claim.state))){
    // Preserve an administrator's OFF switch; recovery never enables a worker.
    await client.query(`UPDATE ad_scheduler_${worker.platform}_worker SET last_tick=$1,last_outcome='reconnecting',last_error_code='database_connection' WHERE id=1 AND enabled=TRUE`,[worker.clock().toISOString()]);
    worker.pendingFailure=null;observeWorker(worker,'reconnecting','database_connection');return {outcome:'connection_recovered',plan_id:failure.planId};
   }
  }
  const result=await client.query(`UPDATE ad_scheduler_${worker.platform}_worker SET enabled=FALSE,last_tick=$1,last_outcome='needs_review',last_plan_id=$2,last_error_code=$3 WHERE id=1`,[worker.clock().toISOString(),failure.planId,failure.code]);
  if(result.rowCount!==1)throw Error('Worker storage unavailable.');
  worker.pendingFailure=null;observeWorker(worker,'needs_review',failure.code);return {outcome:'needs_review',plan_id:failure.planId};
 }catch(error){broken=databaseFailure(error);observeWorker(worker,'reconnecting',failure.code);return {outcome:'connection_unavailable',plan_id:failure.planId};}
 finally{if(client)client.release(broken||databaseClientFailed(client));}
}
export function projectWorkerHealth(pool,platform,row,configured,now){
 const requested=Boolean(configured&&row?.enabled===true),time=row?.last_tick?new Date(row.last_tick):null;
 const stale=requested&&(!time||!Number.isFinite(+time)||+now-+time>90000||+time>+now+5000);
 const local=observations.get(key(pool))?.get(platform),recovering=local?.mode==='reconnecting';
 const blocked=local?.mode==='needs_review'||recovering||row?.last_outcome==='needs_review';
 return {requested_enabled:requested,enabled:requested&&!stale&&!blocked,needs_attention:stale||blocked,recovering,status_label:recovering?'Reconnecting — no blind retries':stale?'Not running — last check overdue':blocked?'Stopped — review required':requested?'ON · approved posts only':'OFF'};
}

export {databaseFailure} from './database-pool-safety.mjs';
