import test from 'node:test';
import assert from 'node:assert/strict';
import {appDatabaseOptions} from '../lib/app-sales/database-config.mjs';
import {prepareMainAppSales} from '../lib/app-sales/main-service.mjs';

test('app database requires dedicated URL and rejects same database despite different credentials',()=>{
 const env={APPS_DATABASE_URL:'postgresql://apps:fixture@db.example.invalid/apps',DATABASE_URL:'postgresql://songs:fixture@db.example.invalid/songs'};
 assert.equal(appDatabaseOptions(env).max,4);
 for(const change of [{APPS_DATABASE_URL:''},{APPS_DATABASE_URL:'https://db.example.invalid/apps'},{APPS_DATABASE_URL:'postgres://other:fixture@DB.example.invalid:5432/songs'},{APPS_DATABASE_URL:'postgresql://other:fixture@db.example.invalid/%73ongs'}])assert.throws(()=>appDatabaseOptions({...env,...change}));
});
test('missing app database disables app checkout without falling back to song pool or exposing credentials',async()=>{
 const logs=[],captured=[];let created=0;
 class Pool{constructor(){created++;}}
 const setup=prepareMainAppSales({}, {env:{APP_SALES_ENABLED:'true',DATABASE_URL:'postgresql://songs:secret-fixture@db.example.invalid/songs'},Pool,log:m=>logs.push(m),routesFactory:(_app,options)=>{captured.push(options);return {install:async()=>{}};}});
 assert.equal(created,0);assert.equal(captured.length,1);assert.equal(captured[0].pool,null);assert.equal(captured[0].env.APP_SALES_ENABLED,'false');
 assert.equal((await setup.initialize()).ready,true);assert(!JSON.stringify(logs).includes('secret-fixture'));
});
test('independent app initialization failure stays contained and never touches song startup',async()=>{
 const logs=[];let passedPool;
 class Pool{constructor(options){this.options=options;}}
 const setup=prepareMainAppSales({}, {env:{APP_SALES_ENABLED:'true',APPS_DATABASE_URL:'postgresql://apps@db.example.invalid/apps'},Pool,log:m=>logs.push(m),routesFactory:(_app,options)=>{passedPool=options.pool;return {install:async()=>{throw Error('postgresql://private-fixture');}};}});
 assert(passedPool instanceof Pool);assert.match(passedPool.options.connectionString,/\/apps$/);
 assert.equal((await setup.initialize()).ready,false);assert(!JSON.stringify(logs).includes('private-fixture'));
});
