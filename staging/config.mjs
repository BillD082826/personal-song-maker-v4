import {createPrivateKey,createHash} from 'node:crypto';
export class StagingConfigError extends Error{}
export function stagingConfig(env){
 const fail=message=>{throw new StagingConfigError(message);};
 if(env.APP_SALES_STAGING_ONLY!=='true')fail('Confirm this is the isolated app-sales staging service.');
 if(env.APPS_PRODUCTION_DOWNLOADS_ENABLED==='true')fail('Production downloads cannot be enabled on sandbox staging.');
 if(env.APPS_LIVE_API_ENABLED==='true')fail('Live payment API access cannot be enabled on sandbox staging.');
 if(env.APPS_LIVE_CHECKOUT_ENABLED==='true')fail('Live checkout cannot be enabled on sandbox staging.');
 if(env.DATABASE_URL)fail('Remove the song service DATABASE_URL. Use a separate APPS_DATABASE_URL for staging.');
 if(env.APPS_PAYPAL_ENVIRONMENT&&env.APPS_PAYPAL_ENVIRONMENT!=='sandbox')fail('This server accepts PayPal sandbox only.');
 let origin;try{origin=new URL(env.APPS_STAGING_ORIGIN);}catch{}
 if(!origin||origin.protocol!=='https:'||origin.username||origin.password||origin.port||origin.pathname!=='/'||origin.search||origin.hash||['lyribop.com','admin.lyribop.com','www.lyribop.com'].includes(origin.hostname))fail('Use a separate HTTPS staging origin, not a live LyriBop hostname.');
 if(env.APPS_CHECKOUT_ORIGIN&&env.APPS_CHECKOUT_ORIGIN!==origin.origin)fail('The checkout origin must match the isolated staging origin.');
 let database;try{database=new URL(env.APPS_DATABASE_URL);}catch{}
 if(!database||!['postgres:','postgresql:'].includes(database.protocol)||!database.hostname||database.pathname.length<2)fail('Set the separate staging PostgreSQL connection in APPS_DATABASE_URL.');
 if(typeof env.APPS_ADMIN_USER!=='string'||!/^[A-Za-z0-9._-]{3,80}$/.test(env.APPS_ADMIN_USER)||typeof env.APPS_ADMIN_PASSWORD!=='string'||env.APPS_ADMIN_PASSWORD.length<24||env.APPS_ADMIN_PASSWORD.length>256||/[\r\n]/.test(env.APPS_ADMIN_PASSWORD))fail('Set a staging admin name and a unique password of at least 24 characters in host secret settings.');
 let privateKey=env.APPS_LICENSE_PRIVATE_KEY;
 if(env.APPS_LICENSE_SEED){
  try{
   if(privateKey||typeof env.APPS_LICENSE_SEED!=='string'||!/^[A-Za-z0-9+/_=-]{32,256}$/.test(env.APPS_LICENSE_SEED))throw Error();
   const seed=createHash('sha256').update('apps-by-bill-staging-ed25519-v1\0').update(env.APPS_LICENSE_SEED).digest();
   privateKey=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),format:'der',type:'pkcs8'}).export({format:'pem',type:'pkcs8'});
  }catch{fail('Use one host-generated random staging signing secret of 32–256 characters, or a private key, never both.');}
 }
 if(privateKey||env.APPS_LICENSE_KEY_ID){
  try{if(!/^[A-Za-z0-9_-]{1,80}$/.test(env.APPS_LICENSE_KEY_ID||'')||createPrivateKey(privateKey).asymmetricKeyType!=='ed25519')throw Error();}catch{fail('Configure a matching Ed25519 staging issuer key and key ID, or leave both unset until provisioning.');}
 }
 if(env.APPS_TRUST_PROXY_HOPS&&!['0','1'].includes(env.APPS_TRUST_PROXY_HOPS))fail('Use zero proxy hops locally or one only behind the managed HTTPS proxy.');
 return {origin:origin.origin,databaseUrl:env.APPS_DATABASE_URL,adminUser:env.APPS_ADMIN_USER,adminPassword:env.APPS_ADMIN_PASSWORD,serviceEnv:{...env,APPS_LICENSE_PRIVATE_KEY:privateKey,APP_SALES_ENABLED:'true',APPS_PAYPAL_ENVIRONMENT:'sandbox',APPS_CHECKOUT_ORIGIN:origin.origin}};
}
