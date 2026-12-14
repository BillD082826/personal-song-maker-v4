import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {AppSales} from '../lib/app-sales/service.mjs';
const modulePath=process.env.APP_SALES_PGLITE_MODULE;
const {PGlite}=modulePath?await import(modulePath):{};
const {privateKey}=generateKeyPairSync('ed25519');
const env={APPS_DATABASE_URL:'postgresql://fixture@database.example.invalid/apps_production',APP_SALES_ENABLED:'false',APPS_PRODUCTION_DOWNLOADS_ENABLED:'true',APPS_PAYPAL_ENVIRONMENT:'live',APPS_CHECKOUT_ORIGIN:'https://lyribop.com',APPS_PAYPAL_CLIENT_ID:'production-fixture',APPS_PAYPAL_CLIENT_SECRET:'production-fixture-secret',APPS_PAYPAL_WEBHOOK_ID:'production-fixture-webhook',APPS_LICENSE_KEY_ID:'production-fixture-issuer',APPS_LICENSE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})};
test('production installer requires separate approval, correct issuer and checksum; paid reinstall survives expiry',{skip:!modulePath},async()=>{
 const db=new PGlite();const query=async(sql,args)=>args?.length?db.query(sql,args):sql.includes(';')?(await db.exec(sql)).at(-1):db.query(sql);
 const pool={query,connect:async()=>({query,release(){}})};let badChecksum=false,checks=0;
 const sales=new AppSales({pool,paypal:{environment:'live'},env,verifyArtifact:async()=>{checks++;if(badChecksum)throw Error('Checksum mismatch');return {bytes:42};}});
 try{
  await sales.install();assert.equal(sales.readiness().liveSalesEnabled,false);
  const draft={productId:'pmm',version:'0.1.0',build:40001,sha256:'a'.repeat(64),url:'https://lyribop.com/downloads/production/fixture40001.zip'};
  await assert.rejects(()=>sales.release({...draft,url:'https://lyribop.com/downloads/sandbox/fixture.zip'}),/separate/);
  await sales.release(draft);const release=(await sales.overview()).releases[0];
  const disabled=new AppSales({pool,paypal:{},env:{...env,APPS_PRODUCTION_DOWNLOADS_ENABLED:'false'}});await disabled.install();
  await assert.rejects(()=>disabled.publishRelease(release.id,true,true,env.APPS_LICENSE_KEY_ID),/not open/);
  for(const values of [[true,false,env.APPS_LICENSE_KEY_ID],[true,true,'wrong-issuer'],[false,true,env.APPS_LICENSE_KEY_ID]])await assert.rejects(()=>sales.publishRelease(release.id,...values),/confirm/i);
  assert.equal(checks,0);
  badChecksum=true;await assert.rejects(()=>sales.publishRelease(release.id,true,true,env.APPS_LICENSE_KEY_ID),/Checksum/);badChecksum=false;
  assert.equal((await sales.overview()).releases[0].published,false);
  await sales.publishRelease(release.id,true,true,env.APPS_LICENSE_KEY_ID);
  await assert.rejects(()=>sales.bootstrap('pmm'),/not available/);
  await sales.approveBootstrap(release.id,true,true);
  const metadata=await sales.bootstrap('pmm');assert.equal(metadata.environment,'live');assert.equal(metadata.activationRequired,true);
  assert.deepEqual(Object.keys(metadata).sort(),['productId','environment','activationRequired','version','build','url','sha256'].sort());
  // Create a fictional prior paid account directly; checkout stays closed throughout.
  const pairId='11111111-1111-4111-8111-111111111111';
  const {createHash}=await import('node:crypto');
  await query("INSERT INTO app_sales_pairings(id,company_id,product_id,secret_hash,expires_at) VALUES($1,'fictional-company','pmm',$2,'2020-01-01')",[pairId,createHash('sha256').update('fixture-secret').digest('hex')]);
  await query("INSERT INTO app_sales_subscriptions(id,pairing_id,plan_id,status,paid_until) VALUES($1,$1,'pmm-monthly','cancelled','2020-01-01')",[pairId]);
  await query("INSERT INTO app_sales_payments(id,subscription_id,amount_cents,currency,status,paid_at) VALUES('fixture-payment',$1,3750,'USD','completed','2019-12-01')",[pairId]);
  await query("INSERT INTO app_sales_licenses(subscription_id,company_id,token,expires_at) VALUES($1,'fictional-company','fixture-token','2020-01-01')",[pairId]);
  const before=await sales.poll(pairId,'fixture-secret');
  await assert.rejects(()=>sales.download(pairId,'wrong-secret'),/not found/);
  assert.equal((await sales.download(pairId,'fixture-secret')).build,40001);
  const rotated=new AppSales({pool,paypal:{},env:{...env,APPS_LICENSE_KEY_ID:'new-fixture-issuer'}});await rotated.install();
  await assert.rejects(()=>rotated.bootstrap('pmm'),/needs review/);await assert.rejects(()=>rotated.download(pairId,'fixture-secret'),/needs review/);
  const replacementKey=generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'});
  const changedKey=new AppSales({pool,paypal:{},env:{...env,APPS_LICENSE_PRIVATE_KEY:replacementKey}});await changedKey.install();
  await assert.rejects(()=>changedKey.bootstrap('pmm'),/needs review/);
  await assert.rejects(()=>changedKey.download(pairId,'fixture-secret'),/needs review/);
  await sales.withdrawRelease(release.id,true);
  await assert.rejects(()=>sales.bootstrap('pmm'),/not available/);await assert.rejects(()=>sales.download(pairId,'fixture-secret'),/No approved/);
  assert.deepEqual(await sales.poll(pairId,'fixture-secret'),before);
 }finally{await db.close();}
});
