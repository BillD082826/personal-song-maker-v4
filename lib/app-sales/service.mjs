import {productionPreflight} from './production-preflight.mjs';
import {checkedApprovalUrl} from './payment-environment.mjs';
import {bindDatabaseEnvironment,assertAppDatabaseOwnership} from './database-environment.mjs';
import {releaseUrl,verifyReleaseArtifact} from './release-artifact.mjs';
import {randomUUID,randomBytes,createHash,createPublicKey,timingSafeEqual} from 'node:crypto';
import {APP_SALES_SCHEMA} from './schema.mjs';import {PRODUCTS,selectedPlan,validatePayPalPlan,moneyCents} from './catalog.mjs';import {issueLicense,issueComplimentaryLicense} from './issue-license.mjs';
const fail=(message,status=400)=>Object.assign(Error(message),{status});const hash=value=>createHash('sha256').update(value).digest('hex');
const sameSecret=(secret,digest)=>typeof secret==='string'&&secret.length<=256&&typeof digest==='string'&&digest.length===64&&timingSafeEqual(Buffer.from(hash(secret),'hex'),Buffer.from(digest,'hex'));
const uid=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
export class AppSales{
 constructor({pool,paypal,env=process.env,clock=()=>new Date(),verifyArtifact=verifyReleaseArtifact}){Object.assign(this,{pool,paypal,env:Object.freeze({...env}),clock,verifyArtifact});const u=new URL(env.APPS_CHECKOUT_ORIGIN||'https://lyribop.com');if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash)throw Error('Use a secure checkout origin without a path or credentials.');this.checkoutOrigin=u.origin;}
 async install(){await assertAppDatabaseOwnership(this.pool);await this.pool.query(APP_SALES_SCHEMA);await bindDatabaseEnvironment(this.pool,this.env.APPS_PAYPAL_ENVIRONMENT||'sandbox');this.databaseEnvironment=this.env.APPS_PAYPAL_ENVIRONMENT||'sandbox';}
 readiness(){
  const environment=this.env.APPS_PAYPAL_ENVIRONMENT||'sandbox',enabled=this.env.APP_SALES_ENABLED==='true';
  const paypalConfigured=!!(this.env.APPS_PAYPAL_CLIENT_ID&&this.env.APPS_PAYPAL_CLIENT_SECRET&&this.env.APPS_PAYPAL_WEBHOOK_ID);
  const signerConfigured=!!(this.env.APPS_LICENSE_PRIVATE_KEY&&this.env.APPS_LICENSE_KEY_ID);
  const providerMatches=!this.paypal.environment||this.paypal.environment===environment;
  const productionConfigured=environment==='live'&&this.databaseEnvironment==='live'&&providerMatches&&productionPreflight({...this.env,APPS_LIVE_CHECKOUT_ENABLED:'false'}).settingsPrepared;
  const liveProviderReady=enabled&&productionConfigured&&(this.env.APPS_LIVE_API_ENABLED==='true'||this.env.APPS_LIVE_CHECKOUT_ENABLED==='true');
  const liveSalesEnabled=liveProviderReady&&this.env.APPS_LIVE_CHECKOUT_ENABLED==='true';
  const productionDownloadsEnabled=productionConfigured&&this.env.APPS_PRODUCTION_DOWNLOADS_ENABLED==='true';
  return {enabled,environment,paypalConfigured,signerConfigured,liveSalesEnabled,liveProviderReady,productionDownloadsEnabled};
 }
 requireReady({checkout=false}={}){const r=this.readiness();if(!r.enabled||!r.paypalConfigured||!r.signerConfigured||this.paypal.environment&&this.paypal.environment!==r.environment||!(r.environment==='sandbox'||(checkout?r.liveSalesEnabled:r.liveProviderReady)))throw fail('App subscription checkout is not configured for this payment environment.',503);}
 async overview(){const subscriptions=(await this.pool.query('SELECT id,plan_id,provider_id,status,payer_email,paid_until,created_at FROM app_sales_subscriptions ORDER BY created_at DESC LIMIT 200')).rows;const payments=(await this.pool.query('SELECT id,subscription_id,amount_cents,currency,status,paid_at FROM app_sales_payments ORDER BY paid_at DESC LIMIT 200')).rows;const licenses=(await this.pool.query('SELECT subscription_id,company_id,expires_at,updated_at FROM app_sales_licenses ORDER BY updated_at DESC LIMIT 200')).rows;const releases=(await this.pool.query('SELECT * FROM app_sales_releases ORDER BY build DESC LIMIT 100')).rows;const events=(await this.pool.query('SELECT id,event_type,state,note,created_at FROM app_sales_events ORDER BY created_at DESC LIMIT 100')).rows;const plans=(await this.pool.query('SELECT * FROM app_sales_plans ORDER BY id')).rows;const totals=(await this.pool.query("SELECT currency,status,COALESCE(SUM(amount_cents),0)::TEXT AS amount_cents,COUNT(*)::TEXT AS payment_count FROM app_sales_payments GROUP BY currency,status")).rows;const complimentary=(await this.pool.query('SELECT id,company_id,recipient,reason,created_at FROM app_sales_complimentary ORDER BY created_at DESC LIMIT 200')).rows;return {readiness:this.readiness(),products:PRODUCTS,plans,subscriptions,payments,licenses,complimentary,releases,events,totals};}
 async bindPlan(id,providerId){const plan=selectedPlan(id);if(typeof providerId!=='string'||!/^P-[A-Z0-9]{8,80}$/.test(providerId))throw fail('Enter a valid PayPal plan ID.');this.requireReady();const current=(await this.pool.query('SELECT provider_plan_id FROM app_sales_plans WHERE id=$1',[id])).rows[0];if(current?.provider_plan_id&&current.provider_plan_id!==providerId&&(await this.pool.query('SELECT id FROM app_sales_subscriptions WHERE plan_id=$1 LIMIT 1',[id])).rows.length)throw fail('This plan has subscriptions. Preserve its mapping and create a separately reviewed replacement plan.',409);const remote=await this.paypal.getPlan(providerId);validatePayPalPlan(remote,plan);await this.pool.query("UPDATE app_sales_plans SET provider_plan_id=$2,environment=$3,updated_at=NOW() WHERE id=$1",[id,providerId,this.readiness().environment]);await this.pool.query('INSERT INTO app_sales_audit(event) VALUES($1)',[this.readiness().environment+' PayPal plan linked: '+id]);return {saved:true};}
 async grantComplimentary({companyId,recipient,reason,confirmed}={}){
  this.requireReady();
  if(confirmed!==true||typeof companyId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(companyId)||typeof recipient!=='string'||!recipient.trim()||recipient.length>160||typeof reason!=='string'||!reason.trim()||reason.length>500)throw fail('Enter the company activation ID, recipient and reason, and confirm lifetime access without payment.');
  const client=await this.pool.connect();try{
   await client.query('BEGIN');
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['complimentary:'+companyId]);
   const paid=(await client.query("SELECT s.id FROM app_sales_subscriptions s JOIN app_sales_pairings p ON p.id=s.pairing_id WHERE p.company_id=$1 AND s.provider_id IS NOT NULL AND s.status NOT IN ('cancelled','expired') LIMIT 1",[companyId])).rows;
   if(paid.length)throw fail('This company has a PayPal subscription. Review and stop future billing before granting complimentary access.',409);
   let grant=(await client.query('SELECT * FROM app_sales_complimentary WHERE company_id=$1',[companyId])).rows[0];
   if(grant&&(grant.recipient!==recipient.trim()||grant.reason!==reason.trim()))throw fail('This company already has a complimentary license with different details. Review the existing record.',409);
   if(!grant){const id=randomUUID(),token=issueComplimentaryLicense({privateKey:this.env.APPS_LICENSE_PRIVATE_KEY,keyId:this.env.APPS_LICENSE_KEY_ID,companyId,licenseId:id,startsAt:this.clock().getTime()-60000});
    grant=(await client.query('INSERT INTO app_sales_complimentary(id,company_id,recipient,reason,token) VALUES($1,$2,$3,$4,$5) RETURNING *',[id,companyId,recipient.trim(),reason.trim(),token])).rows[0];
    await client.query('INSERT INTO app_sales_audit(event) VALUES($1)',[this.readiness().environment+' complimentary lifetime license granted: '+id+' company '+companyId]);
   }
   await client.query('COMMIT');return {id:grant.id,companyId:grant.company_id,license:grant.token,entitlement:'complimentary-lifetime',minimumBuild:38};
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }
 async createPairing(companyId){this.requireReady({checkout:true});if((await this.pool.query('SELECT id FROM app_sales_complimentary WHERE company_id=$1',[companyId])).rows.length)throw fail('This company already has complimentary lifetime access. No subscription purchase is needed.',409);if(typeof companyId!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(companyId))throw fail('Use the company activation ID shown in the app.');const id=randomUUID(),secret=randomBytes(32).toString('base64url');await this.pool.query('INSERT INTO app_sales_pairings(id,company_id,product_id,secret_hash,expires_at) VALUES($1,$2,$3,$4,$5)',[id,companyId,'pmm',hash(secret),new Date(this.clock().getTime()+86400000)]);return {pairingId:id,pairingSecret:secret,checkoutUrl:this.checkoutOrigin+'/app-subscription-checkout.html?request='+id,expiresIn:86400};}
 async checkoutInfo(id){this.requireReady({checkout:true});if(!uid(id))throw fail('Setup link not found.',404);const pair=(await this.pool.query('SELECT company_id,expires_at FROM app_sales_pairings WHERE id=$1',[id])).rows[0];if(!pair||new Date(pair.expires_at)<=this.clock())throw fail('Setup link expired. Start again from the app.',410);const rows=(await this.pool.query("SELECT id FROM app_sales_plans WHERE product_id='pmm' AND environment=$1 AND provider_plan_id IS NOT NULL",[this.readiness().environment])).rows;return {product:PRODUCTS[0].name,companyId:pair.company_id,environment:this.readiness().environment,plans:rows.map(row=>selectedPlan(row.id))};}
 async checkout(pairingId,planId){this.requireReady({checkout:true});if(!uid(pairingId))throw fail('Start checkout from the company app.');const plan=selectedPlan(planId),client=await this.pool.connect();try{await client.query('BEGIN');const pairing=(await client.query('SELECT * FROM app_sales_pairings WHERE id=$1 FOR UPDATE',[pairingId])).rows[0];if(!pairing||pairing.product_id!==plan.productId||new Date(pairing.expires_at)<=this.clock())throw fail('This setup link expired. Start again from the app.');let sub=(await client.query('SELECT * FROM app_sales_subscriptions WHERE pairing_id=$1',[pairingId])).rows[0];if(sub&&sub.plan_id!==planId)throw fail('This checkout already uses another plan. Start a new setup link.',409);const mapping=(await client.query('SELECT * FROM app_sales_plans WHERE id=$1',[planId])).rows[0];if(!mapping?.provider_plan_id||mapping.environment!==this.readiness().environment)throw fail('This app plan is not ready for checkout.',503);validatePayPalPlan(await this.paypal.getPlan(mapping.provider_plan_id),plan);if(!sub){sub={id:pairingId};await client.query('INSERT INTO app_sales_subscriptions(id,pairing_id,plan_id) VALUES($1,$2,$3)',[sub.id,pairingId,planId]);}
 let remote;if(sub.provider_id)remote=await this.paypal.getSubscription(sub.provider_id);else remote=await this.paypal.createSubscription({plan_id:mapping.provider_plan_id,custom_id:sub.id,quantity:'1',application_context:{brand_name:'Apps by Bill',user_action:'SUBSCRIBE_NOW',return_url:this.checkoutOrigin+'/app-subscription-return.html?request='+pairingId,cancel_url:this.checkoutOrigin+'/property-maintenance-manager.html#pricing'}},'appsub-'+sub.id);
 if(typeof remote.id!=='string'||!/^I-[A-Z0-9]+$/.test(remote.id))throw Error('Invalid PayPal subscription response.');const approve=remote.links?.find(l=>l.rel==='approve')?.href;try{checkedApprovalUrl(approve,this.readiness().environment);}catch{throw fail('This subscription is already approved or awaiting payment. Check activation in the app.',409);}await client.query('UPDATE app_sales_subscriptions SET provider_id=$2,updated_at=NOW() WHERE id=$1',[sub.id,remote.id]);await client.query('COMMIT');return {approvalUrl:approve,subscriptionId:sub.id};}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}
 async cancel(id,reason,confirmed){this.requireReady();if(!uid(id)||confirmed!==true||typeof reason!=='string'||!reason.trim()||reason.length>128)throw fail('Choose a subscription, enter a reason and confirm cancellation.');const sub=(await this.pool.query('SELECT * FROM app_sales_subscriptions WHERE id=$1',[id])).rows[0];if(!sub?.provider_id)throw fail('Subscription not found.',404);const remote=await this.paypal.getSubscription(sub.provider_id);if(remote.id!==sub.provider_id||remote.custom_id!==sub.id)throw fail('Subscription identity mismatch.');if(remote.status!=='CANCELLED'){await this.paypal.cancelSubscription(sub.provider_id,reason.trim());const checked=await this.paypal.getSubscription(sub.provider_id);if(checked.status!=='CANCELLED')throw fail('PayPal cancellation is not yet confirmed. Refresh before trying again.',409);}await this.pool.query("UPDATE app_sales_subscriptions SET status='cancelled',updated_at=NOW() WHERE id=$1",[id]);await this.pool.query('INSERT INTO app_sales_audit(event) VALUES($1)',[this.readiness().environment+' subscription cancellation confirmed: '+id]);return {cancelled:true,paidAccessPreserved:true};}
 async poll(id,secret){if(!uid(id))throw fail('Activation request not found.',404);const row=(await this.pool.query('SELECT p.secret_hash,s.status,l.token,l.expires_at FROM app_sales_pairings p LEFT JOIN app_sales_subscriptions s ON s.pairing_id=p.id LEFT JOIN app_sales_licenses l ON l.subscription_id=s.id WHERE p.id=$1',[id])).rows[0];if(!row||!sameSecret(secret,row.secret_hash))throw fail('Activation request not found.',404);return {status:row.status||'awaiting_checkout',...(row.token?{license:row.token,expiresAt:row.expires_at}:{})};}
 deliveryEnvironment(){
  const environment=this.readiness().environment;
  if(environment==='sandbox')return environment;
  if(environment!=='live'||!this.readiness().productionDownloadsEnabled)throw fail('Production installer delivery is not open for live sales.',503);
  return environment;
 }
 checkedReleaseUrl(value){
  const url=releaseUrl(value);
  if(this.readiness().environment==='live'&&!new URL(url).pathname.startsWith('/downloads/production/'))throw fail('Production installers must use the separate /downloads/production/ location.');
  return url;
 }
 issuerFingerprint(){return hash(createPublicKey(this.env.APPS_LICENSE_PRIVATE_KEY).export({type:'spki',format:'der'}));}
 productionReleaseMatches(release){return release.activation_verified&&release.issuer_key_id===this.env.APPS_LICENSE_KEY_ID&&release.issuer_public_sha256===this.issuerFingerprint();}
 async publishRelease(id,confirmed,activationConfirmed,issuerKeyId){
  const environment=this.deliveryEnvironment();
  if(!uid(id)||confirmed!==true)throw fail('Choose a release and confirm the signature and notarization checks.');
  if(environment==='live'&&(activationConfirmed!==true||issuerKeyId!==this.env.APPS_LICENSE_KEY_ID))throw fail('Confirm enforced production activation and the exact production issuer key ID.');
  const release=(await this.pool.query('SELECT * FROM app_sales_releases WHERE id=$1',[id])).rows[0];if(!release)throw fail('Release not found.',404);
  this.checkedReleaseUrl(release.download_url);
  if(release.published){if(environment==='live'&&!this.productionReleaseMatches(release))throw fail('Withdraw and review this production installer again.',409);return {published:true,alreadyPublished:true};}
  const proof=await this.verifyArtifact(release.download_url,release.sha256);
  const client=await this.pool.connect();try{
   await client.query('BEGIN');
   const current=(await client.query('SELECT * FROM app_sales_releases WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!current||current.sha256!==release.sha256||current.download_url!==release.download_url)throw fail('The release changed. Review it again.',409);
   await client.query('UPDATE app_sales_releases SET published=true,activation_verified=$2,issuer_key_id=$3,issuer_public_sha256=$4 WHERE id=$1',[id,environment==='live',environment==='live'?issuerKeyId:null,environment==='live'?this.issuerFingerprint():null]);
   await client.query('INSERT INTO app_sales_audit(event) VALUES($1)',[environment+' release download verified and approved: '+release.product_id+' build '+release.build]);await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  return {published:true,environment,bytes:proof.bytes};
 }
 async approveBootstrap(id,confirmed,activationConfirmed){
  const environment=this.deliveryEnvironment();
  if(!uid(id)||confirmed!==true||activationConfirmed!==true)throw fail('Confirm the release signature, notarization and enforced activation before approving a first-time download.');
  const release=(await this.pool.query('SELECT * FROM app_sales_releases WHERE id=$1',[id])).rows[0];
  if(!release?.published)throw fail('Approve the verified release download first.',409);
  this.checkedReleaseUrl(release.download_url);
  if(environment==='live'&&!this.productionReleaseMatches(release))throw fail('Review production activation and issuer before first-time delivery.',409);
  await this.verifyArtifact(release.download_url,release.sha256);
  const client=await this.pool.connect();try{
   await client.query('BEGIN');
   await client.query('SELECT id FROM app_sales_plans WHERE product_id=$1 ORDER BY id FOR UPDATE',[release.product_id]);
   const current=(await client.query('SELECT * FROM app_sales_releases WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!current?.published||current.sha256!==release.sha256||current.download_url!==release.download_url||current.activation_verified!==release.activation_verified||current.issuer_key_id!==release.issuer_key_id||current.issuer_public_sha256!==release.issuer_public_sha256)throw fail('The release changed or was withdrawn. Review it again.',409);
   await client.query('UPDATE app_sales_releases SET bootstrap_approved=false WHERE product_id=$1',[release.product_id]);
   await client.query('UPDATE app_sales_releases SET bootstrap_approved=true WHERE id=$1',[id]);
   await client.query('INSERT INTO app_sales_audit(event) VALUES($1)',[environment+' first-time download approved after activation enforcement review: '+release.product_id+' build '+release.build]);
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  return {approved:true,environment};
 }
 async bootstrap(productId){
  const environment=this.deliveryEnvironment();
  if(productId!=='pmm')throw fail('App download not found.',404);
  const release=(await this.pool.query('SELECT * FROM app_sales_releases WHERE product_id=$1 AND published=true AND bootstrap_approved=true ORDER BY build DESC LIMIT 1',[productId])).rows[0];
  if(!release)throw fail('The first-time installer is not available yet.',404);
  if(environment==='live'&&!this.productionReleaseMatches(release))throw fail('Production installer approval needs review.',503);
  return {productId,environment,activationRequired:true,version:release.version,build:release.build,url:this.checkedReleaseUrl(release.download_url),sha256:release.sha256};
 }
 async withdrawRelease(id,confirmed){
  if(!uid(id)||confirmed!==true)throw fail('Choose a release and confirm withdrawing it.');
  const changed=await this.pool.query('UPDATE app_sales_releases SET published=false,bootstrap_approved=false WHERE id=$1 RETURNING id',[id]);if(!changed.rows.length)throw fail('Release not found.',404);
  await this.pool.query('INSERT INTO app_sales_audit(event) VALUES($1)',['Release withdrawn from delivery: '+id]);return {published:false};
 }
 async download(id,secret){
  const environment=this.deliveryEnvironment();
  await this.poll(id,secret);
  // Paid customers retain reinstallation access after cancellation/expiry.
  // Downloading never issues a new license or extends its paid-through date.
  const entitlement=(await this.pool.query("SELECT p.product_id FROM app_sales_pairings p JOIN app_sales_subscriptions s ON s.pairing_id=p.id JOIN app_sales_licenses l ON l.subscription_id=s.id WHERE p.id=$1 AND EXISTS(SELECT 1 FROM app_sales_payments m WHERE m.subscription_id=s.id AND m.status='completed')",[id])).rows[0];
  if(!entitlement)throw fail('A verified paid company is required before downloading.',402);
  const release=(await this.pool.query('SELECT * FROM app_sales_releases WHERE product_id=$1 AND published=true ORDER BY build DESC LIMIT 1',[entitlement.product_id])).rows[0];
  if(!release)throw fail('No approved app download is available yet. Contact support.',404);
  if(environment==='live'&&!this.productionReleaseMatches(release))throw fail('Production installer approval needs review.',503);
  return {version:release.version,build:release.build,url:this.checkedReleaseUrl(release.download_url),sha256:release.sha256};
 }
 async release(input){if(input?.productId!=='pmm'||typeof input.version!=='string'||!/^\d+\.\d+\.\d+$/.test(input.version)||!Number.isSafeInteger(input.build)||input.build<1||!/^[a-f0-9]{64}$/.test(input.sha256||''))throw fail('Enter product, version, build and the full SHA-256 checksum.');const url=new URL(this.checkedReleaseUrl(input.url));await this.pool.query('INSERT INTO app_sales_releases(id,product_id,version,build,download_url,sha256) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),input.productId,input.version,input.build,url.href,input.sha256]);return {saved:true,published:false};}
 async webhook(headers,event){this.requireReady();if(!await this.paypal.verifyWebhook(headers,event))throw fail('Webhook signature could not be verified.',401);if(typeof event?.id!=='string'||event.id.length>160||typeof event.event_type!=='string')throw fail('Invalid webhook event.');const client=await this.pool.connect();try{await client.query('BEGIN');const claim=await client.query("INSERT INTO app_sales_events(id,event_type,state,note) VALUES($1,$2,'needs_review','Processing verified event') ON CONFLICT DO NOTHING RETURNING id",[event.id,event.event_type]);if(!claim.rows.length){await client.query('COMMIT');return {received:true,duplicate:true};}
 const resource=event.resource||{},providerId=event.event_type.startsWith('BILLING.SUBSCRIPTION.')?resource.id:resource.billing_agreement_id;
 const sub=typeof providerId==='string'?(await client.query('SELECT s.*,p.company_id,m.provider_plan_id FROM app_sales_subscriptions s JOIN app_sales_pairings p ON p.id=s.pairing_id JOIN app_sales_plans m ON m.id=s.plan_id WHERE s.provider_id=$1 FOR UPDATE OF s',[providerId])).rows[0]:null;
 let state=['PAYMENT.SALE.REFUNDED','PAYMENT.SALE.REVERSED'].includes(event.event_type)?'needs_review':'ignored',note=state==='needs_review'?'Verified refund or reversal; subscription could not be matched automatically':'Not an app subscription event';if(sub){const remote=await this.paypal.getSubscription(providerId);if(remote.id!==providerId||remote.custom_id!==sub.id||remote.plan_id!==sub.provider_plan_id||String(remote.quantity||'1')!=='1')throw fail('Subscription identity mismatch.');await client.query('UPDATE app_sales_subscriptions SET status=$2,payer_email=$3,updated_at=NOW() WHERE id=$1',[sub.id,String(remote.status||'unknown').toLowerCase(),remote.subscriber?.email_address||null]);state='processed';note='Subscription state refreshed; paid access unchanged';
 if(event.event_type==='PAYMENT.SALE.COMPLETED'){if(typeof resource.id!=='string'||!/^\w[\w-]{1,100}$/.test(resource.id))throw fail('Invalid payment reference.');const sale=await this.paypal.getSale(resource.id),plan=selectedPlan(sub.plan_id);if(sale.id!==resource.id||sale.billing_agreement_id!==providerId||sale.state!=='completed'||sale.amount?.currency!==plan.currency||moneyCents(sale.amount.total)!==plan.amountCents)throw fail('Payment does not match the purchased plan.');const paidAt=new Date(sale.create_time),last=remote.billing_info?.last_payment,until=new Date(remote.billing_info?.next_billing_time);const validDates=Number.isFinite(paidAt.getTime())&&Number.isFinite(until.getTime())&&until>paidAt&&until.getTime()-paidAt.getTime()<=(plan.interval==='YEAR'?367:32)*86400000;
 const matchingLast=last?.amount?.currency_code===plan.currency&&moneyCents(last.amount.value)===plan.amountCents&&Math.abs(new Date(last.time).getTime()-paidAt.getTime())<300000;
 await client.query("INSERT INTO app_sales_payments(id,subscription_id,amount_cents,currency,status,paid_at) VALUES($1,$2,$3,$4,'completed',$5) ON CONFLICT DO NOTHING",[sale.id,sub.id,plan.amountCents,plan.currency,paidAt]);
 if(!validDates||!matchingLast||until<=this.clock()){state='needs_review';note='Payment verified; current paid-through date could not be established safely';}else{const existing=sub.paid_until?new Date(sub.paid_until):null;const expires=existing&&existing>until?existing:until;const token=issueLicense({privateKey:this.env.APPS_LICENSE_PRIVATE_KEY,keyId:this.env.APPS_LICENSE_KEY_ID,companyId:sub.company_id,licenseId:sub.id,startsAt:this.clock().getTime()-60000,expiresAt:expires.getTime()});await client.query('UPDATE app_sales_subscriptions SET paid_until=$2 WHERE id=$1',[sub.id,expires]);await client.query('INSERT INTO app_sales_licenses(subscription_id,company_id,token,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT(subscription_id) DO UPDATE SET token=excluded.token,expires_at=excluded.expires_at,updated_at=NOW()',[sub.id,sub.company_id,token,expires]);note='Verified payment; signed license issued automatically';}}
 else if(['PAYMENT.SALE.REFUNDED','PAYMENT.SALE.REVERSED'].includes(event.event_type)){state='needs_review';note='Refund or reversal requires review; paid access has not been silently changed';}}
 await client.query('UPDATE app_sales_events SET state=$2,note=$3 WHERE id=$1',[event.id,state,note]);await client.query('COMMIT');return {received:true,state};}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}
}
