// Fixed provider endpoints; never accept a caller-supplied API host.
export function paymentEnvironment(env = process.env) {
 const environment = env.APPS_PAYPAL_ENVIRONMENT || 'sandbox';
 if (!['sandbox', 'live'].includes(environment)) throw Error('Choose sandbox or live for app payments.');
 if (environment === 'live') {
  if (env.APP_SALES_STAGING_ONLY === 'true' || !(env.APPS_LIVE_API_ENABLED === 'true' || env.APPS_LIVE_CHECKOUT_ENABLED === 'true')) throw Error('Live app payments require a separate production service and explicit live configuration.');
  if (!env.APPS_PAYPAL_CLIENT_ID || !env.APPS_PAYPAL_CLIENT_SECRET || env.APPS_PAYPAL_CLIENT_ID === env.PAYPAL_CLIENT_ID || env.APPS_PAYPAL_CLIENT_SECRET === env.PAYPAL_CLIENT_SECRET) throw Error('Configure dedicated production app-payment credentials.');
 }
 return Object.freeze({environment, apiOrigin: environment === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com', approvalHost: environment === 'live' ? 'www.paypal.com' : 'www.sandbox.paypal.com'});
}

export function checkedApprovalUrl(value, environment) {
 if (!['sandbox', 'live'].includes(environment)) throw Error('Unknown payment environment.');
 let url;
 try { url = new URL(value); } catch { throw Error('Unexpected payment address.'); }
 const host = environment === 'live' ? 'www.paypal.com' : 'www.sandbox.paypal.com';
 if (url.protocol !== 'https:' || url.hostname !== host || url.username || url.password || url.port || url.hash) throw Error('Unexpected payment address.');
 return url.href;
}
