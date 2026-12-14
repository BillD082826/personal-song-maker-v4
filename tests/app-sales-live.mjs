import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify} from 'node:crypto';
import {AppSales} from '../lib/app-sales/service.mjs';
const modulePath=process.env.APP_SALES_PGLITE_MODULE;
const {PGlite}=modulePath?await import(modulePath):{};
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const env={APPS_DATABASE_URL:'postgresql://fixture@database.example.invalid/apps_production',APP_SALES_ENABLED:'true',APPS_LIVE_CHECKOUT_ENABLED:'true',APPS_PAYPAL_ENVIRONMENT:'live',APPS_CHECKOUT_ORIGIN:'https://lyribop.com',APPS_PAYPAL_CLIENT_ID:'live-fixture',APPS_PAYPAL_CLIENT_SECRET:'live-fixture-secret',APPS_PAYPAL_WEBHOOK_ID:'live-fixture-webhook',APPS_LICENSE_KEY_ID:'live-fixture-issuer',APPS_LICENSE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})};
const now=new Date('2026-12-14T12:00:00Z');
const plan={status:'ACTIVE',billing_cycles:[{tenure_type:'REGULAR',total_cycles:0,frequency:{interval_unit:'MONTH',interval_count:1},pricing_scheme:{fixed_price:{currency_code:'USD',value:'37.50'}}}]};
async function fixture(run){
 const db=new PGlite();
 const query=async(sql,args)=>args?.length?db.query(sql,args):sql.includes(';')?(await db.exec(sql)).at(-1):db.query(sql);
 const pool={query,connect:async()=>({query,release(){}})};
 try{await run(pool);}finally{await db.close();}
}
test('live checkout stays blocked without explicit configuration, production issuer and bound database',{skip:!modulePath},async()=>fixture(async pool=>{
 const paypal={environment:'live'};
 const uninstalled=new AppSales({pool,paypal,env});
 assert.equal(uninstalled.readiness().liveSalesEnabled,false);
 for(const change of [{APPS_LIVE_CHECKOUT_ENABLED:'false'},{APP_SALES_STAGING_ONLY:'true'},{APPS_LICENSE_KEY_ID:'apps-staging-20261208'},{APPS_CHECKOUT_ORIGIN:'https://staging.example.invalid'},{PAYPAL_CLIENT_ID:'live-fixture'}]){
  const sales=new AppSales({pool,paypal,env:{...env,...change}});await sales.install();
  assert.equal(sales.readiness().liveSalesEnabled,false);
  await assert.rejects(()=>sales.createPairing('fictional-company-live-123'),/not configured/);
 }
 const mismatched=new AppSales({pool,paypal:{environment:'sandbox'},env});await mismatched.install();
 await assert.rejects(()=>mismatched.createPairing('fictional-company-live-123'),/not configured/);
}));
test('closing new checkout still permits verified renewal processing and plan administration',{skip:!modulePath},async()=>fixture(async pool=>{
 const paypal={environment:'live',getPlan:async()=>plan,verifyWebhook:async()=>true};
 const sales=new AppSales({pool,paypal,env:{...env,APPS_LIVE_CHECKOUT_ENABLED:'false',APPS_LIVE_API_ENABLED:'true'}});await sales.install();
 assert.equal(sales.readiness().liveSalesEnabled,false);assert.equal(sales.readiness().liveProviderReady,true);
 await sales.bindPlan('pmm-monthly','P-LIVEFIXTURE123');
 await assert.rejects(()=>sales.createPairing('fictional-company-live-123'),/not configured/);
 assert.equal((await sales.webhook({},{id:'WH-EXISTING-RENEWAL-FIXTURE',event_type:'BILLING.SUBSCRIPTION.UPDATED',resource:{id:'I-UNKNOWNFIXTURE'}})).received,true);
}));
test('fictional live flow uses live mappings and approval host; only verified payment issues a license',{skip:!modulePath},async()=>fixture(async pool=>{
 let remote,creates=0,host='www.sandbox.paypal.com';
 const paypal={environment:'live',getPlan:async()=>plan,getSubscription:async()=>remote,verifyWebhook:async()=>true,
  getSale:async()=>({id:'SALE-LIVE-FIXTURE',billing_agreement_id:remote.id,state:'completed',amount:{currency:'USD',total:'37.50'},create_time:now.toISOString()}),
  createSubscription:async body=>{creates++;remote={id:'I-LIVEFIXTURE',custom_id:body.custom_id,plan_id:body.plan_id,quantity:'1',status:'ACTIVE',links:[{rel:'approve',href:`https://${host}/webapps/billing?ba_token=fixture`}],billing_info:{last_payment:{amount:{currency_code:'USD',value:'37.50'},time:now.toISOString()},next_billing_time:'2027-01-14T12:00:00Z'}};assert.equal(body.application_context.return_url.startsWith('https://lyribop.com/'),true);return remote;},
  cancelSubscription:async()=>{remote.status='CANCELLED';}};
 const sales=new AppSales({pool,paypal,env,clock:()=>now});await sales.install();
 assert.equal(sales.readiness().liveSalesEnabled,true);
 await sales.bindPlan('pmm-monthly','P-LIVEFIXTURE123');
 assert.equal((await pool.query("SELECT environment FROM app_sales_plans WHERE id='pmm-monthly'")).rows[0].environment,'live');
 const pair=await sales.createPairing('fictional-company-live-123');
 const info=await sales.checkoutInfo(pair.pairingId);assert.equal(info.environment,'live');assert.equal(info.plans.length,1);
 await assert.rejects(()=>sales.checkout(pair.pairingId,'pmm-monthly'),/already approved/);
 host='www.paypal.com';
 const checkout=await sales.checkout(pair.pairingId,'pmm-monthly');assert.match(checkout.approvalUrl,/^https:\/\/www\.paypal\.com\//);
 await sales.checkout(pair.pairingId,'pmm-monthly');assert.equal(creates,2); // failed transaction retried with the same provider idempotency key
 await sales.webhook({},{id:'WH-LIVE-ACTIVE',event_type:'BILLING.SUBSCRIPTION.ACTIVATED',resource:{id:remote.id}});
 assert.equal('license' in await sales.poll(pair.pairingId,pair.pairingSecret),false);
 const event={id:'WH-LIVE-PAID',event_type:'PAYMENT.SALE.COMPLETED',resource:{id:'SALE-LIVE-FIXTURE',billing_agreement_id:remote.id}};
 await sales.webhook({},event);assert.equal((await sales.webhook({},event)).duplicate,true);
 const paid=await sales.poll(pair.pairingId,pair.pairingSecret),[payload,signature]=paid.license.split('.');
 assert(verify(null,Buffer.from(payload,'base64url'),publicKey,Buffer.from(signature,'base64url')));
 assert.equal(JSON.parse(Buffer.from(payload,'base64url')).companyId,'fictional-company-live-123');
 await sales.cancel(pair.pairingId,'Fixture cancellation',true);
 assert.equal((await sales.poll(pair.pairingId,pair.pairingSecret)).license,paid.license);
 await assert.rejects(()=>sales.download(pair.pairingId,pair.pairingSecret),/Production installer delivery/);
 assert.equal((await pool.query('SELECT * FROM app_sales_payments')).rows.length,1);
}));
