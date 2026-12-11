// Initial editorial budgets, not ElevenLabs limits or a guarantee of vocal quality.
export function lyricBudget(seconds = 90) {
  const duration = Number(seconds);
  const safe = Number.isFinite(duration) && duration > 0 ? duration : 90;
  return { seconds: safe, target: Math.round(safe * 1.15), maximum: Math.round(safe * 1.5) };
}

export function sungWordCount(lyrics = '') {
  const lines = String(lyrics).split(/\r?\n/);
  const firstSection = lines.findIndex(line => /^\s*\[[^\]]+\]\s*$/.test(line));
  const text = (firstSection >= 0 ? lines.slice(firstSection) : lines)
    .filter(line => !/^\s*\[[^\]]+\]\s*$/.test(line)).join('\n');
  return (text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length;
}

export function vocalFit(lyrics, seconds) {
  const budget = lyricBudget(seconds);
  const words = sungWordCount(lyrics);
  return { ...budget, words, crowded: words > budget.maximum };
}

export function lyricLengthInstruction(seconds) {
  const { seconds: duration, target, maximum } = lyricBudget(seconds);
  return `SINGABLE LENGTH: The complete song is ${duration} seconds, including instrumental space. Aim for about ${target} sung words and do not exceed ${maximum} sung words, counting every repeated chorus in full. These are conservative clarity targets. Use short, naturally stressed lines and breathing space. Prefer two concise verses and a short chorus; add a brief bridge only if it fits. Select the most meaningful customer details rather than trying to sing the entire story. Preserve the recipient's name and core dedication, and do not invent facts. Do not use repeat instructions to conceal extra words. Return the title and lyrics only.`;
}

// Applied only to newly generated lyrics, never to saved or manually revised lyrics.
export function checkNewLyrics(lyrics, seconds) {
  if (!String(lyrics || '').trim()) throw new Error('Lyrics generation returned no song.');
  const fit = vocalFit(lyrics, seconds);
  if (fit.crowded) {
    const error = new Error(`Generated lyrics contain ${fit.words} sung words for ${fit.seconds} seconds (clarity guideline: ${fit.maximum} maximum). No music was generated. Please create a shorter draft.`);
    error.status = 422;
    throw error;
  }
  return fit;
}

export function installVocalFitReview(app, { pool, requireAdmin, musicModel }) {
  app.get('/api/admin/orders/:id/vocal-fit', requireAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const version = req.query?.version;
    if (version !== undefined && (typeof version !== 'string' || !/^[1-9]\d*$/.test(version))) {
      return res.status(400).json({ error: 'Valid song version is required.' });
    }
    try {
      if (!pool) return res.status(503).json({ error: 'Order database is not configured.' });
      const result = version === undefined
        ? await pool.query('SELECT lyrics, song_length FROM orders WHERE id = $1', [req.params.id])
        : await pool.query('SELECT v.lyrics, o.song_length FROM song_versions v JOIN orders o ON o.id = v.order_id WHERE v.order_id = $1 AND v.version_number = $2', [req.params.id, Number(version)]);
      const order = result.rows[0];
      if (!order) return res.status(404).json({ error: 'Order or song version not found.' });
      if (!order.lyrics?.trim()) return res.status(400).json({ error: 'No saved lyrics to review.' });
      const fit = vocalFit(order.lyrics, order.song_length || 90);
      return res.json({ ...fit, musicModel, warning: fit.crowded
        ? `These lyrics contain about ${fit.words} sung words for ${fit.seconds} seconds. Our initial clarity guideline is ${fit.maximum} words or fewer. The singing may sound rushed or unclear. Your saved lyrics will not be shortened automatically. Review the lyrics before spending credits, or continue with them unchanged.`
        : null });
    } catch {
      return res.status(503).json({ error: 'Could not check lyric length. No music has been requested by this check.' });
    }
  });
}
