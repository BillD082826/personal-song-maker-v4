import {readFileSync} from 'node:fs';import {AppSales} from './service.mjs';import {appPayPal} from './paypal.mjs';import {PRODUCTS} from './catalog.mjs';
export function installAppSalesRoutes(app,{pool,requireAdmin,adminOriginAllowed,customerOriginAllowed,limiter,env=process.env,paypal,service,adminPageTransform=html=>html}={}){
 const enabled=env.APP_SALES_ENABLED==='true';
 const sales=service||(enabled&&pool?new AppSales({pool,env,paypal:paypal||appPayPal({env})}):null);let installed=false;
 const readiness=()=>sales?sales.readiness():{enabled:false,environment:env.APPS_PAYPAL_ENVIRONMENT||'sandbox',paypalConfigured:false,signerConfigured:false,liveSalesEnabled:false};
 const wrap=fn=>async(req,res)=>{res.set('Cache-Control','no-store');try{await fn(req,res);}catch(e){res.status(e.status||503).json({error:e.status?e.message:'App sales request could not complete. No song order was changed.'});}};
 const available=()=>{if(!sales||!installed)throw Object.assign(Error('App sales are not enabled or database setup is incomplete.'),{status:503});};
 const origin=(check)=>(req,res,next)=>check(req.get('origin'))?next():res.status(403).json({error:'Request origin rejected.'});
 app.get('/admin/apps',requireAdmin,(_req,res)=>res.type('html').set('Cache-Control','no-store').send(adminPageTransform(readFileSync(new URL('../../public/apps-admin.html',import.meta.url),'utf8'))));
 app.get('/api/admin/apps/overview',requireAdmin,wrap(async(_req,res)=>{if(!sales||!installed)return res.json({readiness:readiness(),products:PRODUCTS,plans:[],subscriptions:[],payments:[],licenses:[],releases:[],events:[],totals:[]});res.json(await sales.overview());}));
 app.post('/api/admin/apps/complimentary',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.grantComplimentary(req.body));}));
 app.post('/api/admin/apps/plans',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.bindPlan(req.body.planId,req.body.providerPlanId));}));
 app.post('/api/admin/apps/cancel',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.cancel(req.body.subscriptionId,req.body.reason,req.body.confirmed));}));
 app.post('/api/admin/apps/releases',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.release(req.body));}));
 app.post('/api/admin/apps/releases/publish',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.publishRelease(req.body.releaseId,req.body.confirmed,req.body.activationConfirmed,req.body.issuerKeyId));}));
 app.post('/api/admin/apps/releases/bootstrap',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.approveBootstrap(req.body.releaseId,req.body.confirmed,req.body.activationConfirmed));}));
 app.post('/api/admin/apps/releases/withdraw',requireAdmin,origin(adminOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.withdrawRelease(req.body.releaseId,req.body.confirmed));}));
 app.get('/api/admin/apps/payments.csv',requireAdmin,wrap(async(_req,res)=>{available();const {payments}=await sales.overview();const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';res.type('text/csv').set('Content-Disposition','attachment; filename="Apps-by-Bill-Latest-Payments.csv"').send(['payment_id,subscription_id,amount_cents,currency,status,paid_at',...payments.map(p=>[p.id,p.subscription_id,p.amount_cents,p.currency,p.status,p.paid_at].map(cell).join(','))].join('\r\n'));}));
 app.post('/api/apps/pair',limiter,wrap(async(req,res)=>{available();res.status(201).json(await sales.createPairing(req.body.companyId));}));
 app.get('/api/apps/activation/:id',limiter,wrap(async(req,res)=>{available();const bearer=req.get('authorization')||'';res.json(await sales.poll(req.params.id,bearer.startsWith('Bearer ')?bearer.slice(7):''));}));
 app.get('/api/apps/bootstrap/:productId',limiter,wrap(async(req,res)=>{available();res.json(await sales.bootstrap(req.params.productId));}));
 app.get('/api/apps/download/:id',limiter,wrap(async(req,res)=>{available();const bearer=req.get('authorization')||'';res.json(await sales.download(req.params.id,bearer.startsWith('Bearer ')?bearer.slice(7):''));}));
 app.get('/api/apps/checkout-info/:id',limiter,wrap(async(req,res)=>{available();res.json(await sales.checkoutInfo(req.params.id));}));
 app.post('/api/apps/checkout',limiter,origin(customerOriginAllowed),wrap(async(req,res)=>{available();res.json(await sales.checkout(req.body.pairingId,req.body.planId));}));
 app.post('/api/apps/paypal/webhook',limiter,wrap(async(req,res)=>{available();res.json(await sales.webhook(req.headers,req.body));}));
 return {service:sales,async install(){if(sales){await sales.install();installed=true;}}};
}
