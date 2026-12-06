(()=>{
 const by=id=>document.getElementById(id),cards=globalThis.LyriBopGiftCards;let batch=null;
 const status=text=>by('giftCardStatus').textContent=text;
 function render(){const style=by('giftCardStyle').value;by('giftCardPreview').innerHTML=cards.card(style,batch?.codes[0]||'ADMIN CODE HERE',batch?cards.expiryLabel(batch):'');by('giftCardPrint').disabled=!batch;by('giftCardBatch').textContent=batch?batch.codes.length+' free-song code(s) ready · '+(batch.label||'Unlabeled batch'):'No batch selected. Create free-song codes above or load the saved code-list download.';}
 for(const style of cards.styles){const option=document.createElement('option');option.value=style.id;option.textContent=style.name;by('giftCardStyle').append(option);}
 by('giftCardStyle').onchange=render;
 by('giftCardFile').onchange=async event=>{const file=event.target.files?.[0];if(!file)return;try{if(file.size>100000)throw Error('Choose a code-list text file under 100 KB.');batch=cards.parseFile(await file.text());status('Saved free-song list loaded locally. Check current code status in Offer Code History before distributing.');}catch(e){batch=null;status(e.message);}render();event.target.value='';};
 by('giftCardPrint').onclick=()=>{if(!batch)return;let target;try{const html=cards.documentHTML(batch,by('giftCardStyle').value,location.origin);target=window.open('about:blank','_blank');if(!target)throw Error('Allow this site to open the card preview, then try again.');target.document.open();target.document.write(html);target.document.close();status('Card sheet opened. Use its Print / Save PDF button; test alignment on plain paper first.');}catch(e){if(target)target.close();status(e.message);}};
 globalThis.LyriBopGiftCardAdmin={setBatch(value){batch=null;try{batch=cards.validate(value);status('The newly created free-song batch is ready for cards.');}catch(e){status(e.message);}render();}};
 render();
})();
