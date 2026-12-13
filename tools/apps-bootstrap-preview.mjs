// Disposable localhost preview; fictional release only, no database or PayPal.
import express from 'express';
import {readFileSync} from 'node:fs';
const app=express();app.use(express.json());
let approved=false;
const release={id:'00000000-0000-4000-8000-000000000001',product_id:'pmm',version:'0.1.0',build:999,download_url:'https://lyribop.com/downloads/FICTIONAL-PREVIEW.zip',sha256:'a'.repeat(64),published:true};
app.get('/admin/apps',(_q,r)=>r.type('html').send(readFileSync(new URL('../public/apps-admin.html',import.meta.url),'utf8').replace('<main>','<main><div class="notice">LOCAL PREVIEW — fictional data only. Nothing is published.</div>')));
app.get('/apps-admin.js',(_q,r)=>r.type('js').send(readFileSync(new URL('../public/apps-admin.js',import.meta.url),'utf8')));
app.get('/api/admin/apps/overview',(_q,r)=>r.json({readiness:{enabled:true,environment:'sandbox',paypalConfigured:false,signerConfigured:false},products:[],plans:[],subscriptions:[],payments:[],licenses:[],events:[],totals:[],releases:[{...release,bootstrap_approved:approved}]}));
app.post('/api/admin/apps/releases/bootstrap',(q,r)=>{if(q.body.confirmed!==true||q.body.activationConfirmed!==true)return r.status(400).json({error:'Both reviews required.'});approved=true;r.json({approved:true});});
app.use((_q,r)=>r.status(404).json({error:'Preview only'}));
app.listen(3088,'127.0.0.1',()=>console.log('Fictional Admin preview: http://127.0.0.1:3088/admin/apps'));
