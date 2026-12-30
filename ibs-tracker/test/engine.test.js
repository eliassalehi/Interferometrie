const test = require('node:test'), A = require('node:assert/strict');
require('../app/engine.js'); const I = globalThis.IBS; const { fakeDays } = require('./fake-data.js');
const S = (days) => { const k = Object.keys(days).sort(); return I.stats(days, k[0], k.at(-1)); };

test('planted garlic trigger ranks first, in the right window, over several random diaries', () => {
  for (const seed of [7, 11, 23, 42, 99]) {
    const st = S(fakeDays(45, '2026-01-05', seed));
    A.equal(st.ingredients[0].name, 'garlic', 'seed ' + seed); A.equal(st.ingredients[0].best, 'w6'); A.equal(st.groups[0].name, 'fructans');
    const w = st.ingredients[0].windows.w6; A.ok(w.adj > 2.5 && w.adj > w.margin, JSON.stringify(w));
    A.ok(st.ingredients.find(r => r.name === 'rice').score < 1.5);
  }
});
test('blank is missing, never 0', () => {
  const day = { bloating: { morning: 0, midday: null, evening: 8 } };
  A.deepEqual(I.bloatObs('2026-01-01', day).map(o => o.v), [0, 8]); A.equal(I.worst({ bloating: {} }), null); A.equal(I.worst({ bloating: { night: 0 } }), 0);
  const d = fakeDays(40), before = S(d); d['2026-01-10'].bloating = {}; const after = S(d);
  A.ok(after.counts.bloatingObservations < before.counts.bloatingObservations); A.equal(after.series['2026-01-10'], undefined);
});
test('comparison matches a hand calculation', () => {
  const days = {}; const mk = (d, food, v) => { const m = { type: 'dinner', time: '18:00', text: food }; days[d] = { meals: { a: m }, bloating: { night: v }, analysis: { meals: { a: { sig: I.mealSig(m), ingredients: [{ name: food, source: 'stated' }], triggers: [] } } } }; };
  // night midpoint is 02:00, eight hours after an 18:00 dinner, so in the 6-24 h window
  [8, 6, 7, 9, 5].forEach((v, i) => mk(I.addDays('2026-01-01', i * 2), 'x', v)); [1, 2, 3, 0, 4].forEach((v, i) => mk(I.addDays('2026-01-02', i * 2), 'y', v));
  const w = S(days).ingredients.find(r => r.name === 'x').windows.w6;
  A.deepEqual([w.with, w.without, w.diff, w.nWith, w.nWithout], [7, 2, 5, 5, 5]);
});
test('fewer than 5 exposures is never a suspect; unanalysed or unlogged days are not "not eaten"', () => {
  const d = fakeDays(40); const k = Object.keys(d);
  let n = 0; for (const x of k) for (const a of Object.values(d[x].analysis.meals)) if (n < 4 && a.ingredients[0].name === 'oats') { a.ingredients.push({ name: 'durian', source: 'stated' }); n++; }
  const st = S(d); A.ok(st.rare.some(r => r.name === 'durian' && r.eaten === 4)); A.ok(!st.ingredients.some(r => r.name === 'durian'));
  A.throws(() => I.readReport({ summary: 5 }, st));
  const rep = I.readReport({ summary: ['a', 'b', 'c'], triggers: [{ id: 'i:durian', strength: 'strong', reason: 'x' }, { id: 'i:garlic', strength: 'strong', reason: 'Gas was caused by garlic, 9.87.' }] }, st);
  A.deepEqual(rep.triggers.map(t => t.id), ['i:garlic']); A.match(rep.triggers[0].reason, /associated with garlic/); A.equal(rep.unmatched, true);
  const full = st.ingredients.find(r => r.name === 'garlic').windows.w6.nWithout;
  delete d[k[20]].analysis; A.ok(S(d).ingredients.find(r => r.name === 'garlic').windows.w6.nWithout < full);
});
test('night belongs to the day it starts; days run 06 to 06', () => {
  A.equal(I.bloatObs('2026-01-01', { bloating: { night: 3 } })[0].t, I.dayNo('2026-01-02') * 1440 + 120);
  A.equal(I.bloatObs('2026-01-01', { bloating: { night: 3 }, worstTime: '01:00' })[0].t, I.dayNo('2026-01-02') * 1440 + 60);
  A.equal(I.logicalToday(new Date(2026, 0, 2, 5, 59)), '2026-01-01'); A.equal(I.logicalToday(new Date(2026, 0, 2, 6, 0)), '2026-01-02');
  A.equal(I.periodOf('05:59'), 'night'); A.equal(I.periodOf('06:00'), 'morning'); A.equal(I.addDays('2028-02-28', 1), '2028-02-29');
});
test('corrections survive a new analysis', () => {
  const m = { type: 'lunch', time: '12:00', text: 'pasta' }, a = n => ({ sig: 's', ingredients: n.map(name => ({ name, source: 'assumed' })), triggers: [{ trigger: 'fructans', ingredient: 'garlic', level: 'high', confidence: 'low' }, { trigger: 'lactose', ingredient: 'cream', level: 'high', confidence: 'low' }] });
  let d = { meals: { a: m }, analysis: { meals: { a: a(['wheat pasta', 'garlic', 'cream']) } }, corrections: { a: { ing: { [I.keyOf('garlic')]: { op: 'remove' }, [I.keyOf('cream')]: { op: 'edit', name: 'lactose-free cream' } }, trig: { [I.keyOf('lactose|cream')]: { op: 'remove' } } } } };
  for (const n of [['wheat pasta', 'garlic', 'cream'], ['cream', 'garlic', 'parsley']]) { d = I.merge(d, { analysis: { meals: { a: a(n) } } }); const e = I.effective(d, 'a');
    A.ok(!e.ingredients.some(i => i.name === 'garlic' || i.name === 'cream')); A.ok(e.ingredients.some(i => i.name === 'lactose-free cream')); A.equal(e.triggers.length, 0); }
});
test('names are reused', () => {
  const m = [{ id: 'z', text: 'x', type: 'lunch', time: '12:00' }];
  const r = I.readFood({ meals: [{ id: 'm1', ingredients: [{ name: 'Tomatoes', source: 'stated' }, { name: 'Onions' }], triggers: [{ trigger: 'Fructans', ingredient: 'onions', level: 'HIGH', confidence: '?' }, { trigger: 'gluten', ingredient: 'bread' }], questions: ['a?', 'b?', 'c?'] }] }, m, ['tomato', 'onion']);
  A.deepEqual(r.meals.z.ingredients.map(i => i.name), ['tomato', 'onion']); A.deepEqual(r.meals.z.triggers.map(t => [t.trigger, t.ingredient, t.level]), [['fructans', 'onion', 'high'], ['other', 'bread', 'low']]); A.equal(r.meals.z.questions.length, 2);
});
test('export then import gives identical data; import merges and never blanks or deletes', () => {
  const days = fakeDays(35), file = JSON.stringify(I.makeBackup({ v: 1, names: ['a'] }, days, { r1: { v: 1, id: 'r1' } }, 5)), b = I.readBackup(file);
  const p = I.planImport({ days: {}, reports: {}, settings: {} }, b, false), back = {}; for (const w of p.writes) if (w.kind === 'day') back[w.id] = w.whole;
  A.deepEqual(back, days); A.equal(I.planImport({ days, reports: b.reports, settings: b.settings }, b, true).writes.length, 0);
  const cur = { '2026-01-05': { v: 1, bloating: { morning: 3, evening: 2 }, meals: { a: { text: 'mine' }, z: { text: 'z', deleted: true } } } };
  const bak = { days: { '2026-01-05': { v: 1, bloating: { morning: null, midday: 5, evening: 9 }, meals: { a: { text: 'mine', deleted: true }, b: { text: 'old' }, z: { text: 'z' } } } } };
  let q = I.planImport({ days: cur, reports: {} }, bak, false), out = I.merge(cur['2026-01-05'], q.writes[0].patch);
  A.deepEqual(out.bloating, { morning: 3, midday: 5, evening: 2 }); A.equal(out.meals.a.deleted, undefined); A.equal(out.meals.b.text, 'old'); A.equal(out.meals.z.deleted, true); A.equal(q.conflicts, 2);
  out = I.merge(cur['2026-01-05'], I.planImport({ days: cur, reports: {} }, bak, true).writes[0].patch); A.equal(out.bloating.evening, 9); A.equal(out.meals.z.deleted, false); A.equal(out.meals.a.deleted, undefined);
  for (const bad of ['', '{}', '{"format":"ibs-tracker-backup","version":9,"days":{}}', '{"format":"ibs-tracker-backup","version":1,"days":{"2026-02-31":{}}}']) A.throws(() => I.readBackup(bad), Error);
});
test('red flags, including denials', () => {
  const d = n => ({ '2026-01-01': { factors: { note: n } } });
  A.equal(I.redFlags(d('saw blood in my stool')).length, 1); A.equal(I.redFlags(d('fièvre ce soir')).length, 1); A.equal(I.redFlags(d('no fever today')).length, 0); A.equal(I.redFlags(d('ate blood orange')).length, 0);
  A.equal(I.redFlags({ ...d('pain woke me up'), '2026-01-02': { factors: { note: 'cramps woke me again' } } }).length, 1);
});
test('Claude is told the score is gas, never bloating', () => { const d = fakeDays(40); for (const x of Object.values(d)) delete x.symptoms; const st = S(d), p = I.reportPrompt(st, I.dailyLog(d, st.from, st.to)); A.doesNotMatch(p, /bloating/i); A.match(p, /Gas is scored 0 to 10/); });
test('lactose counts only when "no lactase" was chosen', () => {
  const set = v => { const d = fakeDays(60); for (const x of Object.values(d)) for (const m of Object.values(x.meals)) if (v !== undefined) m.lactase = v; return d; };
  const no = S(set(false)).groups.find(r => r.name === 'lactose'); A.ok(no.enough && no.eaten >= 5); A.equal(no.note, 'without lactase');
  for (const v of [true, null, undefined]) A.equal(S(set(v)).groups.find(r => r.name === 'lactose'), undefined);
  // half answered "no", half unanswered: unanswered dairy is in neither column
  const d = set(false), only = S(d).groups.find(r => r.name === 'lactose').windows.w6; let i = 0; for (const x of Object.values(d)) for (const m of Object.values(x.meals)) if (/cream|yoghurt/.test(m.text) && i++ % 2) m.lactase = null;
  const w = S(d).groups.find(r => r.name === 'lactose'); A.equal(w.eaten, Math.ceil(i / 2)); A.ok(w.windows.w6.nWith < only.nWith); A.ok(w.windows.w6.nWithout <= only.nWithout);
  A.equal(S(d).ingredients[0].name, 'garlic'); A.equal(I.analysisState({ ...d['2026-01-06'] }), 'ok', 'answering does not make an analysis out of date');
  const day = Object.values(set(true))[0]; day.meals.t0_0.lactaseAmount = '2 tablets'; A.match(I.toCSV({ x: day }), /,yes,2 tablets/); A.match(I.dailyLog({ '2026-01-05': day }, '2026-01-05', '2026-01-05'), /lactase taken: 2 tablets/);
});
test('calorie goal, checked by hand, with safe limits', () => {
  const p = { sex: 'female', height: 165, birthYear: 1986, activity: 'light', aim: 'keep' };   // 10*60 + 6.25*165 - 5*40 - 161 = 1270.25; x1.375 = 1746.6
  A.equal(I.energyGoal(p, 60, 2026).goal, 1750); A.equal(I.energyGoal({ ...p, aim: 'slow' }, 60, 2026).goal, 1500); A.equal(I.energyGoal({ ...p, sex: 'male' }, 60, 2026).rest, 1440);
  A.equal(I.energyGoal({ ...p, activity: 'low', aim: 'lose' }, 52, 2026).goal, 1200); const thin = I.energyGoal({ ...p, aim: 'lose' }, 45, 2026); A.equal(thin.goal, thin.need); A.equal(thin.notes.length, 1);
  A.equal(I.energyGoal({ ...p, birthYear: 2012 }, 60, 2026).goal, null); A.deepEqual(I.energyGoal({ ...p, height: null }, null, 2026).missing, ['weight', 'height']); A.equal(I.energyGoal({ own: 1900 }, null, 2026).goal, 1900);
  A.equal(I.versus(1900, 2000), 'on'); A.equal(I.versus(2300, 2000), 'above'); A.equal(I.versus(1500, 2000), 'below'); A.equal(I.versus(null, 2000), null);
});
test('calories: uncounted meals are never 0; my figure wins; weight loss warning', () => {
  const m = { type: 'lunch', time: '12:00', text: 'x' }, day = { meals: { a: m, b: { ...m, text: 'y' }, c: { ...m, text: 'z' } }, analysis: { meals: { a: { sig: I.mealSig(m), nutrition: { kcal: 500, protein: 10 } }, b: { sig: I.mealSig({ ...m, text: 'old' }), nutrition: { kcal: 900 } } } } };
  let e = I.dayEnergy(day); A.equal(e.total, 500); A.equal(e.missing, 2); A.equal(I.dayEnergy({ meals: { c: m } }).total, null);
  e = I.dayEnergy({ ...day, corrections: { a: { kcal: 650 }, c: { kcal: 0 } } }); A.equal(e.total, 650); A.equal(e.missing, 1); A.equal(I.hasEntries({ weight: 60 }), false);
  const w = { '2026-01-01': { weight: 80 }, '2026-03-01': { weight: 75.5 } }; A.equal(I.weightDrop(w, 'keep').pct, 6); A.equal(I.weightDrop(w, 'slow'), null); A.equal(I.weightDrop({ ...w, '2026-03-01': { weight: 78 } }), null); A.match(I.toCSV(w), /weight,,kg,,,75.5/);
});
test('sleep times and stool quality', () => {
  A.equal(I.sleepHours({ bed: '23:15', wake: '07:00' }), 7.75); A.equal(I.sleepHours({ bed: '00:30', wake: '07:00' }), 6.5); A.equal(I.sleepHours({ bed: '23:15', wake: '07:00', sleep: 5 }), 5); A.equal(I.sleepHours({ sleep: 0 }), 0);
  A.equal(I.sleepHours({ bed: '11:00', wake: '07:00' }), null, '20 h is a mix-up'); for (const f of [undefined, {}, { bed: '23:00' }, { wake: '07:00' }]) A.equal(I.sleepHours(f), null);
  const d = fakeDays(40); let i = 0; for (const x of Object.values(d)) { x.factors = i++ % 2 ? { bed: '00:30', wake: '06:00' } : { bed: '22:30', wake: '07:00' }; }
  const f = S(d).factors, sl = f.find(x => x.label === 'Sleep'), bt = f.find(x => x.label.startsWith('Bedtime')); A.ok(sl.enough && bt.enough); A.equal(sl.nHigh, bt.nHigh); A.ok(!S(fakeDays(40)).factors.some(x => x.label.startsWith('Bedtime')));
  const x = { factors: { bed: '23:15', wake: '07:00' }, stools: { a: { type: 6, time: '08:10', ease: 'urgent', emptied: false }, b: { type: 4 } } }; A.ok(I.hasEntries({ factors: { bed: '23:15' } }));
  A.match(I.dailyLog({ '2026-01-05': x }, '2026-01-05', '2026-01-05'), /stool: 08:10 type 6, urgent, not fully emptied; \? type 4 \| slept 7.75h the night before, bed 23:15 up 07:00/); const c = I.toCSV({ '2026-01-05': x }); A.match(c, /stool,08:10,Bristol type,"?urgent, not fully emptied"?,,6/); A.match(c, /sleep,23:15,went to bed/);
});
test('csv', () => { const c = I.toCSV({ '2026-01-01': { meals: { a: { type: 'lunch', time: '12:00', text: '=1+1, "x"' } }, bloating: { morning: 0 } } }); A.match(c, /"'=1\+1, ""x"""/); A.match(c, /Morning 06–11,,,0/); });
test('other symptoms: only known days count, garlic shows for bloating', () => { const o = S(fakeDays(60)).other[0]; A.equal(o.name, 'bloating'); A.ok(o.enough); A.ok(['garlic', 'fructans'].includes(o.rows[0].name)); });
test('report prompt stays well under the size limit for a year', () => { const d = fakeDays(365), st = S(d), p = I.reportPrompt(st, I.dailyLog(d, st.from, st.to)); A.ok(Buffer.byteLength(p) < 200000, '' + p.length); A.ok(JSON.stringify(st).length < 150000); });
