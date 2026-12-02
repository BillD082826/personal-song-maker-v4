import test from 'node:test';import assert from 'node:assert/strict';
import {weeklyEmailWindow,renderWeeklyMarketingReport,collectWeeklyMarketingReport,REPORT_RECIPIENT} from '../lib/weekly-marketing-report.mjs';
import {WeeklyMarketingEmail} from '../lib/weekly-marketing-email.mjs';
const model=()=>({start:'2026-11-23',end:'2026-11-29',collected_at:'2026-12-02T14:00:00Z',platforms:[{platform:'instagram',scheduled:3,verified:2,review:1}],exceptions:[{}],attention:['Review a missed post'],points:['Two posts verified'],next:['Review the schedule'],conversions:{preview_requests:5,paid_orders:1,complimentary_orders:0},instagram:{account:{followers:{status:'available',value:14},following:{status:'unavailable',value:null},follower_change:null}},top_ads:[]});
test('calendar is prior Monday–Sunday, 9am Eastern, including DST and Sunday UTC boundary',()=>{
 assert.deepEqual(weeklyEmailWindow(new Date('2026-12-02T14:00:00Z')),{start:'2026-11-23',end:'2026-11-29',due_at:'2026-11-30T14:00:00.000Z',next_at:'2026-12-07T14:00:00.000Z'});
 assert.equal(weeklyEmailWindow(new Date('2026-12-07T02:00:00Z')).next_at,'2026-12-07T14:00:00.000Z');
 assert.equal(weeklyEmailWindow(new Date('2027-03-15T12:00:00Z')).due_at,'2027-03-15T13:00:00.000Z');
 assert.equal(weeklyEmailWindow(new Date('2026-11-02T13:00:00Z')).due_at,'2026-11-02T14:00:00.000Z');
});
test('report escapes untrusted ad names, labels unavailable visits and baseline, does not invent a weekly audience trend',()=>{
 const m=model();m.points=['<img src=x onerror=bad>'];const {html,text,subject}=renderWeeklyMarketingReport(m,{test:true});assert(!html.includes('<img src=x'));assert(html.includes('&lt;img'));assert.match(html,/Not available — visitor tracking/);assert.match(html,/Baseline not available yet/);assert.match(html,/20.0%/);assert.match(text,/lifetime/);assert.match(subject,/Test/);assert(!text.includes('undefined'));assert.match(html,/lyribop@gmail.com/);assert.match(html,/<meta charset="utf-8">/);
});
function fixture({enabled=true,enabledAt='2026-11-20T14:00:00Z',now='2026-12-02T14:00:00Z',uncertain=false,reject=false}={}){
 const runs=new Map(),settings={enabled,enabled_at:enabledAt,recipient:REPORT_RECIPIENT};let lock=false,sends=0,reads=0,lastBody,clock=new Date(now);
 const query=async(sql,args=[])=>{
  if(sql.includes('pg_try_advisory_lock')){const got=!lock;if(got)lock=true;return {rows:[{locked:got}]};}
  if(sql.includes('pg_advisory_unlock')){lock=false;return {rows:[]};}
  if(sql.includes('to_regclass'))return {rows:[{relation:'settings'}]};
  if(sql.startsWith('SELECT enabled'))return {rows:[settings]};
  if(sql.startsWith('SELECT state FROM'))return {rows:runs.has(args[0]+args[1])?[runs.get(args[0]+args[1])]:[]};
  if(sql.startsWith('INSERT INTO ad_scheduler_weekly_email_runs')){const key=args[0]+args[1];if(!runs.has(key))runs.set(key,{state:'preparing'});return {rowCount:1};}
  if(sql.includes("SET state='sending'")){const r=runs.get(args[0]+args[1]);if(r?.state!=='preparing'||(!args[5]&&!settings.enabled))return {rowCount:0};r.state='sending';return {rowCount:1};}
  if(sql.includes('SET state=$4')){const r=runs.get(args[0]+args[1]);if(r)r.state=args[3];return {rowCount:1};}
  if(sql.startsWith('UPDATE ad_scheduler_weekly_email_settings')){settings.enabled=args[0];settings.enabled_at=args[1];return {rowCount:1};}
  return {rows:[],rowCount:1};
 };
 const pool={query,connect:async()=>({query,release(){}})};
 const options={env:{},clock:()=>clock,configured:()=>true,log:()=>{},collect:async({start,end})=>{reads++;return {...model(),start,end};},send:async(_url,o)=>{sends++;lastBody=JSON.parse(o.body);if(uncertain)throw Error('PRIVATE_PROVIDER');return new Response(JSON.stringify(reject?{error:'PRIVATE'}:{id:'confirmed-id'}),{status:reject?422:200});}};
 const worker=new WeeklyMarketingEmail(pool,options);
 return {worker,pool,options,runs,settings,clock:value=>clock=new Date(value),sends:()=>sends,reads:()=>reads,lastBody:()=>lastBody};
}
test('same report sends once across repeated ticks and a fresh worker, to only approved email',async()=>{
 const f=fixture();assert.equal((await f.worker.run()).state,'accepted');assert.equal((await f.worker.run()).already_recorded,true);assert.equal((await new WeeklyMarketingEmail(f.pool,f.options).run()).already_recorded,true);assert.equal(f.sends(),1);assert.deepEqual(f.lastBody().to,[REPORT_RECIPIENT]);assert.match(f.lastBody().subject,/2026-11-23 through 2026-11-29/);
});
test('uncertain email and rejected email never trigger an automatic second send',async()=>{for(const opts of [{uncertain:true},{reject:true}]){const f=fixture(opts);const first=await f.worker.run();assert.equal(first.state,opts.uncertain?'uncertain':'failed');await f.worker.run();assert.equal(f.sends(),1);}});
test('enabling midweek waits for the next Monday, then sends prior completed week once',async()=>{
 const f=fixture({enabledAt:'2026-12-02T14:00:00Z'});assert.equal((await f.worker.run()).state,'waiting');assert.equal(f.reads(),0);f.clock('2026-12-07T13:59:00Z');assert.equal((await f.worker.run()).state,'waiting');f.clock('2026-12-07T14:00:00Z');assert.equal((await f.worker.run()).state,'accepted');assert.match(f.lastBody().subject,/2026-11-30 through 2026-12-06/);
});
test('test mail requires confirmation, works while weekly off, and cannot accidentally activate it',async()=>{const f=fixture({enabled:false});await assert.rejects(f.worker.run({test:true}));assert.equal((await f.worker.run({test:true,confirm:true})).state,'accepted');assert.equal(f.settings.enabled,false);await f.worker.run({test:true,confirm:true});assert.equal(f.sends(),1);assert.equal((await f.worker.run()).state,'waiting');});
test('overlapping ticks coalesce and turning off during collection prevents sending',async()=>{
 const f=fixture();let release;f.worker.collect=()=>new Promise(r=>release=()=>r(model()));const a=f.worker.run(),b=f.worker.run();assert.equal(a,b);while(!release)await new Promise(r=>setImmediate(r));f.settings.enabled=false;release();assert.equal((await a).state,'not_claimed');assert.equal(f.sends(),0);
});
test('collector uses aggregates only, counts paid conversions and reports source/connection/queue gaps',async()=>{
 const seen=[];const pool={query:async(sql,args)=>{seen.push(sql);
 if(sql.includes('p.snapshot->>'))return {rows:[{platform:'facebook',status:'planned',name:'Ad',state:'verified',local_day:'2026-11-25'}]};
 if(sql.includes('campaign_attribution'))return {rows:[{source:null,preview_requests:5,paid_orders:1,complimentary_orders:0}]};
 if(sql.includes("'facebook' AS platform"))return {rows:[{platform:'facebook',enabled:false,last_tick:null}]};
 if(sql==='SELECT paused FROM ad_scheduler_settings WHERE id=1')return {rows:[{paused:false}]};
 return {rows:[]};}};
 const r=await collectWeeklyMarketingReport({pool,start:'2026-11-23',end:'2026-11-29',now:new Date('2026-12-02T14:00:00Z'),connection:{withCheckedConnection:async()=>{throw Error('PRIVATE');}}});
 assert.equal(r.conversions.preview_requests,5);assert.equal(r.conversions.paid_orders,1);assert.equal(r.website_visits.value,null);assert(r.attention.some(x=>x.includes('facebook: scheduler')));assert(r.attention.some(x=>x.includes('no approved posts')));assert(!JSON.stringify(r).includes('PRIVATE'));assert(!seen.some(sql=>/customer_name|delivery_token|customer_email/.test(sql)));
});

