/* Full run of the page at phone size, against the stand-in platform. OUT=<folder> keeps screenshots. */
const test = require('node:test'), A = require('node:assert/strict'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright'); require('../app/engine.js'); const { fakeDays } = require('./fake-data.js'); const I = IBS;
const OUT = process.env.OUT, APP = path.join(__dirname, '../app'), JSPDF = process.env.JSPDF; let srv, br, url;
const { describe } = test;
describe('app', { concurrency: 4 }, () => {
test.before(async () => { srv = http.createServer((q, r) => { const f = path.join(APP, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(f)] }); r.end(fs.readFileSync(f)); }).listen(0); await new Promise(r => srv.once('listening', r)); url = `http://localhost:${srv.address().port}/`; br = await chromium.launch(); });
test.after(async () => { await br.close(); srv.close(); });
async function open(opt = {}) { const c = await br.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: opt.dark ? 'dark' : 'light' }); await c.addInitScript({ path: path.join(__dirname, 'mock-claude.js') });
  await c.route(/^https:/, r => /jspdf/.test(r.request().url()) && JSPDF ? r.fulfill({ path: JSPDF, contentType: 'text/javascript' }) : r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(10000); p.errors = []; p.on('pageerror', e => p.errors.push(e.stack)); p.shot = n => OUT && p.screenshot({ path: `${OUT}/${n}.png`, fullPage: !!opt.full });
  if (opt.now) await p.clock.setFixedTime(new Date(opt.now)); await p.goto(url); if (opt.seed) { await p.evaluate(d => { const o = {}; for (const [k, v] of Object.entries(d)) o['data/users/u_test/ibs/days/' + k] = v; localStorage.setItem('MOCK-SERVER', JSON.stringify(o)); }, opt.seed); await p.reload(); }
  await p.waitForSelector('#add-meal'); return p; }
const server = p => p.evaluate(() => JSON.parse(localStorage.getItem('MOCK-SERVER') || '{}')), saved = p => p.waitForFunction(() => document.getElementById('status').textContent === 'Saved');
const dayOf = async (p, d) => (await server(p))['data/users/u_test/ibs/days/' + d];
const today = () => I.logicalToday();
async function addMeal(p, text) { await p.click('#add-meal'); await p.keyboard.type(text); await p.click('[data-act=done]'); }

