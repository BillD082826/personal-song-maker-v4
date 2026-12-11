// Advisory only: keep all customer input and existing character limits intact.
(() => {
  const story = document.getElementById('story') || document.getElementById('adminStory');
  const message = document.getElementById('message') || document.getElementById('adminMessage');
  const statuses = ['storyWordGuidance', 'messageWordGuidance'].map(id => document.getElementById(id)).filter(Boolean);
  if (!story || !message || !statuses.length) return;
  const count = value => (value.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length;
  function refresh() {
    const words = count(story.value) + count(message.value);
    const detailed = words > 300;
    const text = `${words} words across your story and special message. ` + (detailed
      ? 'You have shared a detailed story. Focus on the names, memories, and message that matter most. We will shape your story into lyrics that fit your song; every detail may not be sung.'
      : 'Focus on the names, memories, and message that matter most. We will shape your story into lyrics that fit your song.');
    for (const status of statuses) {
      status.textContent = text;
      status.style.color = detailed ? '#754500' : '';
      status.style.fontWeight = detailed ? '600' : '';
    }
  }
  story.addEventListener('input', refresh);
  message.addEventListener('input', refresh);
  (document.getElementById('orderForm') || document.getElementById('adminCreateSongForm'))?.addEventListener('reset', () => setTimeout(refresh, 0));
  window.addEventListener('pageshow', refresh);
  // Checkout restoration can fill the fields without dispatching input events.
  document.querySelector('.progress')?.addEventListener('click', refresh);
  document.addEventListener('click', event => { if (event.target.closest('[data-next], [data-prev], .wizard-back')) refresh(); });
  refresh();
})();
