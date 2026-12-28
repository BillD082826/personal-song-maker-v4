import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {validateDelivery} from '../lib/ad-delivery-records.mjs';
import {runScheduledInstagramDelivery,checkPublicInstagramArtwork,InstagramDeliveryRecords} from '../lib/instagram-scheduled-delivery.mjs';
const ACCOUNT='17841431950776323',image=Buffer.from([137,80,78,71,13,10,26,10,1]);
function fixture(){
 const plan={id:'12345678-1234-4234-8234-123456789012',platform:'instagram',scheduled_at:'2026-11-06T15:00:00Z',snapshot:{platform:'instagram',caption:'Your story in a song',image_sha256:createHash('sha256').update(image).digest('hex')}};
 const approval={approved:true,plan_id:plan.id,platform:'instagram',destination:ACCOUNT,scheduled_at:plan.scheduled_at,snapshot_sha256:validateDelivery(plan,image,ACCOUNT)};
 const calls=[],states=[];let claimed=false;
 const graph={create:async spec=>{calls.push('create');assert.equal(spec.caption,plan.snapshot.caption);return {id:'11'};},status:async()=>({status_code:'FINISHED'}),publish:async(account,id)=>{calls.push('publish');assert.equal(account,ACCOUNT);assert.equal(id,'11');return {id:'22'};},verify:async()=>({id:'22',owner:{id:ACCOUNT},username:'lyribop',caption:plan.snapshot.caption,media_type:'IMAGE',permalink:'https://www.instagram.com/p/TEST/'})};
 const x={clock:()=>new Date('2026-11-06T15:00:10Z'),approval,pool:{query:async sql=>({rows:sql.includes('ad_scheduler_plans')?[plan]:[{image}]})},records:{reserve:async a=>{assert.equal(a.requireSavedApproval,true);assert.equal(a.requireWorkerEnabled,true);if(claimed)throw Error('duplicate');claimed=true;return {claim_id:plan.id};},rememberContainer:async(_p,_c,id)=>{assert.equal(id,'11');calls.push('remember');},advance:async a=>{assert.equal(a.requireSavedApproval,true);assert.equal(a.requireWorkerEnabled,true);states.push(a.to);}},connections:{withCheckedConnection:async(p,fn)=>{assert.equal(p,'instagram');return fn({token:'private',accountId:ACCOUNT});}},readArtwork:async()=>({bytes:Buffer.from('jpeg'),url:'https://personal-song-maker-v5-test.onrender.com/social-scheduler/'+'a'.repeat(64)+'.jpg'}),checkPublic:async()=>{},graphFactory:()=>graph,wait:async()=>{}};
 return {x,plan,graph,calls,states};
}
test('Instagram scheduled delivery creates and publishes once, remembers IDs, verifies exact account/caption and refuses duplicate',async()=>{const f=fixture();assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert.deepEqual(f.calls,['create','remember','publish']);assert.deepEqual(f.states,['creating','container_ready','publishing','verifying','verified']);await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.filter(x=>x==='publish').length,1);});
test('unapproved, wrong destination, changed caption/time and unavailable public artwork refuse all provider writes',async()=>{for(const change of [f=>f.x.approval.approved=false,f=>f.x.approval.destination='wrong',f=>f.plan.snapshot.caption='changed',f=>f.x.approval.scheduled_at='2026-11-06T16:00:00Z',f=>f.x.checkPublic=async()=>{throw Error('changed JPEG');}]){const f=fixture();change(f);await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.length,0);}});
test('unfinished container stops within five reads, keeps its ID and never publishes',async()=>{const f=fixture();let reads=0;f.graph.status=async()=>{reads++;return {status_code:'IN_PROGRESS'};};await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(reads,5);assert.deepEqual(f.calls,['create','remember']);assert.equal(f.states.at(-1),'needs_review');await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(reads,5);});
test('uncertain publication and wrong ownership/caption/link preserve permanent claim without retry',async()=>{for(const mode of ['uncertain','owner','caption','link']){const f=fixture();if(mode==='uncertain')f.graph.publish=async()=>{f.calls.push('publish');throw Error('timeout');};else {const original=f.graph.verify;f.graph.verify=async()=>{const p=await original();if(mode==='owner')p.owner.id='wrong';if(mode==='caption')p.caption='wrong';if(mode==='link')p.permalink='https://evil.example/p/TEST/';return p;};}await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.states.at(-1),'needs_review');await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.filter(x=>x==='publish').length,1);}});
test('pause or revocation at publishing blocks the final provider write',async()=>{const f=fixture();const original=f.x.records.advance;f.x.records.advance=async a=>{if(a.to==='publishing')throw Error('revoked');await original(a);};await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.includes('publish'),false);});
function lostResponse(f){
 const now=new Date('2026-11-06T15:00:10Z');f.x.clock=()=>now;
 f.graph.publish=async()=>{f.calls.push('publish');throw Error('response lost');};
 let reads=0;f.graph.status=async()=>({status_code:++reads===1?'FINISHED':'PUBLISHED'});
 f.graph.recent=async account=>{assert.equal(account,ACCOUNT);f.calls.push('recent');return {data:[{id:'22',owner:{id:ACCOUNT},username:'lyribop',caption:f.plan.snapshot.caption,media_type:'IMAGE',timestamp:now.toISOString()}]};};
 return f;
}
test('lost publish response is recovered by read-only confirmation and never published twice',async()=>{
 const f=lostResponse(fixture());assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');
 assert.deepEqual(f.states,['creating','container_ready','publishing','verifying','verified']);assert.equal(f.calls.filter(c=>c==='recent').length,1);
 await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.filter(c=>c==='publish').length,1);
});
test('unconfirmed or ambiguous recovery keeps the claim and stops without another publish',async()=>{
 for(const mode of ['not_published','no_match','duplicate','owner','username','caption','type','stale','future','invalid_id','read_failed','verify_owner','verify_link','overfull']){
  const f=lostResponse(fixture()),recent=f.graph.recent;
  if(mode==='not_published'){let reads=0;f.graph.status=async()=>({status_code:++reads===1?'FINISHED':'IN_PROGRESS'});}
  f.graph.recent=async account=>{if(mode==='read_failed')throw Error('read failed');const list=await recent(account),p=list.data[0];
   if(mode==='no_match')list.data=[];if(mode==='duplicate')list.data.push({...p,id:'23'});
   if(mode==='owner')p.owner={id:'wrong'};if(mode==='username')p.username='wrong';if(mode==='caption')p.caption='wrong';if(mode==='type')p.media_type='VIDEO';
   if(mode==='stale')p.timestamp='2026-11-06T14:59:00Z';if(mode==='future')p.timestamp='2026-11-06T15:10:00Z';if(mode==='invalid_id')p.id='wrong';if(mode==='overfull')list.data=Array.from({length:100},(_,i)=>({...p,id:String(100+i),caption:'other'}));return list;};
  if(mode.startsWith('verify_')){const verify=f.graph.verify;f.graph.verify=async()=>{const p=await verify();if(mode==='verify_owner')p.owner={id:'wrong'};else p.permalink='https://evil.example/p/TEST/';return p;};}
  await assert.rejects(runScheduledInstagramDelivery(f.x),undefined,mode);assert.equal(f.states.at(-1),'needs_review',mode);await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.filter(c=>c==='publish').length,1,mode);
 }
});
test('reconciliation tolerates delayed read visibility and missing publish ID without retrying writes',async()=>{
 const f=lostResponse(fixture());f.graph.publish=async()=>{f.calls.push('publish');return {};};const recent=f.graph.recent;let count=0;f.graph.recent=async account=>++count===1?{data:[]}:recent(account);
 assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert.equal(count,2);assert.equal(f.calls.filter(c=>c==='publish').length,1);
});
test('reconciliation queries only the fixed account media with GET and bounded fields',async()=>{
 const {ScheduledInstagramGraph}=await import('../lib/instagram-scheduled-delivery.mjs');let calls=0;const graph=new ScheduledInstagramGraph('secret',async(url,options)=>{calls++;assert.equal(new URL(url).pathname,'/v26.0/'+ACCOUNT+'/media');assert.equal(new URL(url).searchParams.get('limit'),'100');assert.equal(options.method,'GET');assert.equal(options.body,undefined);return new Response(JSON.stringify({data:[]}));});await graph.recent(ACCOUNT);assert.equal(calls,1);
});
test('public JPEG check uses only fixed owned URL, no redirects, exact bytes and content type',async()=>{const bytes=Buffer.from('prepared JPEG'),url='https://personal-song-maker-v5-test.onrender.com/social-scheduler/'+'a'.repeat(64)+'.jpg';let calls=0;await checkPublicInstagramArtwork({bytes,url},async(u,o)=>{calls++;assert.equal(u,url);assert.equal(o.redirect,'error');return new Response(bytes,{headers:{'Content-Type':'image/jpeg'}});});assert.equal(calls,1);await assert.rejects(checkPublicInstagramArtwork({bytes,url:'https://evil.example/image.jpg'},async()=>{throw Error('must not fetch');}));for(const response of [new Response('changed',{headers:{'Content-Type':'image/jpeg'}}),new Response(bytes,{headers:{'Content-Type':'text/html'}})])await assert.rejects(checkPublicInstagramArtwork({bytes,url},async()=>response));});
test('Instagram uses its own saved approval and worker switches and saves known container ID conditionally',async()=>{const calls=[];const db={query:async sql=>{calls.push(sql);if(sql.includes('instagram_approvals'))return {rows:[{status:'approved',destination_id:ACCOUNT,snapshot_sha256:'a'.repeat(64),scheduled_at:'2026-11-06T15:00:00Z'}]};if(sql.includes('instagram_worker'))return {rows:[{enabled:true}]};return {rowCount:1};}};const records=new InstagramDeliveryRecords(db);await records.checkSavedApproval(db,'id','a'.repeat(64),'2026-11-06T15:00:00Z',ACCOUNT);await records.checkWorker(db);await records.rememberContainer('id','claim','11');assert(calls.every(x=>!x.includes('facebook')));assert(calls.at(-1).includes("state='creating' AND container_id IS NULL"));});