test('log a meal and scores, reload keeps everything, no Claude calls until asked', async () => {
  const p = await open(); await addMeal(p, 'Pasta with garlic, 2 glasses of wine'); await p.click('#b-morning'); await p.click('#b-morning-0'); await p.click('#b-evening'); await p.shot('pad'); await p.click('#b-evening-7'); await saved(p);
  await p.reload(); await p.waitForSelector('.meal-text'); A.match(await p.textContent('.meal-text'), /Pasta with garlic/); A.equal(await p.textContent('#b-morning strong'), '0'); A.equal(await p.textContent('#b-midday strong'), 'Not filled in'); A.equal(await p.textContent('#b-evening strong'), '7');
  const d = await dayOf(p, today()); A.equal(d.v, 1); A.equal(d.bloating.midday, undefined); A.equal((await p.evaluate(() => __mock.calls.length)), 0);
  await p.click('#analyse'); await p.waitForSelector('.trig', { state: 'attached' }); await saved(p); A.equal(await p.evaluate(() => __mock.calls.length), 1);
  await p.reload(); await p.waitForSelector('.trig', { state: 'attached' }); A.equal(await p.evaluate(() => __mock.calls.length), 0); A.equal(await p.locator('#analyse').count(), 0);
  // correct an ingredient, edit the meal: out of date, not re-run by itself; after re-running the correction is still there
  await p.click('summary >> nth=0'); await p.shot('analysis'); await p.click('[data-act=fix-ing]:has-text("garlic")'); await p.fill('#ing', 'garlic-infused oil'); await p.click('#ok');
  await p.click('[data-act=open]'); await p.locator('textarea').first().pressSequentially(' and rice'); await p.click('[data-act=done]'); await p.waitForSelector('text=Out of date'); A.equal(await p.evaluate(() => __mock.calls.length), 0);
  await p.click('#analyse'); await p.waitForFunction(() => !document.getElementById('analyse') && document.body.textContent.includes('All meals analysed')); const t = await p.textContent('#s-meals'); A.match(t, /garlic-infused oil/); A.match(t, /rice/); A.doesNotMatch(t, /from garlic</);
  A.match((await p.evaluate(() => __mock.calls[0])), /"wheat pasta"/); A.deepEqual(p.errors, []);
});
test('failed save keeps the text, says so, survives a reload, then saves', async () => {
  const p = await open(); await p.evaluate(() => __mock.failWrites = true); await addMeal(p, 'Lentil soup'); await p.waitForSelector('#status.err'); A.match(await p.textContent('#status'), /Not saved/); A.match(await p.textContent('.meal-text'), /Lentil/); await p.shot('failed'); A.equal(await dayOf(p, today()), undefined);
  await p.reload(); await p.waitForSelector('text=Lentil soup'); await saved(p); A.match(JSON.stringify(await dayOf(p, today())), /Lentil/); A.equal(await p.evaluate(() => localStorage.getItem('ibs-unsaved-u_test')), null); A.deepEqual(p.errors, []);
});
test('failed load never overwrites stored data', async () => {
  const s = {}; s[today()] = { v: 1, date: today(), updatedAt: 1, meals: { a: { type: 'lunch', time: '12:00', text: 'Stored lunch' } }, bloating: { morning: 4 } };
  const p = await open({ seed: s }); await p.context().addInitScript(() => { if (sessionStorage.block) __mock.failReads = true; }); await p.evaluate(() => sessionStorage.block = '1'); await p.reload(); await p.waitForSelector('text=could not be loaded'); A.equal(await p.locator('#add-meal').count(), 0); A.deepEqual(await dayOf(p, today()), s[today()]);
});
test('two devices: each save changes only its own fields; an old unsaved draft asks first', async () => {
  const p = await open(); await addMeal(p, 'First'); await saved(p); const q = await p.context().newPage(); await q.goto(url); await q.waitForSelector('text=First'); await q.click('#b-night'); await q.click('#b-night-6'); await saved(q); await p.click('#b-morning'); await p.click('#b-morning-2'); await saved(p); await p.waitForTimeout(100);
  const d = await dayOf(p, today()); A.deepEqual(d.bloating, { night: 6, morning: 2 }); A.equal(await p.textContent('#b-night strong'), '6');
  await q.close(); await p.evaluate(t => localStorage.setItem('ibs-unsaved-u_test', JSON.stringify({ ['data/users/u_test/ibs/days/' + t]: { bloating: { night: 1 }, updatedAt: 5 } })), today()); await p.reload(); await p.waitForSelector('text=Unsaved changes found'); A.equal((await dayOf(p, today())).bloating.night, 6); await p.click('text=Discard them'); A.equal((await dayOf(p, today())).bloating.night, 6); A.deepEqual(p.errors, []);
});
test('edit an old day, delete with undo and restore, copy a meal', async () => {
  const old = I.addDays(today(), -200), s = { [old]: { v: 1, date: old, updatedAt: 1, meals: { a: { type: 'lunch', time: '12:00', text: 'Old chicken rice' } }, bloating: {} } }; const p = await open({ seed: s });
  await p.fill('#pick', old); await p.waitForSelector('text=Old chicken rice'); await p.click('#b-midday'); await p.click('#b-midday-3'); await saved(p); A.equal((await dayOf(p, old)).bloating.midday, 3);
  await p.click('[data-act=open]'); await p.click('[data-act=del]'); await p.click('#yes'); await p.waitForSelector('text=Deleted the meal'); await p.click('#undo'); await saved(p); A.equal((await dayOf(p, old)).meals.a.deleted, false);
  await p.click('[data-act=open]'); await p.click('[data-act=del]'); await p.click('#yes'); await p.waitForSelector('text=Deleted the meal'); await saved(p); await p.reload(); await p.waitForSelector('text=Restore'); await p.click('text=Restore'); await saved(p); A.equal((await dayOf(p, old)).meals.a.deleted, false);
  await p.click('#tab-today'); await p.click('#tab-today'); await p.click('#copy-meal'); await p.click('.item'); await saved(p); A.match(JSON.stringify(await dayOf(p, today())), /Old chicken rice/); A.deepEqual(p.errors, []);
});
test('a tap is not lost when a save or another device redraws the screen under the finger', async () => {
  const p = await open(); await addMeal(p, 'Toast'); const b = await p.locator('#b-evening').boundingBox(); await p.mouse.move(b.x + 20, b.y + 20); await p.mouse.down(); await saved(p); await p.waitForTimeout(300); await p.mouse.up(); await p.waitForSelector('#b-evening-7'); await p.click('#b-evening-7'); await saved(p); A.equal((await dayOf(p, today())).bloating.evening, 7);
  // fast tapping, straight through the moments when saves are confirmed
  for (let i = 0; i < 24; i++) { const k = I.PERIODS[i % 4].id; await p.click('#b-' + k); await p.click(`#b-${k}-${i % 11}`); await p.waitForTimeout(37 * (i % 5)); A.equal(await p.textContent(`#b-${k} strong`), String(i % 11)); }
  await saved(p); A.deepEqual((await dayOf(p, today())).bloating, { morning: 9, midday: 10, evening: 0, night: 1 }); A.deepEqual(p.errors, []);
});
test('score buttons open clear of the bottom bar', async () => { const p = await open(); await p.setViewportSize({ width: 390, height: 640 }); await addMeal(p, 'Toast'); await p.locator('#b-night').click(); A.ok(await p.evaluate(() => document.querySelector('.padbox').getBoundingClientRect().bottom <= document.querySelector('nav').getBoundingClientRect().top)); });
test('lactase: tick and amount per meal, blank stays unanswered', async () => {
  const p = await open(); await addMeal(p, 'Milk and rice'); await saved(p); let m = Object.values((await dayOf(p, today())).meals)[0]; A.equal(m.lactase, undefined); await p.click('#analyse'); await p.waitForSelector('text=Contains lactose. Lactase taken?'); await p.click('[data-act=lactase][data-v=true]'); await saved(p); A.equal(await p.locator('text=Out of date').count(), 0);
  await p.click('[data-act=open]'); await p.locator('[data-f=lac]').pressSequentially('2 tablets'); await p.shot('lactase'); await p.click('[data-act=done]'); await saved(p); await p.reload(); await p.waitForSelector('text=Lactase taken: 2 tablets'); m = Object.values((await dayOf(p, today())).meals)[0]; A.equal(m.lactase, true); A.equal(m.lactaseAmount, '2 tablets');
  await p.click('#add-meal'); await p.click('[data-act=lactase][data-v=false]'); await p.locator('textarea').first().fill('Cheese'); await p.click('[data-act=done]'); await saved(p); A.ok(Object.values((await dayOf(p, today())).meals).some(x => x.text === 'Cheese' && x.lactase === false)); await p.waitForSelector('text=No lactase'); A.deepEqual(p.errors, []);
});
test('analyse remaining days: one request per day, stop, failure and continue', async () => {
  const s = {}, D = i => I.addDays(today(), -i), mk = (d, t) => s[d] = { v: 1, date: d, updatedAt: 1, meals: { a: { type: 'lunch', time: '12:00', text: t } }, bloating: { evening: 3 } };
  [0, 1, 2, 3, 150].forEach(i => mk(D(i), 'garlic rice day' + i)); s[D(4)] = { v: 1, date: D(4), updatedAt: 1, bloating: { night: 2 } };
  mk(D(5), 'done already'); s[D(5)].analysis = { meals: { a: { sig: I.mealSig(s[D(5)].meals.a), ingredients: [{ name: 'keep me', source: 'stated' }], triggers: [] } } };
  const p = await open({ seed: s }), n = () => p.evaluate(() => __mock.calls.length), done = async () => Object.values(await server(p)).filter(x => x.analysis?.meals?.a).length;
  await p.click('#data-btn'); await p.waitForSelector('text=Analyse 5 remaining days'); await p.shot('bulk'); A.equal(await n(), 0);
  await p.evaluate(() => __mock.claude = 'rate_limited'); await p.click('#bulk-go'); await p.waitForSelector('text=0 of 5 days analysed'); A.equal(await n(), 1, 'stops at a usage limit, no retry');
  await p.evaluate(() => { __mock.claude = 'ok'; __mock.slow = 500; }); await p.click('#bulk-go'); await p.waitForSelector('text=Day 3 of 5'); await p.click('#bulk-stop'); await p.waitForSelector('text=2 of 5 days analysed'); A.equal(await done(), 3);
  await p.evaluate(() => __mock.slow = 40); await p.click('text=Analyse 3 remaining days'); await p.waitForSelector('text=Every day with meals is analysed'); const calls = await p.evaluate(() => __mock.calls.slice(1)); A.equal(calls.length, 3 + 3); for (const c of calls) A.equal(c.match(/garlic rice day/g).length, 1, 'one day per request');
  A.equal(await done(), 6); A.equal((await dayOf(p, D(5))).analysis.meals.a.ingredients[0].name, 'keep me'); A.equal((await dayOf(p, D(150))).bloating.evening, 3); await p.click('#x1'); await p.waitForFunction(() => __mock.saved.length); A.equal(Object.values(JSON.parse(await p.evaluate(() => __mock.saved[0].data)).days).filter(d => d.analysis).length, 6); A.deepEqual(p.errors, []);
});
test('calories: hidden until opened, per meal and day, goal, graph, weight, no Claude calls', async () => {
  const seed = fakeDays(40, I.addDays(today(), -39)); let i = 0; for (const [d, x] of Object.entries(seed)) { i++; for (const a of Object.values(x.analysis.meals)) a.nutrition.kcal = 450 + (i * 37) % 330; if (i % 6 === 0) x.weight = 70 - i / 40; } delete seed[I.addDays(today(), -3)].analysis;
  const far = I.addDays(today(), -85); seed[far] = { ...structuredClone(seed[I.addDays(today(), -20)]), date: far }; delete seed[far].weight; const older = I.addDays(today(), -150); seed[older] = { v: 1, date: older, updatedAt: 1, weight: 80 }; const p = await open({ seed }), t = today(), old = I.addDays(t, -10); for (const tab of ['today', 'history', 'report']) { await p.click('#tab-' + tab); A.doesNotMatch(await p.textContent('#view'), /kcal|calorie/i); } await p.click('#tab-today'); await p.locator('details.sm summary').first().click(); A.doesNotMatch(await p.innerText('#view'), /kcal/);
  await p.click('#cal-btn'); await p.waitForSelector('#cal-chart svg'); A.equal(await p.locator('.mealbar').count(), 3); A.match(await p.textContent('#view'), /fill in: height, year of birth, sex, activity, aim/); A.equal(await p.locator('.sum').count(), 1);
  await p.fill('#cal-height', '172'); await p.fill('#cal-birthYear', '1990'); await p.click('text=Female'); await p.click('#cal-set-datakactivity-light'); await p.click('text=Keep weight'); await saved(p); await p.waitForSelector('text=Goal 1,');
  await p.fill('#cal-weight', '7'); await p.click('h2 >> nth=0'); await p.waitForSelector('text=out of range'); A.equal((await dayOf(p, t)).weight, undefined); await p.fill('#cal-weight', '69,4'); await p.click('h2 >> nth=0'); await saved(p); A.equal((await dayOf(p, t)).weight, 69.4);
  if (OUT) await p.screenshot({ path: OUT + '/cal.png', fullPage: true }); await p.fill('#pick', old); await p.waitForSelector('text=Calories on this day'); const id = await p.locator('.mealbar').first().getAttribute('data-id'); await p.locator('.mealbar').first().click(); await p.fill('#kc', '999'); await p.click('#ok'); await p.waitForSelector('text=999 kcal'); await saved(p); A.equal((await dayOf(p, old)).corrections[id].kcal, 999); await p.click('#undo'); A.equal(await p.locator('text=999 kcal').count(), 0);
  await p.click('#cal-days--90'); await p.waitForFunction(() => document.querySelectorAll('#cal-chart path').length === 40); await p.waitForSelector('text=Your weight is down'); await p.locator('#cal-chart svg').click({ position: { x: 300, y: 100 } }); await p.waitForSelector('text=Open day'); await p.click('text=Open day'); await p.fill('#pick', I.addDays(t, -3)); await p.waitForSelector('text=3 meals aren’t counted yet'); A.equal(await p.evaluate(() => __mock.calls.length), 0);
  await p.click('#cal-an'); await p.waitForFunction(() => document.querySelector('.sum')?.textContent.includes('1,800')); A.equal(await p.evaluate(() => __mock.calls.length), 1); await p.setViewportSize({ width: 320, height: 700 }); A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await p.reload(); await p.click('#cal-btn'); await p.waitForSelector('text=Goal 1,'); A.deepEqual(p.errors, []);
});
test('sleep times and stool time and quality', async () => {
  const seed = { [today()]: { v: 1, date: today(), updatedAt: 1, factors: { sleep: 6.5 }, stools: { old: { type: 3, time: '09:00' } } } }, p = await open({ seed }), f = async () => (await dayOf(p, today()));
  A.equal(await p.inputValue('#sleep'), '6.5'); await p.waitForSelector('text=Type 3: sausage with cracks'); await p.fill('#bed', '23:15'); await p.fill('#wake', '07:00'); await p.waitForSelector('text=7 h 45 min in bed');
  await p.click('text=Add stool'); await p.click('.item >> nth=5'); await p.waitForSelector('text=Type 6: mushy'); const c = p.locator('.card', { hasText: 'Type 6' }); await c.locator('input[type=time]').fill('08:10'); await c.locator('text=Urgent').click(); await c.locator('button', { hasText: 'No' }).click(); await saved(p);
  const d = await f(), s = Object.values(d.stools).find(x => x.type === 6); A.equal(s.time, '08:10'); A.equal(s.ease, 'urgent'); A.equal(s.emptied, false); A.deepEqual(d.factors, { sleep: 6.5, bed: '23:15', wake: '07:00' }); A.deepEqual(d.stools.old, { type: 3, time: '09:00' });
  await p.reload(); await p.waitForSelector('text=7 h 45 min in bed'); if (OUT) await p.screenshot({ path: OUT + '/sleep.png', fullPage: true }); await p.fill('#bed', '11:15'); await p.waitForSelector('text=Please check both times'); await p.setViewportSize({ width: 320, height: 700 }); A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); A.deepEqual(p.errors, []);
});
test('failed Claude call loses nothing; stop works; no retry by itself', async () => {
  const p = await open(); await addMeal(p, 'Milk and chicken'); await saved(p); const before = await dayOf(p, today()); await p.evaluate(() => __mock.claude = 'upstream_error'); await p.click('#analyse'); await p.waitForSelector('text=Your entries are safe'); await p.waitForTimeout(400); A.equal(await p.evaluate(() => __mock.calls.length), 1); A.deepEqual(await dayOf(p, today()), before);
  await p.evaluate(() => { __mock.claude = 'ok'; __mock.slow = 3000; }); await p.click('#analyse'); await p.click('[data-act=stop]'); await p.waitForSelector('#analyse'); A.deepEqual(await dayOf(p, today()), before);
  await p.evaluate(() => { __mock.slow = 0; }); await p.click('#analyse'); await p.waitForSelector('text=Was the milk lactose-free?'); await p.fill('.note input', 'yes'); await p.click('[data-act=answer]'); await saved(p); A.match(JSON.stringify(await dayOf(p, today())), /lactose-free\? yes/); A.deepEqual(p.errors, []);
});
test('45 made-up days: the report finds the planted trigger; PDF; failed report keeps data; export and import are identical', async () => {
  const n = 45, seed = fakeDays(n, I.addDays(today(), 1 - n)), p = await open({ seed }); await p.waitForSelector('text=Time for a backup'); await p.shot('today'); await p.click('#tab-history'); await p.shot('history'); await p.click('#tab-report'); await p.click('text=90 days');
  await p.evaluate(() => __mock.claude = 'rate_limited'); await p.click('#create'); await p.waitForSelector('text=usage limit'); A.equal(Object.keys(await server(p)).length, n); await p.evaluate(() => __mock.claude = 'ok'); await p.click('#create'); await p.waitForSelector('.lede'); await saved(p);
  A.match(await p.textContent('.card'), /Garlic|garlic/); A.match(await p.textContent('.hbar'), /garlic|fructans/i); A.doesNotMatch(await p.textContent('#view'), /made up/); await p.shot('report'); if (OUT) await p.screenshot({ path: OUT + '/report-full.png', fullPage: true });
  if (JSPDF) { await p.click('[data-act=pdf]'); await p.waitForFunction(() => __mock.saved.length); const f = await p.evaluate(() => __mock.saved.pop()); A.match(f.filename, /\.pdf$/); if (OUT) fs.writeFileSync(OUT + '/report.pdf', Buffer.from(f.data.split(',')[1], 'base64')); }
  await p.click('#data-btn'); await p.shot('backup'); await p.click('#x2'); await p.waitForFunction(() => __mock.saved.length); A.match((await p.evaluate(() => __mock.saved.pop())).data, /garlic/); await p.click('#data-btn'); await p.click('#x1'); await p.waitForFunction(() => __mock.saved.length); const file = (await p.evaluate(() => __mock.saved.pop())).data, a = await server(p);
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForSelector('#add-meal'); await p.setInputFiles('#import-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(file) }); await p.waitForSelector('#go'); await p.shot('import'); A.equal(Object.keys(await server(p)).length, 0, 'nothing saved before confirming'); await p.click('#go'); await p.waitForSelector('text=Import finished', { timeout: 20000 });
  const b = await server(p), data = o => Object.fromEntries(Object.entries(o).filter(([k]) => /days|reports/.test(k))); A.deepEqual(data(b), data(a)); A.equal(Object.keys(data(b)).length, n + 1);
  await p.setInputFiles('#import-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(file) }); await p.waitForSelector('text=Nothing to import'); A.deepEqual(p.errors, []);
});
test('after midnight; dark; narrow; script in a meal is text; no storage', async () => {
  let p = await open({ now: '2026-06-02T01:20:00', dark: true }); await p.waitForSelector('text=after midnight'); await addMeal(p, '<img src=x onerror=window.bad=1>'); await saved(p); A.ok(await dayOf(p, '2026-06-01')); A.equal(await p.evaluate(() => window.bad), undefined); await p.click('#add-meal'); await p.shot('dark');
  for (const w of [320, 360, 720]) { await p.setViewportSize({ width: w, height: 800 }); A.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at ' + w); }
  const small = await p.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 40).map(b => b.textContent)); A.deepEqual(small, []); A.deepEqual(p.errors, []);
  p = await (await br.newContext()).newPage(); await p.goto(url); await p.waitForSelector('text=Your log can’t be opened here');
});
});
