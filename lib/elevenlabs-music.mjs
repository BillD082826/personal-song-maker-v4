// Latest documented Eleven Music model verified December 11, 2026.
// Centralized so request payloads and cost-history labels cannot drift apart.
export const ELEVENLABS_MUSIC_MODEL = 'music_v2_5';

export function checkedMusicPrompt(languageInstruction, musicPrompt) {
  const prompt = `${languageInstruction}\n\nVOCAL CLARITY: Clear, intelligible lead singing with natural pronunciation, breathing space, and the lead vocal audible above the accompaniment. Avoid slurring words or rushing syllables.\n\n${musicPrompt}`;
  if (prompt.length > 4100) {
    const error = new Error('These lyrics and music directions exceed the music provider’s prompt limit. No audio was requested and your saved lyrics were not changed. Please shorten the lyrics or music directions before generating.');
    error.status = 422;
    throw error;
  }
  return prompt;
}
