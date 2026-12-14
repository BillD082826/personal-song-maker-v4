import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const script=readFileSync(new URL('../public/app-subscription-checkout.js',import.meta.url),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function screen(environment,approvalUrl){
 const elements=new Map(),assigned=[];
 const element=()=>({textContent:'',hidden:true,children:[],append(...nodes){this.children.push(...nodes);}});
 const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
 const document={getElementById:get,createElement:element,querySelectorAll:()=>get('checkout-plans').children.flatMap(card=>card.children).filter(node=>node.onclick)};
 const location={href:'https://lyribop.com/app-subscription-checkout.html?request=11111111-1111-4111-8111-111111111111',assign:url=>assigned.push(url)};
 const fetch=async url=>({ok:true,json:async()=>url.startsWith('/api/apps/checkout-info/')?{environment,companyId:'fictional-company',product:'PMM',plans:[{id:'pmm-monthly',label:'Monthly',amountCents:3750,currency:'USD',interval:'MONTH'}]}:{approvalUrl}});
 runInNewContext(script,{document,location,fetch,URL,Intl});await settle();
 return {get,assigned,button:document.querySelectorAll()[0]};
}
test('checkout clearly distinguishes sandbox test funds from real recurring payment',async()=>{
 for(const environment of ['sandbox','live']){
  const host=environment==='live'?'www.paypal.com':'www.sandbox.paypal.com';
  const ui=await screen(environment,`https://${host}/webapps/billing?ba_token=fixture`);
  assert.match(ui.get('checkout-environment-note').textContent,environment==='live'?/real PayPal payments/:/sandbox test funds/);
  assert.equal(ui.button.textContent,environment==='live'?'Continue to PayPal':'Continue to PayPal sandbox');
  await ui.button.onclick();assert.equal(ui.assigned.length,1);
 }
});
test('checkout blocks cross-environment and credential-bearing approval addresses',async()=>{
 for(const url of ['https://www.sandbox.paypal.com/webapps/billing','https://user:pass@www.paypal.com/webapps/billing','https://www.paypal.com:8443/','https://www.paypal.com/#fragment']){
  const ui=await screen('live',url);await ui.button.onclick();
  assert.equal(ui.assigned.length,0);assert.equal(ui.button.disabled,false);
  assert.match(ui.get('checkout-status').textContent,/Unexpected payment address/);
 }
 const unknown=await screen('unknown','https://www.paypal.com/');
 assert.equal(unknown.button,undefined);assert.match(unknown.get('checkout-status').textContent,/Unknown payment environment/);
});
