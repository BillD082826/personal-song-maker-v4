// Manual-posting library only. No planner or publishing calls.
async function showQuotes() {
  const request = ++catalogRequest;
  const selector = document.getElementById('ad-selector');
  const preview = document.getElementById('ad-preview');
  selector.closest('.panel').classList.remove('folder-catalog-panel');
  document.getElementById('section-title').textContent = 'Quotes';
  document.querySelector('.caption-section').style.display = 'none';
  selector.replaceChildren();
  preview.textContent = 'Loading quotes…';
  try {
    const response = await fetch('quotes.json', {cache: 'no-store'});
    if (!response.ok) throw Error('Could not load quotes. Please refresh.');
    const quotes = await response.json();
    if (request !== catalogRequest) return;
    preview.replaceChildren();
    const intro = document.createElement('p');
    intro.textContent = 'Sweet & Romantic · Five ads for manual posting. Caption or comment: https://lyribop.com';
    selector.append(intro);
    function download(path, label) {
      const link = document.createElement('a');
      link.href = path; link.download = path.split('/').pop();
      link.textContent = label; link.className = 'ad-choice';
      link.style.display = 'inline-block'; link.style.margin = '8px 8px 16px 0';
      return link;
    }
    selector.append(download('assets/downloads/LyriBop-Sweet-Romantic-5-Ads.zip', 'Download All 5 (ZIP)'));
    quotes.forEach((quote, index) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'ad-choice';
      button.textContent = (index + 1) + '. ' + quote.saying;
      button.onclick = () => {
        selector.querySelectorAll('button').forEach(b => b.classList.toggle('selected', b === button));
        const heading = document.createElement('h2'); heading.textContent = quote.saying;
        const image = document.createElement('img'); image.src = quote.image;
        image.alt = quote.header + ': ' + quote.saying;
        image.style.cssText = 'display:block;width:100%;max-height:700px;object-fit:contain;';
        preview.replaceChildren(heading, download(quote.image, 'Download This Quote'), image);
      };
      selector.append(button);
      if (index === 0) button.click();
    });
  } catch (error) {
    if (request === catalogRequest) preview.textContent = error.message;
  }
}
