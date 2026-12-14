import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {productionPreflight} from '../lib/app-sales/production-preflight.mjs';

test('missing settings fail closed and diagnostics never disclose supplied secrets', () => {
 const env = {APPS_PAYPAL_CLIENT_SECRET:'private-fixture-secret', APPS_LICENSE_PRIVATE_KEY:'invalid-private-fixture'};
 const before = {...env};
 const report = productionPreflight(env);
 assert.equal(report.settingsPrepared, false);
 assert.equal(report.launchReady, false);
 assert(!JSON.stringify(report).includes('private-fixture'));
 assert.deepEqual(env, before);
});
test('prepared settings never imply launch approval; staging and song credentials are rejected', () => {
 const {privateKey} = generateKeyPairSync('ed25519');
 const env = {APPS_DATABASE_URL:'postgresql://fixture@database.example.invalid/apps_production',APPS_PAYPAL_ENVIRONMENT:'live', APPS_PAYPAL_CLIENT_ID:'app-id', APPS_PAYPAL_CLIENT_SECRET:'app-secret', APPS_PAYPAL_WEBHOOK_ID:'app-webhook', APPS_CHECKOUT_ORIGIN:'https://lyribop.com', APPS_LICENSE_KEY_ID:'production-fixture', APPS_LICENSE_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})};
 assert.equal(productionPreflight(env).settingsPrepared, true);
 assert.equal(productionPreflight(env).launchReady, false);
 for (const change of [{APPS_LIVE_CHECKOUT_ENABLED:'true'}, {APP_SALES_STAGING_ONLY:'true'}, {PAYPAL_CLIENT_ID:'app-id'}, {PAYPAL_CLIENT_SECRET:'app-secret'}, {APPS_LICENSE_KEY_ID:'apps-staging-20261208'}, {APPS_LICENSE_SEED:'staging-seed'}, {APPS_PAYPAL_ENVIRONMENT:'sandbox'}]) assert.equal(productionPreflight({...env,...change}).settingsPrepared, false);
});
