import test from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,verify} from 'node:crypto';
import {AppSales} from '../lib/app-sales/service.mjs';
const modulePath=process.env.APP_SALES_PGLITE_MODULE;const {PGlite}=modulePath?await import(modulePath):{};
test('complimentary lifetime issuance is explicit, company-bound, idempotent and independent of PayPal billing',{skip:!modulePath},async()=>{
 const db=new PGlite(),query=async(sql,args)=>args?.length?db.query(sql,args):sql.includes(';')?(await db.exec(sql)).at(-1):db.query(sql);
 const pool={query,connect:async()=>({query,release(){}})},keys=generateKeyPairSync('ed25519');let providerCalls=0;
 const env={APP_SALES_ENABLED:'true',APPS_PAYPAL_ENVIRONMENT:'sandbox',APPS_PAYPAL_CLIENT_ID:'fixture',APPS_PAYPAL_CLIENT_SECRET:'fixture',APPS_PAYPAL_WEBHOOK_ID:'fixture',APPS_LICENSE_KEY_ID:'fixture',APPS_LICENSE_PRIVATE_KEY:keys.privateKey.export({type:'pkcs8',format:'pem'})};
 const sales=new AppSales({pool,env,paypal:{environment:'sandbox',getPlan:async()=>{providerCalls++;throw Error('No PayPal call allowed');}},clock:()=>new Date('2026-12-14T12:00:00Z')});
 const input={companyId:'11111111-1111-4111-8111-111111111111',recipient:'Fictional family company',reason:'Fixture complimentary gift',confirmed:true};
 try{
  await sales.install();await assert.rejects(()=>sales.grantComplimentary({...input,confirmed:false}),/confirm/);
  await assert.rejects(()=>sales.grantComplimentary({...input,companyId:'bad'}),/activation ID/);
  const granted=await sales.grantComplimentary(input),again=await sales.grantComplimentary(input);assert.equal(again.license,granted.license);
  const [encoded,signature]=granted.license.split('.');assert(verify(null,Buffer.from(encoded,'base64url'),keys.publicKey,Buffer.from(signature,'base64url')));
  const claims=JSON.parse(Buffer.from(encoded,'base64url'));assert.equal(claims.companyId,input.companyId);assert.equal(claims.entitlement,'complimentary-lifetime');assert.equal(claims.expiresAt,null);
  await assert.rejects(()=>sales.grantComplimentary({...input,reason:'Different request'}),/different details/);
  await assert.rejects(()=>sales.createPairing(input.companyId),/complimentary lifetime/);
  const overview=await sales.overview();assert.equal(overview.complimentary.length,1);assert(!JSON.stringify(overview).includes(granted.license));assert.equal(overview.payments.length,0);assert.equal(overview.subscriptions.length,0);assert.equal(providerCalls,0);
  const second='22222222-2222-4222-8222-222222222222';const pairing=await sales.createPairing(second);
  await query("INSERT INTO app_sales_subscriptions(id,pairing_id,plan_id,provider_id,status) VALUES($1,$1,'pmm-monthly','I-FIXTUREPAID','active')",[pairing.pairingId]);
  await assert.rejects(()=>sales.grantComplimentary({...input,companyId:second}),/PayPal subscription/);
 }finally{await db.close();}
});
