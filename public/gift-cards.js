(function(root){
 const styles=[
  {id:'classic',name:'Original gift card',x:110,y:490,w:780,h:160,fill:'#eddbfa'},
  {id:'elegant',name:'Elegant keepsake',x:160,y:600,w:680,h:107,fill:'#ffffff'},
  {id:'celebration',name:'Cheerful music ticket',x:200,y:470,w:600,h:140,fill:'#e3c5f7'},
  {id:'simple',name:'Clean and simple',x:130,y:570,w:740,h:130,fill:'#ffffff'}
 ];
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function validate(batch){
  if(batch?.kind!=='free')throw Error('These cards are for free complete-song codes. Choose a free-song batch.');
  const codes=batch.codes;if(!Array.isArray(codes)||codes.length<1||codes.length>100||codes.some(c=>{try{return root.LyriBopOfferCode.normalize(c)!==c;}catch{return true;}})||new Set(codes).size!==codes.length)throw Error('Use a saved batch with 1–100 unique, complete LyriBop codes.');
  if(batch.expiresAt&&!Number.isFinite(+new Date(batch.expiresAt)))throw Error('The saved expiration is invalid.');
  if(batch.expiresAt&&+new Date(batch.expiresAt)<=Date.now())throw Error('This batch has expired.');
  return {...batch,codes:[...codes]};
 }
 function parseFile(text){
  if(typeof text!=='string'||text.length>100000)throw Error('Choose a LyriBop code-list text download.');
  const lines=text.replace(/\r/g,'').split('\n'),at=lines.indexOf('CODES');
  if(lines[0]!=='LyriBop Single-Use Offer Codes'||!lines.includes('Offer: One free complete song')||at<0)throw Error('Choose the free-song code-list download from Offer Codes. Percentage-off batches cannot use these cards.');
  const field=name=>lines.slice(0,at).find(s=>s.startsWith(name+': '))?.slice(name.length+2)||'';
  const expires=field('Expires');let expiresAt=null;
  if(expires!=='No expiration'){
   // Reuse the exact printed expiry as a display label. A locale date string is not a portable instant.
   if(!expires||expires.length>120)throw Error('The saved expiration is missing or invalid.');
  }
  const batch=validate({kind:'free',codes:lines.slice(at+1).map(x=>x.trim()).filter(Boolean),label:field('Batch label'),expiresAt,expiryLabel:expires==='No expiration'?'':expires});
  if(Number(field('Quantity'))!==batch.codes.length)throw Error('The code count does not match this saved batch.');
  return batch;
 }
 function expiryLabel(batch){return batch.expiryLabel|| (batch.expiresAt?new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'}).format(new Date(batch.expiresAt))+' Eastern':'');}
 function card(styleId,code,expiry='',base=''){
  const s=styles.find(x=>x.id===styleId);if(!s)throw Error('Choose an available card style.');
  const sample=code==='ADMIN CODE HERE',bg=s.id==='classic'?'#fffaf3':'#ffffff',top=({celebration:200,elegant:225,simple:265,classic:245})[s.id];
  const palette={classic:['#eee0fa','#9060c5'],elegant:['#fcf9ff','#a68b50'],celebration:['#ecd7fc','#8a36c4'],simple:['#f5f0fc','#8d69bc']}[s.id];
  const qr=root.LyriBopQR.svg(sample?'https://lyribop.com/':root.LyriBopOfferCode.link(code)).replace('<svg ', '<svg x="728" y="283" width="192" height="192" ');
  const text=(x,y,value,size,extra='')=>'<text x="'+x+'" y="'+y+'" font-family="Arial,sans-serif" font-size="'+size+'" fill="#30213d" '+extra+'>'+escape(value)+'</text>';
  return '<div class="lb-gift-card"><img src="'+escape(base+'/giveaway-cards/'+s.id+'.png')+'" alt="'+escape(s.name)+' giveaway card"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600" preserveAspectRatio="none" role="img" aria-label="'+escape(code)+'"><rect x="35" y="'+top+'" width="930" height="'+(580-top)+'" fill="'+bg+'"/>'+(s.id==='elegant'?'<rect x="22" y="22" width="956" height="556" fill="none" stroke="#6b477a" stroke-width="2"/>':'')+'<rect x="55" y="265" width="890" height="235" rx="22" fill="'+palette[0]+'" stroke="'+palette[1]+'" stroke-width="3"/>'+text(370,315,'YOUR FREE SONG CODE',22,'text-anchor="middle" font-weight="700" letter-spacing="2"')+'<text x="370" y="371" text-anchor="middle" font-family="Courier New,monospace" font-weight="700" font-size="'+(code.length>20?30:44)+'" fill="#311152">'+escape(code)+'</text>'+text(370,414,'Scan the QR or enter your code online.',22,'text-anchor="middle"')+(expiry?text(370,459,'Expires '+expiry,18,'text-anchor="middle"'):'')+qr+text(824,486,sample?'SAMPLE QR':'SCAN TO START',16,'text-anchor="middle" font-weight="700"')+text(500,537,'Create your preview, choose a song, then apply your code.',22,'text-anchor="middle"')+text(500,570,'LyriBop.com · One free complete song · One use per code',20,'text-anchor="middle"')+'</svg></div>';

 }
 const css='.lb-gift-card{position:relative;width:5in;height:3in;overflow:hidden;break-inside:avoid;box-sizing:border-box}.lb-gift-card>img,.lb-gift-card>svg{position:absolute;inset:0;width:100%;height:100%;display:block}.lb-gift-card>svg{pointer-events:none}@page{size:letter portrait;margin:0}@media print{html,body{margin:0!important;padding:0!important;width:8.5in}.controls{display:none!important}.sheet{margin:0!important;box-shadow:none!important;break-after:page;padding:1in 1.75in!important;width:8.5in;height:11in;box-sizing:border-box}.sheet:last-child{break-after:auto}.lb-gift-card{print-color-adjust:exact;-webkit-print-color-adjust:exact}}';
 function documentHTML(batch,styleId,base){const b=validate(batch);let sheets='';for(let i=0;i<b.codes.length;i+=3)sheets+='<section class="sheet">'+b.codes.slice(i,i+3).map(code=>card(styleId,code,expiryLabel(b),base)).join('')+'</section>';return '<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>LyriBop giveaway cards · Avery 5388</title><style>'+css+'body{margin:0;background:#e9e9ef;font:16px Arial}.controls{padding:16px;background:white;position:sticky;top:0;z-index:1}.controls button{padding:10px 16px;font:inherit}.controls p{margin:8px 0}.sheet{padding:1in 1.75in;background:white;width:8.5in;height:11in;margin:12px auto;box-sizing:border-box;box-shadow:0 1px 7px #0002}</style></head><body><div class="controls"><button id="print" disabled>Loading card artwork…</button><p>'+b.codes.length+' unique codes · 3 cards per Letter sheet · 5″ wide × 3″ tall</p><p>Print at 100% / Actual Size, US Letter portrait, with double-sided printing off and browser headers/footers off. Test alignment on plain paper first. Each code is single-use; printing copies does not create more redemptions.</p><p>Imported lists cannot confirm whether a code was later redeemed or disabled. Check Offer Code History before distributing.</p></div>'+sheets+'<script>const b=document.getElementById("print");Promise.all(Array.from(document.images).map(i=>i.decode())).then(()=>{b.disabled=false;b.textContent="Print / Save PDF";b.onclick=()=>window.print();}).catch(()=>{b.textContent="Artwork did not load. Close this sheet and try again.";});</script></body></html>';}
 root.LyriBopGiftCards={styles,validate,parseFile,expiryLabel,card,css,documentHTML};
})(globalThis);
