import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {ELEVENLABS_MUSIC_MODEL,checkedMusicPrompt} from '../lib/elevenlabs-music.mjs';

test('all eight music request paths and cost labels use the centralized v2.5 model', () => {
  const server = fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
  assert.equal(ELEVENLABS_MUSIC_MODEL,'music_v2_5');
  assert.equal((server.match(/model_id:\s*ELEVENLABS_MUSIC_MODEL/g)||[]).length,8);
  assert.equal((server.match(/\bELEVENLABS_MUSIC_MODEL\b/g)||[]).length,17); // import, eight requests, seven cost labels, review metadata
  assert.doesNotMatch(server,/['"]music_v(?:1|2)['"]/);
  assert.doesNotMatch(server,/\.slice\(0,\s*4100\)/);
});

test('music prompt preserves all input and refuses over-limit text instead of cutting lyrics', () => {
  const language='English';
  const original='[Verse]\nEvery important name and memory stays here.';
  const prefix=checkedMusicPrompt(language,'');
  assert.equal(checkedMusicPrompt(language,original),prefix+original);
  assert.equal(checkedMusicPrompt(language,'x'.repeat(4100-prefix.length)).length,4100);
  assert.throws(()=>checkedMusicPrompt(language,'x'.repeat(4101-prefix.length)),error=>error.status===422 && /saved lyrics were not changed/.test(error.message));
});
