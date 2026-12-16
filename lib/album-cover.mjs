import { validateCoverPhoto } from './cover-photo.mjs';

export const albumCoverTemplates = Object.freeze([
  Object.freeze({ id: 'birthday', label: 'Birthday — Golden Celebration', defaultTitle: 'Happy Birthday', background: 'birthday-background.png' }),
  Object.freeze({ id: 'anniversary', label: 'Anniversary — Sunset Lake', defaultTitle: 'Happy Anniversary', background: 'anniversary-background.png' }),
  Object.freeze({ id: 'wedding', label: 'Wedding — Ivory & Gold', defaultTitle: 'Our Wedding Song', background: 'wedding-background.png' }),
  Object.freeze({ id: 'retirement', label: 'Retirement — New Beginnings', defaultTitle: 'A New Beginning', background: 'retirement-background.png' }),
  Object.freeze({ id: 'graduation', label: 'Graduation — Emerald & Gold', defaultTitle: 'Congratulations Graduate', background: 'graduation-background.png' }),
  Object.freeze({ id: 'mothers-day', label: "Mother's Day — Blush Garden", defaultTitle: "Happy Mother's Day", background: 'mothers-day-background.png' }),
  Object.freeze({ id: 'fathers-day', label: "Father's Day — Classic Keepsakes", defaultTitle: "Happy Father's Day", background: 'fathers-day-background.png' }),
  Object.freeze({ id: 'christmas', label: 'Christmas — Evergreen Glow', defaultTitle: 'Merry Christmas', background: 'christmas-background.png' }),
  Object.freeze({ id: 'valentines-day', label: "Valentine's Day — Roses & Romance", defaultTitle: "Happy Valentine's Day", background: 'valentines-day-background.png' }),
  Object.freeze({ id: 'congratulations', label: 'Congratulations — Teal & Silver', defaultTitle: 'Congratulations', background: 'congratulations-background.png' }),
  Object.freeze({ id: 'thank-you', label: 'Thank You — Sage & Daisies', defaultTitle: 'A Song for You', background: 'thank-you-background.png' }),
  Object.freeze({ id: 'memorial-tribute', label: 'Memorial / Tribute — Candle & Lilies', defaultTitle: 'Forever Remembered', background: 'memorial-tribute-background.png' }),
  Object.freeze({ id: 'just-for-fun', label: 'Just for Fun — Neon Beats', defaultTitle: 'Just for Fun', background: 'just-for-fun-background.png' }),
  Object.freeze({ id: 'miss-you', label: 'Miss You — Twilight Cottage', defaultTitle: 'Miss You', background: 'miss-you-background.png' }),
  Object.freeze({ id: 'best-friend', label: 'Best Friend — Coffee at Sunset', defaultTitle: 'For My Best Friend', background: 'best-friend-background.png' }),
  Object.freeze({ id: 'friendship', label: 'Friendship — Wildflower Ride', defaultTitle: 'A Song for Our Friendship', background: 'friendship-background.png' }),
  Object.freeze({ id: 'daughter', label: 'Daughter — Butterfly Garden', defaultTitle: 'For My Daughter', background: 'daughter-background.png' }),
  Object.freeze({ id: 'son', label: 'Son — Mountain Sailboat', defaultTitle: 'For My Son', background: 'son-background.png' }),
  Object.freeze({ id: 'love-you', label: 'Love You — Candlelight Letter', defaultTitle: 'Love You', background: 'love-you-background.png' }),
  Object.freeze({ id: 'other', label: 'Other — Music & Vinyl', defaultTitle: 'Your Personal Song', background: 'other-background.png' })
]);

export function getAlbumCoverTemplate(id) {
  const template = albumCoverTemplates.find(item => item.id === id);
  if (!template) throw new Error('Select an available occasion template.');
  return template;
}

const limits = { title: 40, names: 60, message: 90 };

export function validateAlbumCover(input) {
  const template = getAlbumCoverTemplate(input?.template);
  const cover = { template: template.id };
  for (const [field, limit] of Object.entries(limits)) {
    if (typeof input[field] !== 'string') throw new Error(`Enter valid ${field} text.`);
    const value = input[field].replace(/\s+/g, ' ').trim();
    if ((field !== 'message' && !value) || value.length > limit || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new Error(`${field} must contain ${field === 'message' ? '0' : '1'}–${limit} characters.`);
    }
    cover[field] = value;
  }
  if (input.photo) cover.photo = validateCoverPhoto(input.photo);
  return cover;
}

function escapeXml(value) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
}

// Bounded lines and conservative font sizes keep editable text within the sky.
function lines(value, width) {
  const result = [];
  let line = '';
  for (const word of value.split(' ')) {
    for (const chunk of word.match(new RegExp(`.{1,${width}}`, 'gu')) || []) {
      if (line && line.length + chunk.length + 1 > width) { result.push(line); line = ''; }
      line += (line ? ' ' : '') + chunk;
    }
  }
  if (line) result.push(line);
  return result;
}

