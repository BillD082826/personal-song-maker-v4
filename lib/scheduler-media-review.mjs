import {isCollection,readCollectionArtwork} from './story-collections.mjs';

// Reviews and approval batches share one media-heavy lane per server process.
// Acquire it before opening a database transaction, so waiting requests hold no clients.
let mediaLane=Promise.resolve();
export async function withSchedulerMediaAccess(task){
 const previous=mediaLane;
 let release;mediaLane=new Promise(resolve=>{release=resolve;});
 await previous;
 try{return await task();}finally{release();}
}

async function reviewOne(db,plan,review,paused,now,storage,prepare){
 const image=(await db.query('SELECT image FROM ad_scheduler_media WHERE sha256=$1',[plan.snapshot?.image_sha256])).rows[0]?.image;
 const item={...plan,image};
 if(prepare)try{await prepare(item,image);}catch{item.media_unavailable=true;}
 if(isCollection(item.snapshot))try{await readCollectionArtwork(db,item.snapshot);}catch{item.collection_unavailable=true;}
 // The projected review contains hashes and captions, never the raw media bytes.
 return review([item],paused,now,storage).items[0];
}

export async function reviewSavedMedia(db,plans,review,paused,now,storage,{prepare}={}){
 if(!Array.isArray(plans)||plans.length>1000)throw Error('Review unavailable.');
 const result=review([],paused,now,storage);
 for(const plan of plans)result.items.push(await reviewOne(db,plan,review,paused,now,storage,prepare));
 return result;
}
