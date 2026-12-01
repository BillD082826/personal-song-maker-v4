import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';
import {protectDatabasePool,databaseClientFailed} from '../lib/database-pool-safety.mjs';
test('a checked-out client disconnect and idle pool error are handled without exposing database details',()=>{
 const pool=new EventEmitter(),client=new EventEmitter(),logs=[];protectDatabasePool(pool,{log:x=>logs.push(x)});protectDatabasePool(pool);
 pool.emit('connect',client);pool.emit('connect',client);assert.equal(client.listenerCount('error'),1);assert.equal(pool.listenerCount('error'),1);
 assert.equal(databaseClientFailed(client),false);
 assert.doesNotThrow(()=>client.emit('error',Error('PRIVATE_DATABASE_URL')));assert.equal(databaseClientFailed(client),true);
 assert.doesNotThrow(()=>pool.emit('error',Error('PRIVATE_DATABASE_URL')));assert.equal(logs.length,2);assert(!JSON.stringify(logs).includes('PRIVATE'));
});
test('unconfigured database and failing logger do not cause a second exception',()=>{assert.equal(protectDatabasePool(null),null);const p=new EventEmitter();protectDatabasePool(p,{log:()=>{throw Error('logger');}});assert.doesNotThrow(()=>p.emit('error',Error('private')));});
