import test from 'node:test';import assert from 'node:assert/strict';
import {safeReadFetch,workerFailureCode,workerFailureMessage} from '../lib/safe-read-retry.mjs';
for(const method of ['GET','POST','PUT','DELETE'])test(`${method}: transient response never repeats a write`,async()=>{
 let calls=0;const request=safeReadFetch(async()=>{calls++;return {status:503,body:{cancel:async()=>{}}};},{wait:async()=>{}});
 await request('https://provider.invalid/media',{method});assert.equal(calls,method==='GET'?3:1);
});
test('network recovery, fresh aborted timeout and bounded exhaustion',async()=>{
 const signals=[];let calls=0;const request=safeReadFetch(async(_url,o)=>{signals.push(o.signal);if(++calls<3)throw Error('SECRET');return {status:200};},{wait:async()=>{}});
 const controller=new AbortController();await request('https://provider.invalid/check',{signal:controller.signal});assert.equal(calls,3);assert.notEqual(signals[1],signals[0]);
});
test('authorization denial and OAuth exchanges do not retry',async()=>{
 for(const [url,status] of [['https://provider.invalid/check',401],['https://provider.invalid/oauth/access_token',503]]){let calls=0;await safeReadFetch(async()=>{calls++;return {status};},{wait:async()=>{}})(url);assert.equal(calls,1);}
});
test('no raw exception, token, URL or provider text becomes an Admin explanation',()=>{
 const error=Object.assign(Error('SECRET'),{workerCode:'SECRET',code:'SECRET',diagnostic:{kind:'http_error',http_status:401,message:'SECRET'}});
 assert.equal(workerFailureCode(error),'connection_review');assert.equal(workerFailureMessage('SECRET'),'');assert(!workerFailureMessage(workerFailureCode(error)).includes('SECRET'));
});

test('explicit cancellation is respected without a retry',async()=>{let calls=0;const controller=new AbortController();controller.abort();await assert.rejects(safeReadFetch(async()=>{calls++;throw Error('canceled');},{wait:async()=>{}})('https://provider.invalid/check',{signal:controller.signal}));assert.equal(calls,1);});