test('weekly email routes require Admin, matching origin and explicit confirmation',async()=>{
 const {default:express}=await import('express');const {once}=await import('node:events');const {schedulerRouter}=await import('../lib/ad-scheduler.mjs');let sends=0,changes=0;
 const app=express();app.use(express.json());app.use('/report',schedulerRouter({store:{},enabled:true,publicOrigin:'https://admin.lyribop.com',requireAdmin:(req,res,next)=>req.get('X-Test-Admin')==='yes'?next():res.sendStatus(401),weeklyEmail:{status:async()=>({recipient:REPORT_RECIPIENT,enabled:false}),setEnabled:async(enabled,{confirm})=>{assert.equal(enabled,true);assert.equal(confirm,true);changes++;return{};},run:async({test,confirm})=>{assert.equal(test,true);assert.equal(confirm,true);sends++;return {state:'accepted'};}}}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port+'/report',headers={'X-Test-Admin':'yes','X-LyriBop-Scheduler':'1','Content-Type':'application/json',Origin:'https://admin.lyribop.com'};
 try{
 assert.equal((await fetch(base+'/weekly-email-status')).status,401);assert.equal((await fetch(base+'/weekly-email-status',{headers})).status,200);
 assert.equal((await fetch(base+'/weekly-email-test',{method:'POST',headers:{...headers,Origin:'https://evil.test'},body:'{"confirm":true}'})).status,403);assert.equal(sends,0);
 assert.notEqual((await fetch(base+'/weekly-email-test',{method:'POST',headers,body:'{}'})).status,200);assert.equal(sends,0);
 assert.equal((await fetch(base+'/weekly-email-test',{method:'POST',headers,body:'{"confirm":true}'})).status,200);assert.equal(sends,1);
 assert.equal((await fetch(base+'/weekly-email-settings',{method:'POST',headers,body:'{"enabled":true,"confirm":true}'})).status,200);assert.equal(changes,1);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
