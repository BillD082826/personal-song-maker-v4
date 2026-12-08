export const REVIEW_PERMISSION_SCHEMA=`CREATE TABLE IF NOT EXISTS review_publication_permission_events(id BIGSERIAL PRIMARY KEY,review_id INTEGER NOT NULL,note TEXT NOT NULL CHECK(length(note) BETWEEN 10 AND 1000),recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`;
export async function recordReviewPermission(pool,{id,note,confirm}){
 if(confirm!==true||!Number.isSafeInteger(id)||id<1||typeof note!=='string'||note.trim().length<10||note.trim().length>1000)throw Error('Confirm customer permission and explain when and how it was given (10–1000 characters).');
 const db=await pool.connect();try{await db.query('BEGIN');const review=(await db.query('SELECT id,publication_consent_at FROM reviews WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!review){await db.query('ROLLBACK');return null;}if(review.publication_consent_at){await db.query('COMMIT');return {changed:false};}
 await db.query('INSERT INTO review_publication_permission_events(review_id,note) VALUES($1,$2)',[id,note.trim()]);await db.query('UPDATE reviews SET publication_consent_at=NOW() WHERE id=$1',[id]);await db.query('COMMIT');return {changed:true};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
export function installReviewPermission(app,{pool,requireAdmin,originAllowed}){
 app.post('/api/admin/reviews/:id/permission',requireAdmin,async(req,res)=>{
  res.setHeader('Cache-Control','no-store');if(!originAllowed(req.headers.origin))return res.status(403).json({error:'Open Admin on LyriBop.'});if(!pool)return res.status(503).json({error:'Reviews are temporarily unavailable.'});
  const id=Number(req.params.id),note=req.body?.note;if(!/^[1-9][0-9]{0,14}$/.test(req.params.id)||req.body?.confirm!==true||typeof note!=='string'||note.trim().length<10||note.trim().length>1000)return res.status(400).json({error:'Confirm permission and record when and how the customer agreed (10–1000 characters).'});
  try{const result=await recordReviewPermission(pool,{id,note,confirm:true});if(!result)return res.status(404).json({error:'Review not found.'});res.json({ok:true,...result});}catch{res.status(503).json({error:'Permission could not be saved. Refresh before trying again.'});}
 });
}
