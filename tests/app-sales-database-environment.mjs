import test from 'node:test';
import assert from 'node:assert/strict';
import {AppSales} from '../lib/app-sales/service.mjs';
import {APP_SALES_SCHEMA} from '../lib/app-sales/schema.mjs';
import {bindDatabaseEnvironment} from '../lib/app-sales/database-environment.mjs';
const modulePath = process.env.APP_SALES_PGLITE_MODULE;
const {PGlite} = modulePath ? await import(modulePath) : {};
async function fixture(run) {
 const db = new PGlite();
 const query = async(sql,args) => args?.length ? db.query(sql,args) : sql.includes(';') ? (await db.exec(sql)).at(-1) : db.query(sql);
 const pool = {query,connect:async()=>({query,release(){}})};
 try {await query(APP_SALES_SCHEMA);await run(pool);} finally {await db.close();}
}
test('empty database binds once; restart preserves environment and cross-environment startup fails', {skip:!modulePath}, async()=>{
 for (const environment of ['sandbox','live']) await fixture(async pool=>{
  await bindDatabaseEnvironment(pool,environment);
  await bindDatabaseEnvironment(pool,environment);
  await assert.rejects(()=>bindDatabaseEnvironment(pool,environment==='live'?'sandbox':'live'),/mismatch/);
  assert.deepEqual((await pool.query('SELECT environment FROM app_sales_environment')).rows,[{environment}]);
 });
});
test('legacy releases cannot become live and failed migration leaves their data untouched', {skip:!modulePath}, async()=>fixture(async pool=>{
 await pool.query("INSERT INTO app_sales_releases(id,product_id,version,build,download_url,sha256,published) VALUES('11111111-1111-4111-8111-111111111111','pmm','0.1.0',35001,'https://lyribop.com/downloads/sandbox/fixture.zip',$1,true)",['a'.repeat(64)]);
 await assert.rejects(()=>bindDatabaseEnvironment(pool,'live'),/Unmarked/);
 assert.equal((await pool.query('SELECT * FROM app_sales_environment')).rows.length,0);
 assert.equal((await pool.query('SELECT published FROM app_sales_releases')).rows[0].published,true);
 await bindDatabaseEnvironment(pool,'sandbox');
}));
test('conflicting provider plan is rejected without committing a marker', {skip:!modulePath}, async()=>fixture(async pool=>{
 await pool.query("UPDATE app_sales_plans SET provider_plan_id='P-FIXTURE',environment='live' WHERE id='pmm-monthly'");
 await assert.rejects(()=>bindDatabaseEnvironment(pool,'sandbox'),/conflicts/);
 assert.equal((await pool.query('SELECT * FROM app_sales_environment')).rows.length,0);
 await assert.rejects(()=>bindDatabaseEnvironment(pool,'live'),/Unmarked/);
}));

test('song database is rejected before any app-sales schema mutation',{skip:!modulePath},async()=>{
 const db=new PGlite();const query=async(sql,args)=>args?.length?db.query(sql,args):sql.includes(';')?(await db.exec(sql)).at(-1):db.query(sql);const pool={query,connect:async()=>({query,release(){}})};
 try{await query('CREATE TABLE orders(id TEXT PRIMARY KEY)');await query("INSERT INTO orders VALUES('song-fixture')");
 const sales=new AppSales({pool,paypal:{},env:{APPS_PAYPAL_ENVIRONMENT:'live'}});
 await assert.rejects(()=>sales.install(),/song-service/);
 assert.equal((await query("SELECT to_regclass('public.app_sales_environment') AS marker")).rows[0].marker,null);
 assert.equal((await query('SELECT id FROM orders')).rows[0].id,'song-fixture');
 }finally{await db.close();}
});
