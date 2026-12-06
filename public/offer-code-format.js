(function(root){
 function normalize(value){const code=String(value||'').trim().toUpperCase();if(/^LB-[A-F0-9]{24}$/.test(code))return code;const raw=code.replace(/[-\s]/g,'');if(!/^LB[2-9A-HJ-NP-Z]{12}$/.test(raw))throw Error('Use a complete LyriBop offer code.');return 'LB-'+raw.slice(2).match(/.{4}/g).join('-');}
 function link(code){return 'https://admin.lyribop.com/order.html#offer='+encodeURIComponent(normalize(code));}
 root.LyriBopOfferCode={normalize,link};
})(globalThis);
