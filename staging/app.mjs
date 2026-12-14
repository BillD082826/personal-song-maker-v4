import express from 'express';
import {rateLimit} from 'express-rate-limit';
import {createHash,timingSafeEqual,createPublicKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {stagingConfig} from './config.mjs';
import {installAppSalesRoutes} from '../lib/app-sales/routes.mjs';
const digest=value=>createHash('sha256').update(value).digest();
export async function createStagingApp({pool,env,paypal,allowLocalHttp=false}){
 const config=stagingConfig(env),app=express();app.disable('x-powered-by');app.set('trust proxy',Number(env.APPS_TRUST_PROXY_HOPS||0));
 app.use((_q,r,next)=>{r.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"});next();});
 app.get('/health',(_q,r)=>r.json({service:'app-sales-staging',database:'ready',liveSalesEnabled:false}));
 app.use((q,r,next)=>q.secure||allowLocalHttp&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(q.socket.remoteAddress)?next():r.status(426).json({error:'HTTPS is required for the staging service.'}));
 app.use(express.json({limit:'128kb'}));
 const expected=digest(config.adminUser+':'+config.adminPassword);
 const adminLimit=rateLimit({windowMs:60000,limit:30,standardHeaders:'draft-7',legacyHeaders:false});
 const requireAdmin=(q,r,next)=>{const header=q.get('authorization')||'';let supplied='';try{if(header.startsWith('Basic '))supplied=Buffer.from(header.slice(6),'base64').toString('utf8');}catch{}if(!timingSafeEqual(expected,digest(supplied)))return r.set('WWW-Authenticate','Basic realm="Apps by Bill staging", charset="UTF-8"').status(401).json({error:'Staging admin sign-in required.'});next();};
 app.use(['/admin/apps','/api/admin/apps','/apps-admin.js'],adminLimit);
 app.get('/apps-admin.js',requireAdmin,(_q,r)=>r.type('js').send(readFileSync(new URL('../public/apps-admin.js',import.meta.url),'utf8')));
 app.get('/api/admin/apps/issuer',requireAdmin,(_q,r)=>{const key=config.serviceEnv.APPS_LICENSE_PRIVATE_KEY;r.json(key?{environment:'sandbox',keyId:config.serviceEnv.APPS_LICENSE_KEY_ID,publicKey:createPublicKey(key).export({type:'spki',format:'pem'})}:{environment:'sandbox',configured:false});});
 const limiter=rateLimit({windowMs:60000,limit:120,standardHeaders:'draft-7',legacyHeaders:false});
 const routes=installAppSalesRoutes(app,{pool,env:config.serviceEnv,paypal,requireAdmin,adminOriginAllowed:v=>v===config.origin,customerOriginAllowed:v=>v===config.origin,limiter,adminPageTransform:html=>html.replace('<main>','<main><div class="notice"><strong>ISOLATED STAGING — PayPal sandbox only. No live song orders, app charges or posting jobs are served here.</strong></div>')});
 await routes.install();
 const assets=new Map([['/apps.css','css'],['/app-subscription-checkout.html','html'],['/app-subscription-checkout.js','js'],['/app-subscription-return.html','html']]);
 for(const [path,type] of assets)app.get(path,(_q,r)=>r.type(type).send(readFileSync(new URL('../public'+path,import.meta.url),'utf8')));
 app.get(['/','/apps.html','/property-maintenance-manager.html'],(_q,r)=>r.type('html').send('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Apps by Bill test service</title><body><h1>Apps by Bill test service</h1><p>This is isolated PayPal sandbox testing. Live purchasing is closed.</p><p>Return to your Mac app to check activation. Returning from checkout does not confirm payment.</p></body></html>'));
 app.use((_q,r)=>r.status(404).json({error:'This route is not part of app-sales staging.'}));
 app.use((_error,_q,r,_next)=>r.status(503).json({error:'The staging request could not complete. No live song service was changed.'}));
 return {app,sales:routes.service,config};
}
