import {pinterestConfiguration,pinterestTokenContext,PinterestGraph,PIN_REVIEW_SCOPES} from './pinterest-connection.mjs';
import {openToken,sealToken} from './meta-connection.mjs';
const ACCOUNT='1138144274488601260',BOARD='1138144205771307778';
export async function refreshPinterestAuthorization({pool,env=process.env,confirm=false,fetchImpl=fetch,clock=()=>new Date()}){
 if(confirm!==true)throw Error('Confirm the existing Pinterest authorization refresh.');
 const c=pinterestConfiguration(env,'https://personal-song-maker-v5-test.onrender.com','production'),db=await pool.connect();let locked=false;
 try{
  locked=(await db.query("SELECT pg_try_advisory_lock(hashtext('lyribop-pinterest-authorization-refresh-v1')) AS locked")).rows[0]?.locked===true;if(!locked)throw Error();
  const row=(await db.query("SELECT * FROM ad_scheduler_pinterest_authorizations WHERE app_id=$1 AND account_id=$2 AND lower(username)='lyribop' AND environment='production' AND status='pending_review' ORDER BY created_at DESC LIMIT 1",[c.appId,ACCOUNT])).rows[0];
  if(!row||!Array.isArray(row.scopes)||row.scopes.length!==PIN_REVIEW_SCOPES.length||!PIN_REVIEW_SCOPES.every(s=>row.scopes.includes(s))||+new Date(row.refresh_expires_at)<=+clock())throw Error();
  const prior=JSON.parse(openToken(row.protected_tokens,c.key,pinterestTokenContext(row.id,c,ACCOUNT)));if(typeof prior.refresh_token!=='string'||!prior.refresh_token)throw Error();
  // Exactly one OAuth POST. No credential or token response is logged.
  const response=await fetchImpl('https://api.pinterest.com/v5/oauth/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(c.appId+':'+c.secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:prior.refresh_token,scope:row.scopes.join(',')}),redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error();const d=await response.json(),scopes=typeof d.scope==='string'?[...new Set(d.scope.split(/[ ,]+/).filter(Boolean))]:[];
  if(!d.access_token||typeof d.access_token!=='string'||d.token_type?.toLowerCase()!=='bearer'||!Number.isFinite(d.expires_in)||d.expires_in<=0||d.expires_in>31*86400||scopes.length!==row.scopes.length||!row.scopes.every(s=>scopes.includes(s)))throw Error();
  const refresh=d.refresh_token||prior.refresh_token;if(typeof refresh!=='string'||!refresh)throw Error();
  const refreshExpiry=d.refresh_token_expires_in?new Date(+clock()+d.refresh_token_expires_in*1000):new Date(row.refresh_expires_at);if(!Number.isFinite(+refreshExpiry)||+refreshExpiry<=+clock())throw Error();
  const graph=new PinterestGraph(fetchImpl,'production'),identity=await graph.identity(d.access_token,c);if(identity.id!==ACCOUNT)throw Error();
  const board=await graph.json('/boards/'+BOARD,{headers:{Authorization:'Bearer '+d.access_token}});if(board.id!==BOARD||board.owner?.username?.toLowerCase()!=='lyribop'||board.privacy!=='PUBLIC')throw Error();
  const expiry=new Date(+clock()+d.expires_in*1000),box=sealToken(JSON.stringify({access_token:d.access_token,refresh_token:refresh}),c.key,pinterestTokenContext(row.id,c,ACCOUNT));
  const saved=await pool.query("UPDATE ad_scheduler_pinterest_authorizations SET protected_tokens=$2::jsonb,token_expires_at=$3,refresh_expires_at=$4 WHERE id=$1 AND protected_tokens=$5::jsonb AND status='pending_review' AND environment='production' RETURNING id",[row.id,JSON.stringify(box),expiry.toISOString(),refreshExpiry.toISOString(),JSON.stringify(row.protected_tokens)]);if(saved.rowCount!==1)throw Error();
  return {status:'refreshed',account_id:ACCOUNT,board_id:BOARD,token_expires_at:expiry.toISOString(),refresh_expires_at:refreshExpiry.toISOString(),permissions_changed:0,posts_changed:0};
 }catch{throw Error('Pinterest renewal needs review. No new permission was granted and no post was sent.');}
 finally{let released=false;if(locked)try{await db.query("SELECT pg_advisory_unlock(hashtext('lyribop-pinterest-authorization-refresh-v1'))");}catch{db.release(true);released=true;}if(!released)db.release();}
}
