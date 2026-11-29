export async function publicCustomerReviews(pool,{before=null}={}){
 const empty={reviews:[],nextCursor:null};if(!pool)return empty;
 if(before!==null&&!/^[1-9][0-9]{0,17}$/.test(before))throw Error('Invalid review cursor');
 const enabled=await pool.query("SELECT setting_value FROM store_settings WHERE setting_key='reviews_enabled'");if(enabled.rows[0]?.setting_value==='false')return empty;
 const limit=before===null?3:20;
 const result=await pool.query(`SELECT r.id,r.rating,r.review_text,r.display_name FROM reviews r JOIN orders o ON o.id=r.order_id WHERE r.approved=TRUE AND r.publication_consent_at IS NOT NULL AND o.is_test=FALSE AND ($1::bigint IS NULL OR r.id<$1) ORDER BY r.id DESC LIMIT $2`,[before,limit+1]);
 const rows=result.rows.slice(0,limit);
 return {reviews:rows.map(r=>({rating:r.rating,text:r.review_text,name:r.display_name||'Anonymous'})),nextCursor:result.rows.length>limit?String(rows.at(-1).id):null};
}
