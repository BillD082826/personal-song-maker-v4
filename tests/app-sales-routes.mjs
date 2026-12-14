import test from 'node:test';import assert from 'node:assert/strict';import express from 'express';import {installAppSalesRoutes} from '../lib/app-sales/routes.mjs';
const admin=(req,res,next)=>req.get('authorization')==='Basic fixture'?next():res.status(401).json({error:'Admin required'}),allow=v=>v==='https://admin.example.test',customer=v=>v==='https://shop.example.test',limiter=(_q,_s,next)=>next();let installed=0,bound=0;
const empty={readiness:{enabled:true,environment:'sandbox',paypalConfigured:false,signerConfigured:false,liveSalesEnabled:false},products:[],plans:[],subscriptions:[],payments:[{id:'=formula',subscription_id:'fixture',amount_cents:3750,currency:'USD',status:'completed',paid_at:'2026-12-06'}],licenses:[],releases:[],events:[],totals:[]};const service={install:async()=>installed++,readiness:()=>empty.readiness,overview:async()=>empty,bindPlan:async()=>{bound++;return {saved:true};},poll:async(id,secret)=>{assert.equal(secret,'fixture-secret');return {status:'pending'};},checkoutInfo:async()=>({environment:'sandbox',plans:[]})};
let releaseWrites=0;service.approveBootstrap=service.publishRelease=service.withdrawRelease=async()=>{releaseWrites++;return {saved:true};};service.download=async(_id,secret)=>{if(secret!=='fixture-secret')throw Object.assign(Error('Not found'),{status:404});return {url:'https://lyribop.com/downloads/fixture.zip',sha256:'a'.repeat(64)};};
service.bootstrap=async()=>({productId:'pmm',environment:'sandbox',activationRequired:true,url:'https://lyribop.com/downloads/fixture.zip'});
const app=express();app.use(express.json());const routes=installAppSalesRoutes(app,{service,pool:{},env:{APP_SALES_ENABLED:'true'},requireAdmin:admin,adminOriginAllowed:allow,customerOriginAllowed:customer,limiter});await routes.install();const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));const base='http://127.0.0.1:'+server.address().port;
test('admin page/API protected; disabled checkout overview never requires song access',async()=>{assert.equal((await fetch(base+'/admin/apps')).status,401);assert.equal((await fetch(base+'/api/admin/apps/overview')).status,401);const page=await fetch(base+'/admin/apps',{headers:{authorization:'Basic fixture'}});assert.equal(page.status,200);assert.match(await page.text(),/Apps by Bill/);assert.equal(page.headers.get('cache-control'),'no-store');assert.equal(installed,1);});
test('admin write requires both credentials and trusted origin',async()=>{const request=origin=>fetch(base+'/api/admin/apps/plans',{method:'POST',headers:{authorization:'Basic fixture',origin,'Content-Type':'application/json'},body:JSON.stringify({planId:'pmm-monthly',providerPlanId:'P-FIXTURE123'})});assert.equal((await request('https://shop.example.test')).status,403);assert.equal(bound,0);assert.equal((await request('https://admin.example.test')).status,200);assert.equal(bound,1);});
test('activation secret only accepted in authorization header and data is non-cacheable',async()=>{const r=await fetch(base+'/api/apps/activation/fixture',{headers:{authorization:'Bearer fixture-secret'}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');});
test('CSV quotes spreadsheet formulas; customer checkout cannot use an untrusted origin',async()=>{const r=await fetch(base+'/api/admin/apps/payments.csv',{headers:{authorization:'Basic fixture'}});assert.match(await r.text(),/"'=formula"/);const blocked=await fetch(base+'/api/apps/checkout',{method:'POST',headers:{origin:'https://attacker.example','Content-Type':'application/json'},body:'{}'});assert.equal(blocked.status,403);});
test('release approval and withdrawal require admin credentials and trusted origin',async()=>{
 for(const action of ['publish','withdraw','bootstrap']){
 const endpoint=base+'/api/admin/apps/releases/'+action,body=JSON.stringify({releaseId:'fixture',confirmed:true});
 assert.equal((await fetch(endpoint,{method:'POST',headers:{Origin:'https://admin.example.test','Content-Type':'application/json'},body})).status,401);
 assert.equal((await fetch(endpoint,{method:'POST',headers:{Authorization:'Basic fixture',Origin:'https://untrusted.example','Content-Type':'application/json'},body})).status,403);
 assert.equal((await fetch(endpoint,{method:'POST',headers:{Authorization:'Basic fixture',Origin:'https://admin.example.test','Content-Type':'application/json'},body})).status,200);
 }assert.equal(releaseWrites,3);
});
test('customer download requires bearer secret and cannot take it from URL parameters',async()=>{
 assert.equal((await fetch(base+'/api/apps/download/fixture?secret=fixture-secret')).status,404);
 const response=await fetch(base+'/api/apps/download/fixture',{headers:{Authorization:'Bearer fixture-secret'}});assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const result=await response.json();assert(result.sha256);assert(!result.license);
});
test('first-time download returns only public metadata without credentials and no caching',async()=>{
 const response=await fetch(base+'/api/apps/bootstrap/pmm');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');const result=await response.json();assert.equal(result.activationRequired,true);assert(!result.license);assert(!result.secret);assert(!result.companyId);
});
test('production release review forwards explicit activation confirmation and issuer ID',async()=>{
 let received;service.publishRelease=async(...args)=>{received=args;return {published:true};};
 const response=await fetch(base+'/api/admin/apps/releases/publish',{method:'POST',headers:{Authorization:'Basic fixture',Origin:'https://admin.example.test','Content-Type':'application/json'},body:JSON.stringify({releaseId:'fixture',confirmed:true,activationConfirmed:true,issuerKeyId:'production-fixture'})});
 assert.equal(response.status,200);assert.deepEqual(received,['fixture',true,true,'production-fixture']);
});
test('complimentary issuance requires admin authentication and trusted origin',async()=>{
 let grants=0;service.grantComplimentary=async()=>{grants++;return {license:'fixture-private-license'};};
 const url=base+'/api/admin/apps/complimentary',body='{}';
 assert.equal((await fetch(url,{method:'POST',headers:{Origin:'https://admin.example.test','Content-Type':'application/json'},body})).status,401);
 assert.equal((await fetch(url,{method:'POST',headers:{Authorization:'Basic fixture',Origin:'https://attacker.example','Content-Type':'application/json'},body})).status,403);
 assert.equal(grants,0);
 const r=await fetch(url,{method:'POST',headers:{Authorization:'Basic fixture',Origin:'https://admin.example.test','Content-Type':'application/json'},body});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(grants,1);
});
test.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
