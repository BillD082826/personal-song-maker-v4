// Built-in decorative themes; announcement content always stays plain text.
(function(global){
 const themes={plain:'Plain',christmas:'Christmas',winter:'Winter',thanksgiving:'Thanksgiving','new-year':'New Year',valentines:"Valentine\u{2019}s Day",easter:"Easter","mothers-day":"Mother\u{2019}s Day","fathers-day":"Father\u{2019}s Day","july-fourth":"July 4th",halloween:"Halloween",hanukkah:"Hanukkah"};
 const wreath='<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><circle cx="60" cy="60" r="36" fill="none" stroke="#225b42" stroke-width="23"/><circle cx="60" cy="60" r="36" fill="none" stroke="#417a50" stroke-width="16" stroke-dasharray="3 8"/><g fill="#c1454e"><circle cx="39" cy="31" r="4"/><circle cx="87" cy="43" r="4"/><circle cx="32" cy="74" r="4"/><circle cx="83" cy="85" r="4"/></g><path d="M59 92C23 74 27 111 57 99L48 117L62 109L73 117L65 99C99 112 95 75 59 92Z" fill="#a5243d"/><circle cx="61" cy="96" r="6" fill="#e7b953"/></svg>';
 const gifts='<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false"><rect x="8" y="59" width="51" height="49" rx="5" fill="#b43b49"/><rect x="5" y="52" width="57" height="15" rx="4" fill="#cb5660"/><path d="M34 53V108" stroke="#f8dfa2" stroke-width="10"/><path d="M34 53C3 49 18 21 34 50C48 23 66 48 34 53Z" fill="none" stroke="#f8dfa2" stroke-width="5"/><rect x="65" y="37" width="45" height="71" rx="5" fill="#2f6750"/><rect x="62" y="32" width="51" height="15" rx="4" fill="#438065"/><path d="M87 33V108" stroke="#eabe64" stroke-width="9"/><path d="M87 32C60 28 74 5 87 29C99 6 115 28 87 32Z" fill="none" stroke="#eabe64" stroke-width="5"/></svg>';
 const motifs={christmas:[wreath,gifts],winter:['\u{2744}','\u{2744}'],thanksgiving:['\u{1f342}','\u{1f33e}'],'new-year':['\u{2728}','\u{1f389}'],valentines:['\u{1f49d}','\u{1f495}'],easter:['\u{1f430}','\u{1f95a}'],'mothers-day':['\u{1f337}','\u{1f490}'],'fathers-day':['\u{1f454}','\u{1f499}'],'july-fourth':['\u{1f1fa}\u{1f1f8}','\u{1f386}'],halloween:['\u{1f383}','\u{1f47b}'],hanukkah:['\u{1f54e}','\u{2728}']};
 function render(element,message,theme){
  if(!element)return;theme=Object.hasOwn(themes,theme)?theme:'plain';
  element.replaceChildren();element.className='lyribop-announcement';element.dataset.theme=theme;
  element.style.display='';
  for(const side of ['left','message','right']){
   const part=document.createElement('div');part.className='announcement-'+side;
   if(side==='message')part.textContent=String(message||'');
   else {part.setAttribute('aria-hidden','true');if(theme==='christmas')part.innerHTML=motifs.christmas[side==='left'?0:1];else part.textContent=motifs[theme]?.[side==='left'?0:1]||'';}
   element.appendChild(part);
  }
 }
 global.LyriBopAnnouncement={render,themes};
})(window);
