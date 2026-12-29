/* Storage. One record per day. Every save sends only the fields that changed ("patch"),
   so a stale or half-loaded screen can never overwrite the rest of a day.
   Unsaved patches are kept on the device until storage confirms them. */
class Store {
  constructor(db, uid, { onChange, onStatus, onConflict, storage }) {
    this.db = db; this.root = `data/users/${uid}/ibs`; this.key = 'ibs-unsaved-' + uid;
    this.docs = new Map(); this.onChange = onChange; this.onStatus = onStatus; this.onConflict = onConflict; this.ls = storage;
    this.confirmed = false; this.error = null; this.delay = 4000; this.months = new Set();
    let held = {}; try { held = JSON.parse(this.ls.getItem(this.key) || '{}'); } catch { /* storage may be blocked */ }
    for (const [path, patch] of Object.entries(held)) if (IBS.isObj(patch)) Object.assign(this.entry(path), { pending: patch, check: true });
  }
  day(date) { return `${this.root}/days/${date}`; }
  report(id) { return `${this.root}/reports/${id}`; }
  entry(path) { let e = this.docs.get(path); if (!e) this.docs.set(path, e = { path, base: null, exists: undefined, pending: null, inflight: null, running: null }); return e; }
  view(path) { const e = this.docs.get(path); if (!e) return null; let v = e.base; for (const p of [e.inflight, e.pending]) if (p) v = IBS.merge(v || {}, p); return v; }
  known(path) { return this.docs.get(path)?.exists !== undefined; }
  loaded(date) { return date >= this.liveFrom ? this.liveReady : this.known(this.day(date)) || this.months.has(date.slice(0, 7)); }
  busy() { return [...this.docs.values()].some(e => e.pending || e.inflight); }

  take(path, snap) {       // a record as storage reports it; an unconfirmed copy never replaces a confirmed one
    const e = this.entry(path), cached = snap.metadata?.fromCache;
    if (cached && (e.exists !== undefined || !snap.exists)) { if (e.exists === undefined && snap.exists) e.base = snap.data(); return; }
    if (snap.exists) { e.base = snap.data(); if (!cached) e.exists = true; } else { e.exists = false; e.base = null; }
  }

  start(liveFrom) {
    this.liveFrom = liveFrom; this.liveReady = false; this.liveCached = false;
    this.db.collection(this.root + '/days').where('date', '>=', liveFrom).onSnapshot(q => {
      const seen = new Set();
      for (const s of q.docs) { this.take(this.day(s.id), q.metadata.fromCache && !s.metadata?.fromCache ? { exists: s.exists, data: () => s.data(), metadata: q.metadata } : s); seen.add(this.day(s.id)); }
      if (!q.metadata.fromCache) {
        for (const e of this.docs.values()) if (e.path.startsWith(this.root + '/days/') && e.path.slice(-10) >= liveFrom && !seen.has(e.path) && !e.inflight) { e.exists = false; e.base = null; }
        this.liveReady = true; this.loadError = null;
      } else if (q.docs.length) this.liveCached = true;
      this.onChange();
    }, err => { this.loadError = err; this.onChange(); });
    this.load(this.root).then(() => this.onChange(), () => {});
    for (const e of this.docs.values()) if (e.pending) this.flush(e.path);
  }
  async load(path) { const s = await this.db.doc(path).get(); this.take(path, s); if (s.metadata?.fromCache && !s.exists) throw { code: 'unavailable' }; return this.view(path); }

  /* Read a whole collection in pages. `confirmed` is false if storage could not vouch for every page. */
  async page(kind, field, from) {
    let last = from, confirmed = true; const ids = [];
    for (;;) {
      let q = this.db.collection(`${this.root}/${kind}`).orderBy(field).limit(100);
      if (last !== undefined) q = q.where(field, ids.length ? '>' : '>=', last);
      const s = await q.get(); if (s.metadata?.fromCache) confirmed = false;
      for (const d of s.docs) { const path = `${this.root}/${kind}/${d.id}`; this.take(path, s.metadata?.fromCache ? { exists: true, data: () => d.data(), metadata: s.metadata } : d); ids.push(d.id); }
      if (s.docs.length < 100) break;
      const next = s.docs.at(-1).data()?.[field]; if (next === last || next === undefined) break; last = next;
    }
    return { ids, confirmed };
  }
  async days(from) {
    const { ids, confirmed } = await this.page('days', 'date', from || '0000'), all = new Set(ids), out = {};
    for (const e of this.docs.values()) { const m = /\/days\/(.{10})$/.exec(e.path); if (m && (!from || m[1] >= from) && (e.pending || e.inflight || e.exists)) all.add(m[1]); }
    for (const d of [...all].sort()) { const v = this.view(this.day(d)); if (v) out[d] = v; }
    return { days: out, confirmed };
  }
  async allReports() {
    const { ids, confirmed } = await this.page('reports', 'createdAt', 0), all = new Set(ids), out = {};
    for (const e of this.docs.values()) { const m = /\/reports\/([^/]+)$/.exec(e.path); if (m && (e.pending || e.inflight || e.exists)) all.add(m[1]); }
    for (const id of all) out[id] = this.view(this.report(id));
    return { reports: out, confirmed };
  }
  async month(ym) {
    if (this.months.has(ym) || ym + '-01' >= this.liveFrom) return;
    const s = await this.db.collection(this.root + '/days').where('date', '>=', ym + '-01').where('date', '<=', ym + '-31').get();
    for (const d of s.docs) this.take(this.day(d.id), d);
    if (s.metadata?.fromCache) throw { code: 'unavailable' };
    this.months.add(ym);
  }

