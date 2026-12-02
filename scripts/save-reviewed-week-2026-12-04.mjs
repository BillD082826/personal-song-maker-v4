// Save the reviewed batch as drafts only. No approval, enablement or publication.
import {deliverySnapshotHash} from '../lib/ad-delivery-records.mjs';
import pg from 'pg';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {createHash,randomUUID} from 'node:crypto';
import {loadSchedulerCatalog,validatePlan} from '../lib/ad-scheduler.mjs';import {validatePanel,validateCollection} from '../lib/story-collections.mjs';import {validateVideo} from '../lib/scheduled-videos.mjs';import {preparedInstagramMedia} from '../lib/instagram-scheduler-media.mjs';import {pinterestSchedulerBoards} from '../lib/pinterest-scheduler-boards.mjs';import {protectDatabasePool} from '../lib/database-pool-safety.mjs';
const flag=process.argv[2];if(process.argv.length!==3||!['--check','--save-drafts'].includes(flag))throw Error('Choose --check or --save-drafts.');
const batch=JSON.parse(await readFile(new URL('./reviewed-week-2026-12-04.json',import.meta.url),'utf8')),root=resolve('marketing/advertising-dashboard'),publicRoot=resolve('public'),sha=x=>createHash('sha256').update(x).digest('hex'),now=new Date();
const pool=protectDatabasePool(new pg.Pool({connectionString:process.env.DATABASE_URL}));
try{
 if(batch.posts.length!==63||new Set(batch.posts.map(p=>p.platform+':'+p.scheduled_at_utc)).size!==63)throw Error('Batch shape changed.');
 const catalog=await loadSchedulerCatalog(root),boards=await pinterestSchedulerBoards({pool,publicBase:'https://personal-song-maker-v5-test.onrender.com'})(),board=boards.boards.find(b=>b.id==='1138144205771307778');if(!board)throw Error('Reviewed board unavailable.');
 const media=new Map(),snapshots=new Map(),prepared=[];
 async function read(path){if(!Object.hasOwn(batch.media,path))throw Error('Unreviewed media.');const file=resolve(root,path);if(!file.startsWith(root+'/assets/')||path.split('/').includes('..'))throw Error('Unsafe media path.');const bytes=await readFile(file),digest=sha(bytes),expected=batch.media[path];if(digest!==expected.sha256||bytes.length!==expected.bytes)throw Error('Reviewed media changed: '+path);media.set(digest,{path,file,bytes:bytes.length});return {bytes,digest};}
 for(const post of batch.posts){
  const plan=validatePlan({platform:post.platform,ad_id:post.ad_id,format:post.format,caption:post.caption,pin_title:post.pin_title,destination:post.destination,slots:[{day:post.day,time:post.time_eastern}]},catalog,now),ad=plan.ad;
  if(ad.caption!==post.caption||ad.format!==post.format||plan.slots[0].instant!==new Date(post.scheduled_at_utc).toISOString())throw Error('Reviewed caption, format or time changed.');
  const paths=ad.format==='video'?[ad.video]:ad.images||[ad.image];if(JSON.stringify(paths)!==JSON.stringify(post.media.map(p=>p.replace(/^media\//,''))))throw Error('Reviewed media paths changed.');
  const key=[ad.platform,ad.format,ad.id].join(':');let snapshot=snapshots.get(key);
  if(!snapshot){
   snapshot={ad_id:ad.id,name:ad.name,platform:ad.platform,caption:plan.caption,pin_title:plan.title,destination:plan.destination,time_zone:'America/New_York'};
   if(ad.platform==='pinterest')snapshot.pinterest_board={id:board.id,name:board.name,account:'lyribop'};
   if(ad.format==='video'){
    const {bytes,digest}=await read(ad.video);Object.assign(snapshot,{format:'video',video:ad.video,video_bytes:bytes.length,video_sha256:digest,image_sha256:digest});
    if(ad.platform==='instagram'){if(ad.prepared_video?.sha256!==digest||ad.prepared_video.bytes!==bytes.length)throw Error('Instagram video preparation changed.');snapshot.publishing_media={format:'mp4',sha256:digest,path:`/social-scheduler-video/${digest}.mp4`};}if(ad.platform==='pinterest')snapshot.video_cover_time=1;validateVideo(snapshot,bytes);
   }else{
    const images=[];for(const path of paths){const {bytes,digest}=await read(path);if(bytes.length>12*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid reviewed PNG.');const image={image:path,image_sha256:digest};if(ad.format==='story_collection')validatePanel(bytes,digest);if(ad.platform==='instagram'){image.publishing_media=await preparedInstagramMedia(publicRoot,bytes);if(!image.publishing_media)throw Error('Instagram image is not prepared.');}images.push(image);}
    Object.assign(snapshot,images[0]);if(ad.format==='story_collection'){snapshot.format='story_collection';snapshot.panels=images;if(ad.platform==='pinterest')snapshot.pinterest_collection_text='caption_v1';validateCollection(snapshot);}
   }
   snapshots.set(key,snapshot);
  }
  prepared.push({platform:post.platform,day:post.day,time:post.time_eastern,at:plan.slots[0].instant,snapshot});
 }
 const db=await pool.connect();try{
  await db.query('BEGIN');await db.query("SELECT pg_advisory_xact_lock(hashtext('lyribop-dec4-10-draft-save-v1'))");
  const existing=(await db.query("SELECT id,platform,scheduled_at,snapshot FROM ad_scheduler_plans WHERE status='planned' AND local_day BETWEEN '2026-12-04' AND '2026-12-10' ORDER BY scheduled_at,platform")).rows;
  if(existing.length){if(existing.length!==63||existing.some(p=>!prepared.some(q=>q.platform===p.platform&&+new Date(p.scheduled_at)===+new Date(q.at)&&deliverySnapshotHash(q.snapshot)===deliverySnapshotHash(p.snapshot))))throw Error('Existing plans conflict; no drafts overwritten.');await db.query('ROLLBACK');console.log(JSON.stringify({status:'existing_drafts',count:63,posts_changed:0}));}
  else{
   const counts=(await db.query("SELECT platform,count(*)::int AS count FROM ad_scheduler_plans WHERE status='planned' AND scheduled_at>now() GROUP BY platform")).rows;if(counts.some(c=>c.count+21>42))throw Error('More than 42 outstanding plans for a platform.');
   if(flag==='--check'){await db.query('ROLLBACK');console.log(JSON.stringify({status:'ready',count:63,media:media.size,approval_added:0,posts_changed:0}));}
   else{
    for(const [digest,m] of media){const current=(await db.query('SELECT image FROM ad_scheduler_media WHERE sha256=$1',[digest])).rows[0]?.image;if(current){if(sha(current)!==digest)throw Error('Saved media needs review.');}else{const bytes=await readFile(m.file);if(sha(bytes)!==digest)throw Error('Media changed during preparation.');await db.query('INSERT INTO ad_scheduler_media(sha256,image) VALUES($1,$2) ON CONFLICT DO NOTHING',[digest,bytes]);}}
    for(const p of prepared)await db.query('INSERT INTO ad_scheduler_plans(id,platform,scheduled_at,local_day,local_time,snapshot,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),p.platform,p.at,p.day,p.time,JSON.stringify(p.snapshot),now.toISOString()]);
    await db.query('COMMIT');console.log(JSON.stringify({status:'drafts_saved',count:63,approval_added:0,posts_sent:0}));
   }
  }
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}catch(e){console.error('Reviewed week not saved: '+e.message);process.exitCode=1;}finally{await pool.end();}
