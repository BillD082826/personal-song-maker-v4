// Bounded recovery for read-only provider checks. Never repeat a write.
export const temporaryReadFailure=d=>d?.kind==='network_error'||(d?.kind==='http_error'&&(d.http_status===429||d.http_status>=500));
export function safeReadFetch(fetchImpl=fetch,{wait=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 return async(url,options={})=>{
  const read=(!options.method||options.method.toUpperCase()==='GET')&&!options.body&&!String(url).includes('/oauth/');
  for(let attempt=0;;attempt++){
   let response;
   try{response=await fetchImpl(url,{...options,...(attempt&&options.signal?{signal:AbortSignal.timeout(15000)}:{})});}
   catch(error){if(!read||attempt===2||(options.signal?.aborted&&options.signal.reason?.name!=='TimeoutError'))throw error;await wait(1000*(attempt+1));continue;}
   if(!read||attempt===2||!(response.status===429||response.status>=500))return response;
   try{await response.body?.cancel();}catch{}
   await wait(1000*(attempt+1));
  }
 };
}
// Only fixed codes and numeric provider diagnostics may reach logs or Admin.
export function workerFailureCode(error,fallback='delivery_review'){
 const status=error?.diagnostic?.http_status;
 if(status===401||status===403)return 'connection_review';
 if(temporaryReadFailure(error?.diagnostic))return 'temporary_check_failed';
 if(/^FB_VIDEO_[A-Z_]+$/.test(error?.code||''))return error.code;
 return ['unfinished_delivery','missed_window','invalid_schedule','approval_review','media_check','connection_review','database_connection','delivery_review'].includes(error?.workerCode)?error.workerCode:fallback;
}
export function workerFailure(message,workerCode){return Object.assign(Error(message),{workerCode});}
const failureMessages=Object.freeze({
 unfinished_delivery:'A previous delivery needs checking before posting again.',
 missed_window:'A scheduled post missed its approved time. Review it before posting.',
 invalid_schedule:'The saved posting time needs review.',
 approval_review:'The saved approval needs review.',
 media_check:'The public image or video could not be confirmed.',
 connection_review:'The platform connection needs checking.',
 database_connection:'The database connection was interrupted. Review the saved delivery before restarting.',
 temporary_check_failed:'A platform check still failed after three attempts.',
 delivery_review:'Delivery could not be confirmed. Check the saved receipt before retrying.'
});
export const workerFailureMessage=code=>Object.hasOwn(failureMessages,code)?failureMessages[code]:/^FB_VIDEO_[A-Z_]+$/.test(code||'')?'Facebook video verification needs review.':'';