export function renderAlbumCover(input, backgroundBase64) {
  const cover = validateAlbumCover(input);
  if (!cover.photo && !/^[A-Za-z0-9+/=]+$/.test(backgroundBase64 || '')) throw new Error('Invalid cover background.');
  const titleLines = cover.template === 'anniversary' && cover.title.toLowerCase() === 'happy anniversary'
    ? ['Happy', 'Anniversary'] : cover.template === 'other' && cover.title.toLowerCase() === 'your personal song'
      ? ['Your Personal', 'Song'] : lines(cover.title, 22);
  const nameLines = lines(cover.names, 30);
  const text = (rows, y, size, step, color, script = false) => rows.map((line, index) => {
    const fontSize = Math.min(size, Math.floor(1000 / (Array.from(line).length * 0.78)));
    // A bounded textLength constrains unusually wide glyphs without shrinking short names.
    const fit = line.length > 20 ? ' textLength="1000" lengthAdjust="spacingAndGlyphs"' : '';
    return `<text x="600" y="${y + index * step}" text-anchor="middle" font-family="${script ? "'Snell Roundhand', 'Brush Script MT', cursive" : 'Georgia, serif'}" font-size="${fontSize}" fill="${color}" stroke="#291524" stroke-width="0.65" paint-order="stroke fill"${fit}>${escapeXml(line)}</text>`;
  }).join('');
  if (cover.photo) { const messageLines = lines(cover.message, 45); const titleY = 78; const nameY = titleY + (titleLines.length - 1) * 72 + 66; const messageY = nameY + (nameLines.length - 1) * 48 + 46; const headerHeight = messageLines.length ? messageY + (messageLines.length - 1) * 30 + 34 : nameY + (nameLines.length - 1) * 48 + 34; const photoHeight = 1148 - headerHeight; return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200" role="img" aria-label="Personalized photo song cover"><rect width="1200" height="1200" fill="#171717"/><rect width="1200" height="${headerHeight}" fill="#30213d"/>${text(titleLines, titleY, 64, 72, '#fffaf2')}${text(nameLines, nameY, 42, 48, '#ffe267', true)}${text(messageLines, messageY, 24, 30, '#fffaf2')}<image x="0" y="${headerHeight}" width="1200" height="${photoHeight}" preserveAspectRatio="xMidYMid meet" href="${cover.photo}"/><rect y="1148" width="1200" height="52" fill="#30213d"/><text x="600" y="1182" text-anchor="middle" font-family="Arial,sans-serif" font-size="24" fill="#fffaf2">LyriBop ♪</text></svg>`; }
  if (cover.template === 'thank-you') {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200" role="img" aria-label="Personalized thank you song cover">
      <image width="1200" height="1200" href="data:image/png;base64,${backgroundBase64}"/>
      ${text(['Thank You'], 110, 94, 100, '#fff4da')}
      ${text(titleLines, 205, 64, 68, '#fff4da')}
      <path d="M390 365 H540 M660 365 H810" stroke="#fff4da" stroke-width="2" opacity="0.8"/>
      ${text(nameLines, 435, nameLines.length > 1 ? 52 : 78, 60, '#fff4da', true)}
      ${text(lines(cover.message, 45), 585, 26, 32, '#fff4da')}
      <text x="600" y="1140" text-anchor="middle" font-family="Arial, sans-serif" font-size="32" fill="#fff4da" stroke="#291524" stroke-width="0.65" paint-order="stroke fill">LyriBop ♪</text>
    </svg>`;
  }
  const titleSize = titleLines.length > 2 ? 72 : 104;
  const nameSize = nameLines.length > 2 ? 52 : nameLines.length > 1 ? 66 : 100;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200" role="img" aria-label="Personalized song cover">
    <defs><linearGradient id="skyShade" x2="0" y2="1"><stop stop-color="#221025" stop-opacity="0.18"/><stop offset="1" stop-color="#221025" stop-opacity="0"/></linearGradient></defs>
    <image width="1200" height="1200" href="data:image/png;base64,${backgroundBase64}"/>
    <rect width="1200" height="650" fill="url(#skyShade)"/>
    ${text(titleLines, titleLines.length > 2 ? 110 : 145, titleSize, titleLines.length > 2 ? 84 : 114, '#fff4da')}
    <path d="M390 302 H540 M660 302 H810" stroke="#fff4da" stroke-width="2" opacity="0.8"/>
    ${text(nameLines, nameLines.length > 2 ? 365 : nameLines.length > 1 ? 380 : 425, nameSize, nameSize + 12, '#fff4da', true)}
    ${text(lines(cover.message, 45), 550, 28, 38, '#fff4da')}
    <text x="600" y="1140" text-anchor="middle" font-family="Arial, sans-serif" font-size="32" fill="#fff4da">LyriBop ♪</text>
  </svg>`;
}
