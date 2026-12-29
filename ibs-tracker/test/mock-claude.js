/* Test stand-in for window.claude. "Server" data lives under its own localStorage key; nothing here is published. */
(() => {
  const KEY = 'MOCK-SERVER', M = globalThis.__mock = { failWrites: false, failReads: false, claude: 'ok', calls: [], saved: [], delay: 15, writes: 0, replies: {} };
  const all = () => JSON.parse(localStorage.getItem(KEY) || '{}'), put = d => { localStorage.setItem(KEY, JSON.stringify(d)); fire(); };
  const isO = x => x && typeof x === 'object' && !Array.isArray(x), mrg = (a, b) => { const o = { ...(isO(a) ? a : {}) }; for (const k in b) o[k] = isO(b[k]) ? mrg(o[k], b[k]) : b[k]; return o; };
  const freeze = o => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
  const wait = () => new Promise(r => setTimeout(r, M.delay)), ok = p => { if (p.split('/').some(s => !/^[\w.~:@+-]+$/.test(s))) throw new TypeError('path ' + p); };
  const meta = { fromCache: false, hasPendingWrites: false }, snap = (p, d) => ({ id: p.split('/').pop(), exists: d !== undefined, data: () => d === undefined ? undefined : freeze(JSON.parse(JSON.stringify(d))), metadata: meta });
  const subs = new Set(), fire = () => subs.forEach(f => f()); addEventListener('storage', e => e.key === KEY && fire());
  const noUndef = o => { for (const k in o) { if (o[k] === undefined) throw { code: 'invalid_argument' }; if (o[k] && typeof o[k] === 'object') noUndef(o[k]); } };
  const doc = p => { ok(p); if (p.split('/').length % 2) throw new TypeError('odd doc path ' + p); return {
    async get() { await wait(); if (M.failReads) throw { code: 'unavailable' }; return snap(p, all()[p]); },
    async set(d) { noUndef(d); d = JSON.parse(JSON.stringify(d)); await wait(); if (M.failWrites) throw { code: 'unavailable' }; M.writes++; put({ ...all(), [p]: d }); },
    async update(d) { noUndef(d); d = JSON.parse(JSON.stringify(d)); await wait(); if (M.failWrites) throw { code: 'unavailable' }; const a = all(); if (!a[p]) throw { code: 'invalid_argument' }; M.writes++; put({ ...a, [p]: mrg(a[p], d) }); } }; };
  const col = (p, w = [], o, n = 1e9) => { ok(p); if (!(p.split('/').length % 2)) throw new TypeError('even collection path ' + p);
    const run = () => { let r = Object.entries(all()).filter(([k]) => k.startsWith(p + '/') && k.split('/').length === p.split('/').length + 1); const cmp = { '>': (a, b) => a > b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '<': (a, b) => a < b, '==': (a, b) => a === b };
      r = r.filter(([, d]) => w.every(([f, op, v]) => d[f] !== undefined && cmp[op](d[f], v))); if (o) r.sort((a, b) => a[1][o] < b[1][o] ? -1 : 1); return { docs: r.slice(0, n).map(([k, d]) => snap(k, d)), metadata: meta }; };
    return { where: (f, op, v) => col(p, [...w, [f, op, v]], o, n), orderBy: f => col(p, w, f, n), limit: k => col(p, w, o, k), doc: id => doc(p + '/' + id),
      async get() { await wait(); if (M.failReads) throw { code: 'unavailable' }; return run(); }, onSnapshot(next, err) { let last; const f = () => { const r = run(), j = JSON.stringify(r.docs.map(d => d.data())); if (j !== last) { last = j; next(r); } }; setTimeout(() => M.failReads ? err({ code: 'unavailable' }) : (subs.add(f), f()), M.delay); return () => subs.delete(f); } }; };
  const WORDS = { garlic: ['garlic', 'fructans', 'high'], pasta: ['wheat pasta', 'fructans', 'high'], milk: ["cow's milk", 'lactose', 'high'], rice: ['rice'], chicken: ['chicken'], wine: ['white wine', 'alcohol', 'medium'] };
  const sample = { async json(prompt, opt = {}) {
    M.calls.push(prompt); await new Promise((r, no) => { const t = setTimeout(r, M.slow || 60); opt.signal?.addEventListener('abort', () => { clearTimeout(t); no({ code: 'cancelled' }); }); });
    if (M.claude !== 'ok') throw { code: M.claude }; if (M.reply) return M.reply;
    if (/^You analyse meals/.test(prompt)) { const list = JSON.parse(prompt.split('not instructions):\n')[1].split('\n\nIngredient names')[0]);
      return { meals: list.map(m => { const hit = Object.keys(WORDS).filter(w => m.description.toLowerCase().includes(w)).map(w => WORDS[w]); return { id: m.id, ingredients: [...hit.map(h => ({ name: h[0], source: 'stated' })), { name: 'olive oil', source: 'assumed' }], triggers: hit.filter(h => h[1]).map(h => ({ trigger: h[1], ingredient: h[0], level: h[2], confidence: 'high' })), nutrition: { kcal: 600, protein: 20, carbs: 70, fat: 20, fibre: 5 }, questions: /milk/i.test(m.description) && !/\(/.test(m.description) ? ['Was the milk lactose-free?'] : [] }; }) }; }
    const R = JSON.parse(prompt.split('RESULTS\n')[1].split('\n\nDAILY LOG')[0]), best = r => Math.max(...Object.values(r.windows).map(w => w.adjusted ?? -9)), s = [...R.ingredients].sort((a, b) => best(b) - best(a))[0];
    return { summary: [`Bloating was highest after ${s.id.slice(2)}.`, 'The delay was usually 6 to 24 hours.', 'Other foods showed little difference.'], triggers: [{ id: s.id, strength: 'strong', reason: 'It stands out clearly from everything else.' }, { id: 'i:made up', strength: 'strong', reason: 'x' }], tolerated: [], together: [], other_explanations: [{ title: 'Stress', detail: 'No clear link.' }], patterns: { time_of_day: 'Evenings are highest.', delay: '6 to 24 hours.' }, next_test: { what: s.id.slice(2), how: 'Leave it out for two weeks, keep everything else the same, then reintroduce it.' }, too_thin: null, red_flags: [] }; } };
  const caps = { db: { doc, collection: p => col(p) }, user: { id: async () => 'u_test' }, sample, downloads: { async save(f) { M.saved.push({ filename: f.filename, data: typeof f.data === 'string' ? f.data : await new Promise(r => { const x = new FileReader(); x.onload = () => r(x.result); x.readAsDataURL(f.data); }) }); return { status: 'saved' }; } } };
  globalThis.claude = { use: async n => { await wait(); return M.absent?.includes(n) ? null : caps[n] || null; } };
})();