async function videoFixture(){
 const f=fixture(),{readFile}=await import('node:fs/promises'),{loadSchedulerCatalog}=await import('../lib/ad-scheduler.mjs');
 const ad=(await loadSchedulerCatalog()).find(a=>a.platform==='instagram'&&a.format==='video'&&a.id===2),bytes=await readFile('marketing/advertising-dashboard/'+ad.video),hash=createHash('sha256').update(bytes).digest('hex');
 f.plan.snapshot={platform:'instagram',format:'video',video:ad.video,video_bytes:bytes.length,video_sha256:hash,image_sha256:hash,caption:ad.caption,publishing_media:{format:'mp4',sha256:hash,path:`/social-scheduler-video/${hash}.mp4`}};
 f.x.pool.query=async sql=>({rows:sql.includes('ad_scheduler_plans')?[f.plan]:[{image:bytes}]});f.x.approval.snapshot_sha256=validateDelivery(f.plan,bytes,ACCOUNT);f.x.env={AD_SCHEDULER_INSTAGRAM_VIDEO_ENABLED:'true'};
 f.x.readArtwork=async()=>({bytes,url:'https://personal-song-maker-v5-test.onrender.com'+f.plan.snapshot.publishing_media.path,video:true});
 f.x.records.checkCreating=async()=>{f.calls.push('fresh');};
 f.graph.createReel=async(account,url,caption)=>{assert.equal(account,ACCOUNT);assert.equal(caption,f.plan.snapshot.caption);assert(url.endsWith(hash+'.mp4'));f.calls.push('reel');return {id:'11'};};
 f.graph.verify=async()=>({id:'22',owner:{id:ACCOUNT},username:'lyribop',caption:f.plan.snapshot.caption,media_type:'VIDEO',permalink:'https://www.instagram.com/reel/TEST/'});return f;
}
test('Instagram video defaults off before claim, public fetch or provider calls',async()=>{const f=await videoFixture();f.x.env={};f.x.readArtwork=()=>assert.fail('no public fetch');await assert.rejects(runScheduledInstagramDelivery(f.x),/separate test/);assert.equal(f.calls.length,0);});
test('a Reel with a lost publish response recovers only its exact VIDEO and verifies the Reel link',async()=>{const f=lostResponse(await videoFixture()),recent=f.graph.recent;f.graph.recent=async account=>{const list=await recent(account);list.data[0].media_type='VIDEO';return list;};assert.equal((await runScheduledInstagramDelivery(f.x)).permalink,'https://www.instagram.com/reel/TEST/');assert.equal(f.calls.filter(c=>c==='publish').length,1);});
test('Reel remembers container, freshly checks processing and publishes only once',async()=>{const f=await videoFixture();let count=0;f.graph.status=async()=>({status_code:++count===2?'FINISHED':'IN_PROGRESS'});assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert(f.calls.indexOf('remember')<f.calls.indexOf('publish'));assert.equal(f.calls.filter(x=>x==='fresh').length,3);await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.filter(x=>x==='publish').length,1);});
test('unfinished Reel never publishes and retains claim after five minute-spaced checks',async()=>{const f=await videoFixture();let count=0;f.graph.status=async()=>{count++;return {status_code:'IN_PROGRESS'};};await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(count,5);assert.equal(f.calls.includes('publish'),false);assert.equal(f.states.at(-1),'needs_review');});
test('Reel pause/revocation, disabled gate, mismatched owner and uncertain publish stop without repeat',async()=>{for(const mode of ['pause','gate','owner','uncertain']){const f=await videoFixture();if(mode==='pause')f.x.records.checkCreating=async()=>{throw Error('paused');};if(mode==='gate')f.graph.status=async()=>{f.x.env.AD_SCHEDULER_INSTAGRAM_VIDEO_ENABLED='false';return {status_code:'FINISHED'};};if(mode==='owner'){const original=f.graph.verify;f.graph.verify=async()=>({...await original(),owner:{id:'wrong'}});}if(mode==='uncertain')f.graph.publish=async()=>{f.calls.push('publish');throw Error('timeout');};await assert.rejects(runScheduledInstagramDelivery(f.x));await assert.rejects(runScheduledInstagramDelivery(f.x));assert(f.calls.filter(x=>x==='publish').length<=1);}});
test('public MP4 check requires exact owned hash path, MIME and bytes',async()=>{const f=await videoFixture(),art=await f.x.readArtwork();await checkPublicInstagramArtwork(art,async()=>new Response(art.bytes,{headers:{'Content-Type':'video/mp4'}}));await assert.rejects(checkPublicInstagramArtwork(art,async()=>new Response('changed',{headers:{'Content-Type':'video/mp4'}})));await assert.rejects(checkPublicInstagramArtwork({...art,url:'https://evil.example/video.mp4'},()=>assert.fail('no fetch')));});
test('Reel request uses video URL and share to feed, never image or carousel fields',async()=>{const {ScheduledInstagramGraph}=await import('../lib/instagram-scheduled-delivery.mjs');const graph=new ScheduledInstagramGraph('secret',async(url,options)=>{const body=options.body;assert.equal(body.get('media_type'),'REELS');assert.equal(body.get('share_to_feed'),'true');assert.equal(body.get('video_url'),'https://example.test/video.mp4');assert.equal(body.has('image_url'),false);assert.equal(body.has('children'),false);return new Response(JSON.stringify({id:'11'}));});await graph.createReel(ACCOUNT,'https://example.test/video.mp4','caption');});
test('Instagram draft review shows MP4 but blocks approval while video setup is off',async()=>{const f=await videoFixture(),{reviewInstagramPlans}=await import('../lib/instagram-scheduler-review.mjs');const image=(await f.x.pool.query('media')).rows[0].image;const result=reviewInstagramPlans([{...f.plan,image,status:'planned'}],false,new Date('2026-11-06T14:00:00Z'),true).items[0];assert.equal(result.format,'video');assert.equal(result.can_approve,false);assert(result.reasons.some(x=>x.includes('separate Instagram test')));});
test('public saved advertising MP4 serves exact ranges, refuses changed bytes and never returns customer or arbitrary files',async()=>{const f=await videoFixture(),{default:express}=await import('express'),{once}=await import('node:events'),{instagramPublicVideoRouter}=await import('../lib/instagram-public-video.mjs');const image=(await f.x.pool.query('media')).rows[0].image;let changed=false;const pool={query:async(sql,args)=>{assert(sql.includes("p.platform='instagram'"));return {rows:args[0]===f.plan.snapshot.video_sha256?[{snapshot:f.plan.snapshot,image:changed?Buffer.from('changed'):image}]:[]};}};const app=express();app.use('/social-scheduler-video',instagramPublicVideoRouter({pool,enabled:true}));const server=app.listen(0,'127.0.0.1');await once(server,'listening');const base='http://127.0.0.1:'+server.address().port,url=base+f.plan.snapshot.publishing_media.path;try{const r=await fetch(url,{headers:{Range:'bytes=0-31'}});assert.equal(r.status,206);assert.deepEqual(Buffer.from(await r.arrayBuffer()),image.subarray(0,32));assert.equal((await fetch(url,{headers:{Range:'bytes=-0'}})).status,416);assert.equal((await fetch(base+'/social-scheduler-video/customer.mp4')).status,404);assert.equal((await fetch(url.replace(f.plan.snapshot.video_sha256,'b'.repeat(64)))).status,404);changed=true;assert.equal((await fetch(url)).status,404);}finally{await new Promise(r=>server.close(r));}});
test('Instagram video plan stores platform-specific exact saved bytes and hash address in one transaction',async()=>{const {HostedScheduler}=await import('../lib/ad-scheduler.mjs');const rows=[],media=new Map(),db={query:async(sql,args)=>{if(sql.startsWith('INSERT INTO ad_scheduler_media'))media.set(args[0],args[1]);if(sql.startsWith('INSERT INTO ad_scheduler_plans'))rows.push({id:args[0],platform:args[1],scheduled_at:args[2],snapshot:JSON.parse(args[5])});return {rows:[],rowCount:1};},release(){}};const now=new Date('2026-11-21T12:00:00Z'),store=new HostedScheduler({query:async()=>({rows:[]}),connect:async()=>db},{clock:()=>now});await store.add({ad_id:6,platform:'instagram',format:'video',slots:[{day:'2026-11-21',time:'09:00'}]});assert.equal(rows.length,1);assert.equal(rows[0].platform,'instagram');assert(rows[0].snapshot.video.includes('/instagram/'));validateDelivery(rows[0],media.get(rows[0].snapshot.video_sha256),ACCOUNT);});
test('video approval gate refuses before touching media or inserting an approval',async()=>{const f=await videoFixture(),{InstagramApprovals}=await import('../lib/instagram-scheduler-approvals.mjs');const a=new InstagramApprovals({}, {clock:()=>new Date('2026-11-06T14:00:00Z'),env:{}});const db={query:async(sql)=>{if(sql.includes('ad_scheduler_settings'))return {rows:[{paused:false}]};if(sql.includes('ad_scheduler_plans'))return {rows:[{...f.plan,status:'planned'}]};assert.fail('must reject before reading media or saving approval');}};await assert.rejects(a.approveInTransaction(db,f.x.approval),/separate test/);});


