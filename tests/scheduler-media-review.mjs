import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {withSchedulerMediaAccess,reviewSavedMedia} from '../lib/scheduler-media-review.mjs';
import {readFacebookPilotReview,reviewFacebookPlans} from '../lib/facebook-pilot-review.mjs';
import {readInstagramReview} from '../lib/instagram-scheduler-review.mjs';
import {readPinterestReview} from '../lib/pinterest-scheduler-review.mjs';
import {FacebookPilotApprovals} from '../lib/facebook-pilot-approvals.mjs';
import {InstagramApprovals} from '../lib/instagram-scheduler-approvals.mjs';
import {PinterestApprovals} from '../lib/pinterest-scheduler-approvals.mjs';

test('all platform readers fetch metadata separately and still validate every saved image',async()=>{
 const bytes=Buffer.from([137,80,78,71,13,10,26,10,1]);
 const hash=createHash('sha256').update(bytes).digest('hex');
 for(const [platform,read] of [['facebook',readFacebookPilotReview],['instagram',readInstagramReview],['pinterest',readPinterestReview]]){
  const plans=[1,2,3].map(i=>({id:'12345678-1234-4234-8234-12345678901'+i,platform,status:'planned',scheduled_at:'2026-12-11T14:00:00Z',snapshot:{platform,name:'Saved ad',caption:'Exact saved caption',image_sha256:hash,...(platform==='pinterest'?{pin_title:'Gift',destination:'https://lyribop.com/',pinterest_board:{id:'123',name:'Gifts',account:'lyribop'}}:{})}}));
  let imageReads=0;const calls=[];
  const db={query:async(sql,args)=>{
   calls.push(sql);
   if(sql.includes('to_regclass'))return {rows:[{ready:true,deliveries:true,approvals:true}]};
   if(sql.startsWith('SELECT paused'))return {rows:[{paused:false}]};
   if(sql.startsWith('SELECT p.id')){assert(!sql.includes('m.image'));assert(!sql.includes('JOIN ad_scheduler_media'));return {rows:plans};}
   if(sql.startsWith('SELECT image')){assert.deepEqual(args,[hash]);imageReads++;return {rows:[{image:imageReads===2?Buffer.from('corrupt'):bytes}]};}
   return {rows:[]};
  },release:()=>calls.push('release')};
  const result=await read({connect:async()=>db},new Date('2026-12-10T20:00:00Z'));
  assert.equal(imageReads,3);assert.equal(result.items.length,3);
  assert.equal(result.items[0].caption,'Exact saved caption');
  assert.equal(result.items[1].caption,null);
  assert.equal(result.items[1].can_approve,false);
  assert(plans.every(p=>!('image' in p)));
  assert(calls.includes('COMMIT'));assert.equal(calls.at(-1),'release');
  assert(!calls.some(q=>/CREATE|INSERT|UPDATE|DELETE|ALTER/.test(q)));
 }
});

test('media lane serializes callers, releases on failure, and gates every approval class',async()=>{
 let enter;const entered=new Promise(r=>{enter=r;});let release;const hold=new Promise(r=>{release=r;});
 const events=[];
 const first=withSchedulerMediaAccess(async()=>{events.push('review');enter();await hold;throw Error('read failed');});
 const rejected=assert.rejects(first,/read failed/);await entered;
 const jobs=[FacebookPilotApprovals,InstagramApprovals,PinterestApprovals].map(A=>{
  const a=new A({});a.transaction=async()=>{events.push(A.name);return {status:'approved'};};
  return a.approveBatch({confirm:true,posts:[{plan_id:'12345678-1234-4234-8234-123456789012',snapshot_sha256:'a'.repeat(64),scheduled_at:'2026-12-11T14:00:00Z'}]});
 });
 await new Promise(r=>setImmediate(r));assert.deepEqual(events,['review']);release();
 await Promise.all([rejected,...jobs]);assert.equal(events.length,4);
});

test('oversized review fails before loading media',async()=>{
 let reads=0;await assert.rejects(reviewSavedMedia({query:async()=>{reads++;}},Array(1001),()=>({items:[]})),/Review unavailable/);assert.equal(reads,0);
});

test('incremental review still blocks collections with a missing panel',async()=>{
 const media=new Map();const panels=[1,2,3,4].map(n=>{
  const b=Buffer.alloc(25);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(100,16);b.writeUInt32BE(100,20);b[24]=n;
  const hash=createHash('sha256').update(b).digest('hex');media.set(hash,b);return {image:'assets/images/panel-'+n+'.png',image_sha256:hash};
 });
 const snapshot={platform:'facebook',format:'story_collection',name:'Collection',caption:'Saved story',panels,...panels[0]};
 const plans=[{id:'12345678-1234-4234-8234-123456789012',platform:'facebook',status:'planned',scheduled_at:'2026-12-11T14:00:00Z',snapshot}];
 const db={query:async(sql,args)=>({rows:[{image:media.get(args[0])}]})};
 const read=()=>reviewSavedMedia(db,plans,reviewFacebookPlans,false,new Date('2026-12-10T20:00:00Z'),true);
 assert.equal((await read()).items[0].can_approve,true);
 media.delete(panels[3].image_sha256);
 const result=(await read()).items[0];assert.equal(result.can_approve,false);assert(result.reasons.some(r=>r.includes('story panels')));
});

test('large review keeps raw media bounded under a small heap',()=>{
 const helper=new URL('../lib/scheduler-media-review.mjs',import.meta.url).href;
 const source=`import assert from 'node:assert/strict';
 import {reviewSavedMedia} from ${JSON.stringify(helper)};
 const plans=Array.from({length:300},(_,id)=>({id,snapshot:{image_sha256:'x'}}));
 let peak=0,reads=0;
 const db={query:async()=>{global.gc();const image=Buffer.alloc(2*1024*1024);reads++;peak=Math.max(peak,process.memoryUsage().external);return {rows:[{image}]};}};
 const review=rows=>({items:rows.map(p=>({plan_id:p.id,valid:p.image.length===2*1024*1024}))});
 const result=await reviewSavedMedia(db,plans,review,false,new Date(),true);
 assert.equal(reads,300);assert.equal(result.items.length,300);assert(result.items.every(p=>p.valid));
 assert(peak<48*1024*1024,'Raw media was retained across plans: '+peak);`;
 const result=spawnSync(process.execPath,['--expose-gc','--max-old-space-size=64','--input-type=module','-e',source],{encoding:'utf8',timeout:30000});
 assert.equal(result.status,0,result.stderr||result.error?.message);
});
