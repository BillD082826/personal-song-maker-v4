import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPrivateKey,createPublicKey,createHash} from 'node:crypto';
import {provisionProductionIssuer} from '../lib/app-sales/production-issuer.mjs';
test('offline issuer separates private key from distributable trust and refuses overwrite',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pmm-issuer-fixture-'));
 try{
  const options={privateDirectory:dir+'/private',publicDirectory:dir+'/public',keyId:'production-fixture'};
  const report=provisionProductionIssuer(options);
  const keyPath=options.privateDirectory+'/issuer-private.pem',before=readFileSync(keyPath);
  const publicTrust=JSON.parse(readFileSync(options.publicDirectory+'/public-trust.json'));
  assert.equal(publicTrust.environment,'production');assert.equal(publicTrust.enabled,true);
  const derived=createPublicKey(createPrivateKey(before)).export({type:'spki',format:'pem'});
  assert.equal(publicTrust.publicKeys[options.keyId],derived);
  assert.equal(report.publicKeySha256,createHash('sha256').update(createPublicKey(derived).export({type:'spki',format:'der'})).digest('hex'));
  assert.equal(statSync(options.privateDirectory).mode&0o777,0o700);assert.equal(statSync(keyPath).mode&0o777,0o600);
  assert(!JSON.stringify(report).includes('PRIVATE KEY'));assert(!JSON.stringify(publicTrust).includes('PRIVATE KEY'));
  assert.throws(()=>provisionProductionIssuer(options),/already exists/);assert.deepEqual(readFileSync(keyPath),before);
  assert.throws(()=>provisionProductionIssuer({...options,privateDirectory:dir+'/nested',publicDirectory:dir+'/nested/public'}),/separate/);
  assert.throws(()=>provisionProductionIssuer({...options,keyId:'apps-staging-20261208'}),/new production/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
