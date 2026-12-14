import {createPrivateKey, createPublicKey} from 'node:crypto';
import {appDatabaseOptions} from './database-config.mjs';

// Read-only diagnostics. Never return environment values or key material.
export function productionPreflight(env = process.env) {
 const checks = [];
 const check = (id, passed, message) => checks.push({id, passed: Boolean(passed), message});
 check('sales-closed', env.APPS_LIVE_CHECKOUT_ENABLED !== 'true', 'Keep new live checkout closed during production preparation.');
 let separateDatabase=false;try{appDatabaseOptions(env);separateDatabase=true;}catch{}
 check('separate-database', separateDatabase, 'Configure a separate app-sales PostgreSQL database; never use the song database.');
 check('separate-service', env.APP_SALES_STAGING_ONLY !== 'true', 'Use a production service separate from sandbox staging.');
 check('live-environment', env.APPS_PAYPAL_ENVIRONMENT === 'live', 'Dedicated app-payment settings must select PayPal live.');
 check('app-credentials', Boolean(env.APPS_PAYPAL_CLIENT_ID && env.APPS_PAYPAL_CLIENT_SECRET && env.APPS_PAYPAL_WEBHOOK_ID), 'Configure dedicated app-payment client credentials and webhook.');
 check('separate-credentials', Boolean(env.APPS_PAYPAL_CLIENT_ID && env.APPS_PAYPAL_CLIENT_SECRET) && env.APPS_PAYPAL_CLIENT_ID !== env.PAYPAL_CLIENT_ID && env.APPS_PAYPAL_CLIENT_SECRET !== env.PAYPAL_CLIENT_SECRET, 'App-payment credentials must differ from song-payment credentials.');
 check('checkout-origin', env.APPS_CHECKOUT_ORIGIN === 'https://lyribop.com', 'Use the reviewed production checkout origin.');
 let issuerValid = false;
 try {
  const key = createPrivateKey(env.APPS_LICENSE_PRIVATE_KEY);
  const publicKey = createPublicKey(key).export({type:'spki', format:'der'}).toString('base64');
  issuerValid = key.asymmetricKeyType === 'ed25519' && publicKey !== 'MCowBQYDK2VwAyEAUtikJ9qLp0CzF/Mge3/h789W6X9q/7FfNSLHA0c2gjQ=' && /^[A-Za-z0-9_-]{1,80}$/.test(env.APPS_LICENSE_KEY_ID || '') && env.APPS_LICENSE_KEY_ID !== 'apps-staging-20261208' && !env.APPS_LICENSE_SEED;
 } catch {}
 check('production-issuer', issuerValid, 'Use a separate production Ed25519 issuer and key ID; never reuse the staging issuer.');
 return {salesEnabled: env.APP_SALES_ENABLED === 'true', settingsPrepared: checks.every(c => c.passed), launchReady: false, checks, remaining: ['Review and deploy tested production payment routing with a separate bound database.', 'Review production public trust and key recovery arrangements.', 'Sign, notarize and approve the production activation-enforced installer and enable reviewed delivery.', 'Complete an authorized controlled payment and obtain launch approval.']};
}
