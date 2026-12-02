import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../marketing/advertising-dashboard/scheduler.js',import.meta.url),'utf8');
const startSource=source.slice(source.indexOf('function recentPerformanceStart('),source.indexOf("$('weekly-start').value=recentPerformanceStart();"));
const reportStart=runInNewContext(startSource+';recentPerformanceStart',{Intl,Date});
test('default performance period includes today and the six prior Eastern dates across month and DST boundaries',()=>{
 assert.equal(reportStart(new Date('2026-12-01T21:00:00Z')),'2026-11-25');
 assert.equal(reportStart(new Date('2026-12-01T02:00:00Z')),'2026-11-24');
 assert.equal(reportStart(new Date('2026-11-03T16:00:00Z')),'2026-10-28');
});
test('opening hosted Ad Performance reads report automatically, other views and offline dashboard do not',async()=>{
 const body=source.slice(source.indexOf('function view(v)'),source.indexOf('function preview()'));
 for(const hosted of [true,false]){let reads=0;const context={hosted,render(){},$:()=>({}),document:{querySelectorAll:()=>[]},action:async fn=>fn(),loadAdPerformance:()=>{reads++;}};const view=runInNewContext(body+';view',context);view('performance');await Promise.resolve();assert.equal(reads,hosted?1:0);view('planner');assert.equal(reads,hosted?1:0);}
});
test('one refresh loads delivery summary then current audience data',async()=>{
 const body=source.slice(source.indexOf('async function loadAdPerformance()'),source.indexOf("$('weekly-refresh').onclick=()=>action(loadAdPerformance);"));const calls=[];const load=runInNewContext(body+';loadAdPerformance',{loadWeeklyReport:async()=>calls.push('delivery'),loadScheduledInsights:async()=>calls.push('audience'),loadWeeklyEmailStatus:async()=>calls.push('email')});await load();assert.deepEqual(calls,['delivery','email','audience']);
});
