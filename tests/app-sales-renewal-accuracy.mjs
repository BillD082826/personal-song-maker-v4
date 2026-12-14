import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify} from 'node:crypto';
import {AppSales} from '../lib/app-sales/service.mjs';
const modulePath=process.env.APP_SALES_PGLITE_MODULE;
const {PGlite}=modulePath?await import(modulePath):{};

test('yearly renewal uses verified paid-through dates; old, duplicate and forged events cannot grant extra access',{skip:!modulePath},async()=>{
 const db=new PGlite();
 const query=async(sql,args)=>args?.length?db.query(sql,args):sql.includes(';')?(await db.exec(sql)).at(-1):db.query(sql);
 const pool={query,connect:async()=>({query,release(){}})};
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const env={APP_SALES_ENABLED:'true',APPS_PAYPAL_ENVIRONMENT:'sandbox',APPS_PAYPAL_CLIENT_ID:'annual-fixture',APPS_PAYPAL_CLIENT_SECRET:'annual-fixture-secret',APPS_PAYPAL_WEBHOOK_ID:'annual-fixture-hook',APPS_LICENSE_KEY_ID:'annual-fixture',APPS_LICENSE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})};
 let now=new Date('2026-12-14T18:00:00Z'),remote,sale;
 const plan={status:'ACTIVE',billing_cycles:[{tenure_type:'REGULAR',total_cycles:0,frequency:{interval_unit:'YEAR',interval_count:1},pricing_scheme:{fixed_price:{currency_code:'USD',value:'400.00'}}}]};
 const paypal={environment:'sandbox',verifyWebhook:async()=>true,getPlan:async()=>plan,getSubscription:async()=>remote,getSale:async()=>sale,createSubscription:async body=>(remote={id:'I-ANNUALFIXTURE',custom_id:body.custom_id,plan_id:body.plan_id,quantity:'1',status:'ACTIVE',links:[{rel:'approve',href:'https://www.sandbox.paypal.com/webapps/billing?ba_token=fixture'}]})};
 const sales=new AppSales({pool,paypal,env,clock:()=>now});
 const event=(id,paymentId)=>({id,event_type:'PAYMENT.SALE.COMPLETED',resource:{id:paymentId,billing_agreement_id:remote.id}});
 const payment=(id,time,next)=>{
  sale={id,billing_agreement_id:remote.id,state:'completed',amount:{currency:'USD',total:'400.00'},create_time:time};
  remote.billing_info={last_payment:{amount:{currency_code:'USD',value:'400.00'},time},next_billing_time:next};
 };
 try{
  await sales.install();await sales.bindPlan('pmm-yearly','P-ANNUALFIXTURE123');
  const pair=await sales.createPairing('fictional-annual-company-123');await sales.checkout(pair.pairingId,'pmm-yearly');
  payment('SALE-ANNUAL-1',now.toISOString(),'2027-12-14T18:00:00Z');
  await sales.webhook({},event('WH-ANNUAL-1',sale.id));
  const first=await sales.poll(pair.pairingId,pair.pairingSecret);
  assert.equal(new Date(first.expiresAt).toISOString(),'2027-12-14T18:00:00.000Z');
  const [body,sig]=first.license.split('.');assert(verify(null,Buffer.from(body,'base64url'),publicKey,Buffer.from(sig,'base64url')));
  now=new Date('2027-12-14T18:00:00Z');
  payment('SALE-ANNUAL-2',now.toISOString(),'2028-12-14T18:00:00Z');
  await sales.webhook({},event('WH-ANNUAL-2',sale.id));
  const renewed=await sales.poll(pair.pairingId,pair.pairingSecret);
  assert.equal(new Date(renewed.expiresAt).toISOString(),'2028-12-14T18:00:00.000Z'); // includes leap day
  await sales.webhook({},event('WH-ANNUAL-2-REDELIVERED',sale.id));
  assert.equal((await query('SELECT COUNT(*) n FROM app_sales_payments')).rows[0].n,2);
  assert.equal((await sales.poll(pair.pairingId,pair.pairingSecret)).license,renewed.license);
  sale={...sale,id:'SALE-ANNUAL-1',create_time:'2026-12-14T18:00:00Z'};
  assert.equal((await sales.webhook({},event('WH-OLD-ARRIVES-LATE',sale.id))).state,'needs_review');
  assert.equal((await sales.poll(pair.pairingId,pair.pairingSecret)).license,renewed.license);
  payment('SALE-ANNUAL-INVALID',now.toISOString(),'2031-12-14T18:00:00Z');
  assert.equal((await sales.webhook({},event('WH-TOO-LONG',sale.id))).state,'needs_review');
  assert.equal((await sales.poll(pair.pairingId,pair.pairingSecret)).license,renewed.license);
  payment('SALE-ANNUAL-WRONG',now.toISOString(),'2028-12-14T18:00:00Z');sale.amount.currency='EUR';
  await assert.rejects(()=>sales.webhook({},event('WH-WRONG-CURRENCY',sale.id)),/does not match/);
  assert.equal((await query('SELECT id FROM app_sales_events WHERE id=$1',['WH-WRONG-CURRENCY'])).rows.length,0);
  remote.custom_id='another-company';
  await assert.rejects(()=>sales.webhook({},event('WH-WRONG-COMPANY',sale.id)),/identity mismatch/);
  assert.equal((await sales.poll(pair.pairingId,pair.pairingSecret)).license,renewed.license);
 }finally{await db.close();}
});
