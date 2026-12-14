import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentEnvironment, checkedApprovalUrl} from '../lib/app-sales/payment-environment.mjs';
import {appPayPal} from '../lib/app-sales/paypal.mjs';

const live = {APPS_PAYPAL_ENVIRONMENT:'live', APPS_LIVE_CHECKOUT_ENABLED:'true', APPS_PAYPAL_CLIENT_ID:'apps-live-fixture', APPS_PAYPAL_CLIENT_SECRET:'apps-secret-fixture'};
test('payment environment defaults to sandbox and live requires explicit independent configuration', () => {
 assert.equal(paymentEnvironment({}).environment, 'sandbox');
 assert.equal(paymentEnvironment(live).apiOrigin, 'https://api-m.paypal.com');
 assert.equal(paymentEnvironment({...live,APPS_LIVE_CHECKOUT_ENABLED:'false',APPS_LIVE_API_ENABLED:'true'}).environment,'live');
 for (const change of [{APPS_LIVE_CHECKOUT_ENABLED:undefined}, {APP_SALES_STAGING_ONLY:'true'}, {APPS_PAYPAL_ENVIRONMENT:'LIVE'}, {PAYPAL_CLIENT_ID:live.APPS_PAYPAL_CLIENT_ID}, {PAYPAL_CLIENT_SECRET:live.APPS_PAYPAL_CLIENT_SECRET}, {APPS_PAYPAL_CLIENT_SECRET:''}]) assert.throws(() => paymentEnvironment({...live,...change}));
});
test('approval addresses cannot cross environments or carry credentials or alternate ports', () => {
 for (const environment of ['sandbox','live']) {
  const host = environment === 'live' ? 'www.paypal.com' : 'www.sandbox.paypal.com';
  assert.equal(checkedApprovalUrl(`https://${host}/webapps/billing?ba_token=fixture`,environment), `https://${host}/webapps/billing?ba_token=fixture`);
  for (const url of [`http://${host}/`, `https://user:pass@${host}/`, `https://${host}:8443/`, `https://${host}.invalid/`, `https://${host}/#fragment`, 'https://attacker.invalid/', 'not a URL']) assert.throws(() => checkedApprovalUrl(url, environment));
 }
 assert.throws(() => checkedApprovalUrl('https://www.paypal.com/','sandbox'));
 assert.throws(() => checkedApprovalUrl('https://www.sandbox.paypal.com/','live'));
});
test('live transport uses dedicated credentials and refuses redirects on every provider request', async () => {
 const calls = [];
 const client = appPayPal({env:live, fetchImpl:async(url,options) => {
  calls.push({url,options});
  return Response.json(url.endsWith('/token') ? {access_token:'fixture-token',expires_in:3600} : {id:'P-FIXTURE'});
 }});
 await client.getPlan('P-FIXTURE');
 assert.equal(calls.length,2);
 assert(calls.every(c => c.url.startsWith('https://api-m.paypal.com/') && c.options.redirect === 'error'));
 assert.equal(calls[0].options.headers.Authorization,'Basic '+Buffer.from('apps-live-fixture:apps-secret-fixture').toString('base64'));
});
