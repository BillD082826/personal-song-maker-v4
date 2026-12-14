import {generateKeyPairSync,createPublicKey,createHash,sign,verify} from 'node:crypto';
import {mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';

// Creates a new offline issuer. Never prints or returns private key material.
export function provisionProductionIssuer({privateDirectory,publicDirectory,keyId}) {
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(keyId||'')||keyId==='apps-staging-20261208')throw Error('Choose a new production issuer ID.');
 const privateDir=resolve(privateDirectory),publicDir=resolve(publicDirectory);
 if(privateDir===publicDir||privateDir.startsWith(publicDir+'/')||publicDir.startsWith(privateDir+'/'))throw Error('Keep private issuer storage separate from public release files.');
 if(existsSync(privateDir)||existsSync(publicDir))throw Error('Issuer output already exists. Existing keys must never be overwritten.');
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const message=Buffer.from('PMM production issuer offline verification');
 if(!verify(null,message,createPublicKey(privateKey),sign(null,message,privateKey)))throw Error('Issuer self-check failed.');
 const pem=publicKey.export({type:'spki',format:'pem'});
 const fingerprint=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 mkdirSync(privateDir,{mode:0o700});
 writeFileSync(privateDir+'/issuer-private.pem',privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600,flag:'wx'});
 mkdirSync(publicDir,{mode:0o755});
 const trust={version:1,enabled:true,environment:'production',checkoutOrigin:'https://lyribop.com',publicKeys:{[keyId]:pem}};
 writeFileSync(publicDir+'/public-trust.json',JSON.stringify(trust,null,2)+'\n',{flag:'wx'});
 const report={keyId,publicKeySha256:fingerprint,environment:'production',selfCheckPassed:true,hostConfigured:false,recoveryBackupConfirmed:false};
 writeFileSync(publicDir+'/issuer-status.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 return report;
}
