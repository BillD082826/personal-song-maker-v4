import {createPrivateKey,sign} from 'node:crypto';
// Provider-side only. Never include this module or a private signing key in the app.
export function issueLicense({privateKey,keyId,companyId,licenseId,startsAt,expiresAt}){
 for(const value of [keyId,companyId,licenseId])if(typeof value!=='string'||!value.trim()||value.length>200)throw Error('Issuer, company and license IDs are required.');
 if(!Number.isSafeInteger(startsAt)||!Number.isSafeInteger(expiresAt)||startsAt>=expiresAt)throw Error('Use a valid activation and expiration period.');
 const key=createPrivateKey(privateKey);if(key.asymmetricKeyType!=='ed25519')throw Error('An Ed25519 issuer key is required.');
 const bytes=Buffer.from(JSON.stringify({version:1,product:'pmm',keyId,companyId,licenseId,startsAt,expiresAt}));
 return bytes.toString('base64url')+'.'+sign(null,bytes,key).toString('base64url');
}
// A distinct signed entitlement; a missing expiry on a paid license is never lifetime.
export function issueComplimentaryLicense({privateKey,keyId,companyId,licenseId,startsAt}){
 for(const value of [keyId,companyId,licenseId])if(typeof value!=='string'||!value.trim()||value.length>200)throw Error('Issuer, company and license IDs are required.');
 if(!Number.isSafeInteger(startsAt))throw Error('Use a valid activation time.');
 const key=createPrivateKey(privateKey);if(key.asymmetricKeyType!=='ed25519')throw Error('An Ed25519 issuer key is required.');
 const bytes=Buffer.from(JSON.stringify({version:1,product:'pmm',keyId,companyId,licenseId,startsAt,expiresAt:null,entitlement:'complimentary-lifetime'}));
 return bytes.toString('base64url')+'.'+sign(null,bytes,key).toString('base64url');
}
