// A narrow screen for explicit copying requests, not a copyright-clearance system.
export function musicInputProblem(input={}){
 const text=['style','vocalStyle','vocal_style','story','message'].map(k=>typeof input[k]==='string'?input[k]:'').join('\n').normalize('NFKC');
 if(/\b(?:in the style of|sound exactly like|sing exactly like|al estilo de|con la voz de)\b|\b(?:clone|imitate|replicate|clonar|imitar)\b[^.!?\n]{0,70}\b(?:voice|vocals|singer|artist|voz|cantante)\b/i.test(text))return 'Please describe the genre, mood and instruments instead of requesting a particular artist or copied voice. / Describe el género, el ambiente y los instrumentos, sin imitar a un artista ni su voz.';
 if(/\b(?:copy|reproduce|use)\b[^.!?\n]{0,40}\b(?:the lyrics (?:from|of|to)|copyrighted lyrics)\b|\b(?:copiar|reproducir)\b[^.!?\n]{0,35}\bletra\b/i.test(text))return 'Please use your own memories and words rather than lyrics from an existing song. / Usa tus recuerdos y palabras, no la letra de una canción existente.';
 return null;
}
