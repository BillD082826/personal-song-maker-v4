// Existing customer flow: honor the store switch and preserve referral links.
(() => {
 const previews=[...document.querySelectorAll('a.btn[href="/order.html"]')],status=document.getElementById('store-status'),spanish=document.documentElement.lang==='es';
 const referral=new URLSearchParams(location.search).get('ref');if(referral)for(const a of previews)a.href='/order.html?ref='+encodeURIComponent(referral);
 fetch('/api/store-settings').then(r=>{if(!r.ok)throw Error();return r.json();}).then(s=>{
  if(s.orderingOpen===false){for(const a of previews){a.removeAttribute('href');a.setAttribute('aria-disabled','true');a.style.opacity='.5';}if(status)status.textContent=spanish?'Los pedidos están temporalmente en pausa. Vuelve a consultar más tarde.':'Ordering is temporarily paused. Please check back soon.';}
  else if(s.announcementEnabled&&s.announcementMessage&&status)status.textContent=s.announcementMessage;
  if(status)status.hidden=!status.textContent;
 }).catch(()=>{});
})();