function elapsedClock(f){
 let now=Date.parse('2026-11-06T15:00:10Z');const waits=[];
 f.x.clock=()=>new Date(now);f.x.wait=async ms=>{waits.push(ms);now+=ms;};
 return {waits,advance:ms=>{now+=ms;}};
}
test('successful publish followed by a failed verification read waits and verifies without publishing again',async()=>{
 const f=await videoFixture(),time=elapsedClock(f),verify=f.graph.verify;let reads=0;
 f.graph.verify=async()=>{if(++reads===1)throw Error('temporary read timeout');return verify();};
 assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert.equal(reads,2);
 assert.deepEqual(time.waits,[60000]);assert.equal(f.calls.filter(c=>c==='reel').length,1);assert.equal(f.calls.filter(c=>c==='publish').length,1);
 await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(f.calls.filter(c=>c==='publish').length,1);
});
test('temporarily absent verification fields recover but an explicit mismatched owner never retries',async()=>{
 const f=fixture(),time=elapsedClock(f),verify=f.graph.verify;let reads=0;
 f.graph.verify=async()=>++reads===1?{id:'22'}:verify();
 assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert.deepEqual(time.waits,[60000]);
 const bad=fixture(),badTime=elapsedClock(bad),original=bad.graph.verify;let badReads=0;
 bad.graph.verify=async()=>{badReads++;return {...await original(),owner:{id:'wrong'}};};
 await assert.rejects(runScheduledInstagramDelivery(bad.x));assert.equal(badReads,1);assert.deepEqual(badTime.waits,[]);assert.equal(bad.states.at(-1),'needs_review');
});
test('verification reads stop within the shared five-minute deadline and retain the remote ID stage',async()=>{
 const f=fixture(),time=elapsedClock(f);let reads=0;f.graph.verify=async()=>{reads++;throw Error('read unavailable');};
 await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(reads,5);assert.deepEqual(time.waits,[60000,60000,60000,60000]);
 assert.deepEqual(f.states,['creating','container_ready','publishing','verifying','needs_review']);assert.equal(f.calls.filter(c=>c==='publish').length,1);
 const late=fixture(),lateTime=elapsedClock(late),verify=late.graph.verify;
 late.graph.verify=async()=>{lateTime.advance(300001);return verify();};
 await assert.rejects(runScheduledInstagramDelivery(late.x));assert.equal(late.states.at(-1),'needs_review');assert.equal(late.calls.filter(c=>c==='publish').length,1);
});
test('a Reel taking more than ninety seconds to prepare still rechecks approval and publishes once',async()=>{
 const f=await videoFixture(),time=elapsedClock(f);let reads=0;
 f.graph.status=async()=>({status_code:++reads<3?'IN_PROGRESS':'FINISHED'});
 assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert.deepEqual(time.waits,[60000,60000]);
 assert.equal(reads,3);assert.equal(f.calls.filter(c=>c==='fresh').length,4);assert.equal(f.calls.filter(c=>c==='publish').length,1);
});
test('Reel processing timeout and revocation during a minute wait never publish',async()=>{
 for(const revoke of [false,true]){
  const f=await videoFixture(),time=elapsedClock(f);let reads=0;
  f.graph.status=async()=>{reads++;return {status_code:'IN_PROGRESS'};};
  if(revoke){const check=f.x.records.checkCreating;f.x.records.checkCreating=async()=>{if(time.waits.length)throw Error('revoked');return check();};}
  await assert.rejects(runScheduledInstagramDelivery(f.x));assert.equal(reads,revoke?1:5);
  assert(time.waits.every(ms=>ms===60000));assert.equal(f.calls.includes('publish'),false);assert.equal(f.states.at(-1),'needs_review');
 }
});
test('lost-response reconciliation and final verification share one deadline without another write',async()=>{
 const f=lostResponse(fixture()),time=elapsedClock(f),recent=f.graph.recent,verify=f.graph.verify;let lists=0,verifications=0;
 f.graph.recent=async account=>++lists<5?{data:[]}:recent(account);
 f.graph.verify=async()=>{verifications++;return verify();};
 assert.equal((await runScheduledInstagramDelivery(f.x)).status,'verified');assert.equal(lists,5);assert.equal(verifications,1);
 assert.deepEqual(time.waits,[60000,60000,60000,60000]);assert.equal(f.calls.filter(c=>c==='publish').length,1);
 const bad=lostResponse(fixture()),badTime=elapsedClock(bad);let statusReads=0;
 bad.graph.status=async()=>({status_code:++statusReads===1?'FINISHED':'ERROR'});
 await assert.rejects(runScheduledInstagramDelivery(bad.x));assert.equal(statusReads,2);assert.deepEqual(badTime.waits,[]);assert.equal(bad.calls.filter(c=>c==='publish').length,1);
});