  edit(path, patch, { stamp = true, now = false } = {}) {
    const e = this.entry(path);
    e.pending = IBS.merge(e.pending || {}, stamp ? { ...patch, updatedAt: Date.now() } : patch);
    this.keep(); clearTimeout(e.timer);
    if (now) return this.flush(path);
    e.timer = setTimeout(() => this.flush(path), 600); this.onStatus();
  }
  keep() {
    const held = {}; for (const e of this.docs.values()) { const p = e.inflight || e.pending ? IBS.merge(e.inflight || {}, e.pending || {}) : null; if (p) held[e.path] = p; if (e.conflict) held[e.path] = e.conflict; }
    try { Object.keys(held).length ? this.ls.setItem(this.key, JSON.stringify(held)) : this.ls.removeItem(this.key); } catch { /* the text stays on screen regardless */ }
  }
  flush(path) {          // resolves true once storage has confirmed everything for this record
    const e = this.entry(path); clearTimeout(e.timer);
    return e.running ||= this.run(e).finally(() => { e.running = null; });
  }
  async run(e) {
    let ok = true;
    while (e.pending) {
      e.inflight = e.pending; e.pending = null; this.onStatus();
      try {
        const sent = await this.write(e); if (sent === false) { e.inflight = null; this.keep(); this.onStatus(); return false; }
        e.base = IBS.merge(e.base || {}, e.inflight); e.exists = true; e.inflight = null; this.confirmed = true; this.error = null; this.delay = 4000;
      } catch (err) {
        e.pending = IBS.merge(e.inflight, e.pending || {}); e.inflight = null; this.error = err || { code: 'unavailable' }; ok = false;
        if (!['quota_exceeded', 'revoked', 'not_granted', 'invalid_argument', 'capability_disabled', 'capability_removed'].includes(this.error.code)) { clearTimeout(this.timer); this.timer = setTimeout(() => this.retry(), this.delay); this.delay = Math.min(this.delay * 2, 60000); }
        this.keep(); this.onStatus(); return ok;
      }
      this.keep(); this.onStatus();
    }
    return ok;
  }
  async write(e) {
    const ref = this.db.doc(e.path);
    const fresh = async () => { const s = await ref.get(); if (s.metadata?.fromCache) throw { code: 'unavailable' }; this.take(e.path, s); return s.exists; };
    if (e.check) {       // text left unsaved on an earlier visit: do not put it over something newer from another device
      const there = await fresh(); e.check = false;
      if (there && (e.base.updatedAt || 0) > (e.inflight.updatedAt || 0)) { e.conflict = IBS.merge(e.inflight, e.pending || {}); e.pending = null; this.onConflict(e); return false; }
    }
    if (e.exists === true) {
      try { return await ref.update(e.inflight); } catch (err) { if (err?.code !== 'invalid_argument' || await fresh()) throw err; }
    } else if (await fresh()) return ref.update(e.inflight);
    const date = /\/days\/(.{10})$/.exec(e.path)?.[1];
    return ref.set({ v: IBS.VERSION, ...(date ? { date } : {}), ...IBS.merge(e.base || {}, e.inflight) });
  }
  resolve(e, keepMine) { const p = e.conflict; e.conflict = null; if (keepMine) this.edit(e.path, p, { now: true }); else { this.keep(); this.onStatus(); } this.onChange(); }
  retry() { clearTimeout(this.timer); return Promise.all([...this.docs.values()].filter(e => e.pending).map(e => this.flush(e.path))); }
}
globalThis.Store = Store;
