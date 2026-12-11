import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {songLanguage} from '../lib/song-language.mjs';
import {lyricBudget, sungWordCount, vocalFit, checkNewLyrics, installVocalFitReview} from '../lib/vocal-fit.mjs';

test('new Admin songs reject shorter durations before any database write or generation', async () => {
  const source = fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
  const start = source.indexOf('app.post("/api/admin/create-song",');
  const end = source.indexOf('\n});',start)+5;
  let handler, calls = 0;
  vm.runInNewContext(source.slice(start,end),{
    app:{post(_path,...handlers){handler=handlers.at(-1);}},requireAdmin(){},songLanguage,
    pool:{query(){calls++;throw Error('Unexpected database call');}},logError(){},
    openai:{responses:{create(){calls++;throw Error('Unexpected provider call');}}}
  });
  for (const songLength of [90,120,149,151]) {
    const res={statusCode:200,status(n){this.statusCode=n;return this;},json(data){this.data=data;return this;}};
    await handler({body:{person:'Test',customerName:'Test',email:'test@example.invalid',occasion:'Birthday',style:'Pop',mood:'Happy',story:'One memory',songLength}},res);
    assert.equal(res.statusCode,400);
    assert.match(res.data.error,/150 seconds/);
  }
  assert.equal(calls,0);
});

test('sung word count excludes title and section headings but counts repeated choruses', () => {
  assert.equal(sungWordCount('**A Long Title**\n[Verse 1]\nYou’re my best-loved friend\n[Chorus]\nThank you\n[Chorus]\nThank you'), 8);
  assert.equal(sungWordCount('Sin títulos\nGracias por estar aquí'), 6);
  assert.equal(sungWordCount('[Verso]\nJosé, qué alegría verte'), 4);
});

test('duration budgets have inclusive boundaries and reject newly generated crowded drafts', () => {
  for (const seconds of [90, 120, 150]) {
    const {maximum} = lyricBudget(seconds);
    assert.equal(vocalFit('word '.repeat(maximum), seconds).crowded, false);
    assert.equal(vocalFit('word '.repeat(maximum + 1), seconds).crowded, true);
    assert.throws(() => checkNewLyrics('word '.repeat(maximum + 1), seconds), /No music was generated/);
  }
  assert.equal(lyricBudget(NaN).seconds, 90);
  assert.throws(() => checkNewLyrics('', 150), /no song/);
});

function reviewRoute(rows) {
  let handler, auth, path;
  const calls = [];
  const requireAdmin = () => {};
  installVocalFitReview({get(p, a, h) { path = p; auth = a; handler = h; }}, {
    requireAdmin, pool: {async query(sql, args) { calls.push({sql,args}); return {rows}; }}
  });
  assert.equal(path, '/api/admin/orders/:id/vocal-fit');
  assert.equal(auth, requireAdmin);
  return {calls, async read(query = {}) {
    const response = { statusCode: 200, headers: {}, setHeader(k,v) {this.headers[k]=v;}, status(n) {this.statusCode=n;return this;}, json(data) {this.data=data;return this;} };
    await handler({params:{id:'order-1'}, query}, response);
    return response;
  }};
}

test('review selects the requested saved version without updating it or returning private story', async () => {
  const lyrics = '[Verse]\n' + 'friend '.repeat(300);
  const row = {lyrics, song_length:150};
  const route = reviewRoute([row]);
  const response = await route.read({version:'2'});
  assert.equal(response.data.crowded, true);
  assert.equal(response.data.words, 300);
  assert.match(response.data.warning, /will not be shortened automatically/);
  assert.deepEqual(route.calls[0].args, ['order-1',2]);
  assert.match(route.calls[0].sql, /^SELECT /);
  assert.equal(row.lyrics, lyrics);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal('lyrics' in response.data, false);
});

test('bad version and missing lyrics cannot silently pass preflight', async () => {
  const invalid = reviewRoute([]);
  assert.equal((await invalid.read({version:'2 OR 1=1'})).statusCode, 400);
  assert.equal(invalid.calls.length, 0);
  assert.equal((await reviewRoute([]).read()).statusCode, 404);
  assert.equal((await reviewRoute([{lyrics:''}]).read()).statusCode, 400);
});

test('Admin cancellation or unavailable review returns false before generation', async () => {
  const html = fs.readFileSync(new URL('../public/admin.html', import.meta.url), 'utf8');
  const helper = html.slice(html.indexOf('async function confirmSavedVocalFit('), html.indexOf('async function generateMusic('));
  const requests = [];
  const ctx = vm.createContext({encodeURIComponent, alert() {}, window:{confirm:() => false}, fetch: async (...args) => {
    requests.push(args); return {ok:true, json:async () => ({warning:'Crowded lyrics'})};
  }});
  vm.runInContext(helper, ctx);
  assert.equal(await ctx.confirmSavedVocalFit('order-1',2), false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0][0], '/api/admin/orders/order-1/vocal-fit?version=2');
  assert.equal(requests[0][1].method, undefined);
  ctx.fetch = async () => {throw new Error('offline');};
  assert.equal(await ctx.confirmSavedVocalFit('order-1'), false);
});

test('customer and Admin guidance both update without truncating or blocking a detailed story', () => {
  for (const mode of ['customer', 'admin']) {
  const events = new Map();
  const story = {value:'word '.repeat(301),addEventListener:(event,callback)=>events.set(event,callback)};
  const message = {value:'',addEventListener(){}};
  const status = {textContent:'',style:{}};
  const messageStatus = {textContent:'',style:{}};
  const ctx = vm.createContext({document:{
    getElementById: id => ({[mode === 'admin' ? 'adminStory' : 'story']:story,[mode === 'admin' ? 'adminMessage' : 'message']:message,storyWordGuidance:status,messageWordGuidance:messageStatus})[id],
    querySelector:()=>null, addEventListener() {}
  },window:{addEventListener() {}},setTimeout});
  vm.runInContext(fs.readFileSync(new URL('../public/story-guidance.js', import.meta.url),'utf8'),ctx);
  assert.match(status.textContent,/301 words/);
  assert.equal(messageStatus.textContent,status.textContent);
  assert.match(status.textContent,/every detail may not be sung/);
  assert.equal(story.value,'word '.repeat(301));
  story.value='One short memory';
  events.get('input')();
  assert.match(status.textContent,/3 words/);
  assert.equal(messageStatus.textContent,status.textContent);
  assert.equal(status.style.fontWeight,'');
  }
});
