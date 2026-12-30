/* The screens. State lives in S; records live in the store. Claude is called only from analyse() and createReport(). */
{
const E = IBS, { esc, nice } = Report, $ = id => document.getElementById(id), view = $('view');
const S = { tab: 'today', date: E.logicalToday(), wasToday: true, open: null, draft: null, pad: null, month: null, ready: false, fatal: null, job: null, jobErr: {}, reports: null, report: null, period: '30', repJob: null, repErr: null, more: false, slow: false, conflicts: [] };
let store = null, sampleP, downloadsP, toastT;
const use = n => globalThis.claude?.use ? Promise.resolve(globalThis.claude.use(n)).catch(() => null) : Promise.resolve(null);
const today = () => E.logicalToday(), nowT = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const day = (d = S.date) => store?.view(store.day(d)) || {};
const settings = () => store?.view(store.root) || {};
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const bucket = v => v <= 0 ? 0 : Math.ceil(v / 2);
const edit = (patch, d = S.date) => store.edit(store.day(d), patch);
const guessType = t => { const m = E.minutes(t); return m >= 300 && m < 660 ? 'breakfast' : m >= 660 && m < 900 ? 'lunch' : m >= 1050 && m < 1320 ? 'dinner' : 'snack'; };
const USUAL = { breakfast: '08:00', lunch: '12:30', dinner: '19:00', snack: '16:00', drink: '16:00' };
const late = t => { const m = E.minutes(t); return m != null && m < 360; };
const lateNote = t => late(t) ? `<p class="quiet">${esc(t)} counts as the night that follows ${nice(S.date, { weekday: 'long' })}, so early on ${nice(E.addDays(S.date, 1), { weekday: 'long' })}.</p>` : '';

/* ---------- messages ---------- */
const COPY = { rate_limited: 'Claude is busy or your usage limit is reached. Try again later.', session_expired: 'You are signed out. Sign in to Claude, then try again.', not_granted: 'Claude isn’t allowed for this page. Reload the page and choose Allow when asked.', sampling_disabled: 'Claude isn’t available for this account.', invalid_json: 'Claude’s answer could not be read. Try again.', refused: 'Claude declined this request. Rephrase the entry, then try again.', prompt_too_large: 'There is too much text for one request. Choose a shorter period.', cancelled: '', none: 'Claude isn’t available in this view. Open the page from claude.ai while signed in.' };
const claudeErr = e => (e?.code in COPY ? COPY[e.code] : 'Claude could not be reached. Check your connection, then try again.');
function toast(text, undo) { const t = $('toast'); t.hidden = false; t.innerHTML = `<span>${esc(text)}</span>${undo ? '<button id="undo">Undo</button>' : ''}`; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 9000 : 5000); if (undo) $('undo').onclick = () => { t.hidden = true; undo(); render(); }; }
function dialog(html) { const d = $('dlg'); d.innerHTML = html; if (!d.open) d.showModal(); return d; }
const closeDlg = () => $('dlg').open && $('dlg').close();
function ask(title, body, yes, danger) { return new Promise(ok => { const d = dialog(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row"><button class="grow" id="no">Cancel</button><button class="grow ${danger ? 'danger' : 'main'}" id="yes">${esc(yes)}</button></div>`); let r = false; $('yes').onclick = () => { r = true; d.close(); }; $('no').onclick = () => d.close(); d.addEventListener('close', () => ok(r), { once: true }); }); }

let busySince = 0, busyT;
function status() {
  const s = $('status'); s.className = ''; clearTimeout(busyT); if (!store) { s.textContent = ''; return; }
  if (!store.busy()) { busySince = 0; s.textContent = store.confirmed ? 'Saved' : ''; return; }
  if (store.error) { s.className = 'err'; const c = store.error.code; s.innerHTML = `<span>${c === 'quota_exceeded' ? 'Not saved: storage is full. Export a backup.' : c === 'revoked' || c === 'not_granted' ? 'Not saved: storage was disconnected. Reload the page.' : 'Not saved. Your entry is kept on this device.'}</span><button data-act="retry">Try again</button>`; return; }
  busySince ||= Date.now(); if (Date.now() - busySince > 12000) { s.className = 'err'; s.textContent = 'Still not saved. Your entry is kept on this device.'; return; }
  s.textContent = 'Saving…'; busyT = setTimeout(status, 12100 - (Date.now() - busySince));
}

/* ---------- drawing, without disturbing a field in use ---------- */
let dirty = false;
const typing = () => { const a = document.activeElement; return a && view.contains(a) && /^(TEXTAREA|INPUT)$/.test(a.tagName); };
let pressed = false, pressT;                     // redrawing under a finger would swallow the tap
addEventListener('pointerdown', () => { clearTimeout(pressT); pressed = true; pressT = setTimeout(release, 3000); }, true);
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { clearTimeout(pressT); pressT = setTimeout(release, 80); }, true);
function release() { pressed = false; if (dirty && !typing()) render(); }
function refresh() { if (typing() || pressed) { dirty = true; return; } render(); }          // for changes that arrive from outside
view.addEventListener('focusout', () => setTimeout(() => { if (dirty && !typing() && !pressed) render(); }, 150));
function render() {
  $('cal-btn').toggleAttribute('aria-current', S.tab === 'cal'); dirty = false; const f = document.activeElement?.id, y = scrollY, open = new Set([...view.querySelectorAll('details[open]')].map(d => d.id));
  for (const t of ['today', 'history', 'report']) { const b = $('tab-' + t); t === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }
  if (S.fatal) { $('head').innerHTML = ''; view.innerHTML = `<div class="note"><p><b>Your log can’t be opened here.</b></p><p>${esc(S.fatal)}</p></div>`; return; }
  ({ today: drawToday, history: drawHistory, report: drawReport, cal: drawCal })[S.tab]();
  for (const d of view.querySelectorAll('details')) if (open.has(d.id)) d.open = true;
  if (f && document.activeElement?.id !== f) $(f)?.focus({ preventScroll: true });
  scrollTo(0, y); status();
}

/* ---------- Today ---------- */
const pad = (key, v, label) => S.pad !== key ? '' : `<div class="padbox" role="group" aria-label="${esc(label)}"><p>${esc(label)}, 0 to 10</p>${[...Array(11).keys()].map(n => `<button id="${key}-${n}" class="v${bucket(n)}" data-act="score" data-k="${key}" data-v="${n}">${n}</button>`).join('')}<button data-act="score" data-k="${key}" data-v="">${v == null ? 'Close' : 'Clear'}</button></div>`;
const segs = (act, list, cur, extra = '') => `<div class="seg">${list.map(([v, l]) => `<button id="${act}-${extra.replace(/\W/g, '')}-${v}" data-act="${act}" data-v="${v}" ${extra} aria-pressed="${String(cur) === String(v) && cur != null}">${l}</button>`).join('')}</div>`;

/* The date bar, and what to show while a day is not there yet. Returns true when the day can be drawn. */
function dayHead() {
  const isToday = S.date === today();
  $('head').innerHTML = `<div class="dates"><button data-act="step" data-v="-1" id="prev" aria-label="Previous day">‹</button><label>${nice(S.date, { weekday: 'short', day: 'numeric', month: 'long' })}<small>${isToday ? 'Today' : S.date === E.addDays(today(), -1) ? 'Yesterday' : S.date.slice(0, 4)}, tap to change</small><input type="date" id="pick" aria-label="Choose a day" max="${today()}" value="${S.date}"></label><button data-act="step" data-v="1" id="next" aria-label="Next day" ${S.date >= today() ? 'disabled' : ''}>›</button></div>`;
  if (!store) return void (view.innerHTML = `<p class="quiet pad">${S.slow ? 'This is taking longer than usual. Check your connection and that you are signed in to Claude.' : 'Opening your log…'}</p>`);
  const known = store.loaded(S.date);
  if (!known && !store.view(store.day(S.date))) return void (view.innerHTML = store.loadError || S.dayErr ? `<div class="note"><p><b>This day could not be loaded.</b> Nothing was changed.</p><button data-act="reload-day">Try again</button></div>` : `<p class="quiet pad">${S.slow ? 'Your entries can’t be reached yet. Still trying.' : 'Loading this day…'}</p>`);
  return true;
}
function drawToday() {
  if (!dayHead()) return; const isToday = S.date === today(), dd = day(), known = store.loaded(S.date);
  const b = E.logicalToday() !== E.dateStr(new Date()) && isToday ? `<p class="quiet">It’s after midnight. Entries still belong to ${nice(S.date, { weekday: 'long' })} until 06:00.</p>` : '';
  view.innerHTML = conflictBox() + backupBox() + (known ? '' : '<p class="quiet">Showing the copy on this device while your entries load.</p>') + b +
    `<section id="s-meals">${mealsHtml(dd)}</section><section id="s-sym">${symHtml(dd)}</section><section id="s-sleep">${sleepHtml(dd)}</section><section id="s-fac">${facHtml(dd)}</section>`;
}
const conflictBox = () => S.conflicts.map((e, i) => `<div class="note"><p><b>Unsaved changes found on this device${/days/.test(e.path) ? ' for ' + nice(e.path.slice(-10)) : ''}.</b> This record was changed later from somewhere else. Which should be kept?</p><div class="row"><button data-act="conflict" data-i="${i}" data-v="1">Add my unsaved changes</button><button class="link" data-act="conflict" data-i="${i}" data-v="">Discard them</button></div></div>`).join('');
function backupBox() {
  if (!store.liveReady || S.snooze) return ''; const last = settings().lastBackupAt, first = Math.min(...[...store.docs.values()].filter(e => /\/days\//.test(e.path) && e.base).map(e => E.dayNo(e.path.slice(-10)))), nowD = E.dayNo(today());
  if (last ? Date.now() - last <= 14 * 864e5 : !(nowD - first > 14)) return '';
  return `<div class="note"><p><b>Time for a backup.</b> ${last ? `Your last one was ${Math.floor((Date.now() - last) / 864e5)} days ago.` : 'You haven’t made one yet.'}</p><div class="row"><button data-act="export">Export backup</button><button class="link" data-act="snooze">Later</button></div></div>`;
}

function mealCard(dd, m, isNew) {
  const editing = S.open === m.id;
  if (!editing) return `<div class="card"><button class="meal-top" id="top-${esc(m.id)}" data-act="open" data-id="${esc(m.id)}" aria-label="Edit this meal"><b>${esc(m.time || 'No time')}</b><span>${cap(esc(m.type))}${m.portion && m.portion !== 'normal' ? ', ' + esc(m.portion) : ''}</span><span>Edit</span></button><p class="meal-text">${esc(m.text)}</p>${m.lactase === true ? `<p class="quiet">Lactase taken${m.lactaseAmount ? ': ' + esc(m.lactaseAmount) : ''}</p>` : m.lactase === false ? '<p class="quiet">No lactase</p>' : ''}${analysisHtml(dd, m)}</div>`;
  return `<div class="card">${segs('mtype', E.MEAL_TYPES.map(t => [t, cap(t)]), m.type, `data-id="${esc(m.id)}"`)}
  <label class="quiet" for="text-${esc(m.id)}">What you ate or drank, in any language</label><textarea id="text-${esc(m.id)}" data-f="text" data-id="${esc(m.id)}" placeholder="Pasta with cream sauce, garlic, 2 glasses of white wine">${esc(m.text)}</textarea>
  <div class="row" style="margin-top:10px"><label for="time-${esc(m.id)}">Time</label><input class="grow" type="time" id="time-${esc(m.id)}" data-f="time" data-id="${esc(m.id)}" value="${esc(m.time || '')}"></div>${m.guessed ? '<p class="quiet">Usual time for this meal. Change it if needed: the report depends on it.</p>' : ''}${lateNote(m.time)}
  <div class="row"><span class="quiet">Portion, optional</span></div>${segs('portion', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']], m.portion, `data-id="${esc(m.id)}"`)}
  <div class="field"><span>Lactase taken?<small>Lactose counts only if you choose No</small></span>${segs('lactase', [[true, 'Yes'], [false, 'No']], m.lactase, `data-id="${esc(m.id)}"`)}</div>${m.lactase === true ? `<div class="row" style="margin-bottom:12px"><label for="lac-${esc(m.id)}">Amount</label><input class="grow" id="lac-${esc(m.id)}" data-f="lac" data-id="${esc(m.id)}" maxlength="40" placeholder="2 tablets, or 9000 units" value="${esc(m.lactaseAmount || '')}"></div>` : ''}
  <div class="row"><button class="main grow" data-act="done">Done</button>${isNew ? '<button class="link" data-act="drop">Cancel</button>' : `<button class="link danger" data-act="del" data-k="meals" data-id="${esc(m.id)}">Delete</button>`}</div></div>`;
}
function mealsHtml(dd) {
  let ms = E.meals(dd); const o = S.open && dd.meals?.[S.open]; if (o && !o.deleted && !ms.some(m => m.id === S.open)) ms = [...ms, { ...o, id: S.open }];
  const st = E.analysisState(dd), isToday = S.date === today(), gone = Object.entries(dd.meals || {}).filter(([, m]) => m?.deleted), name = isToday ? 'Analyse today’s food' : 'Analyse this day’s food', busy = S.job;
  return `<h2>Meals</h2>${ms.map(m => mealCard(dd, m)).join('')}${S.draft ? mealCard(dd, S.draft, true) : ''}
  ${S.draft ? '' : `<div class="row"><button class="main grow wide" id="add-meal" data-act="add">Add meal</button><button style="min-height:52px" data-act="copy" id="copy-meal">Copy earlier</button></div>`}
  ${ms.length && !S.draft ? `<div style="margin-top:10px">${busy ? `<div class="card row between"><span>${busy.date === S.date ? 'Claude is reading your meals…' : `Claude is reading ${nice(busy.date)}…`}</span><button data-act="stop">Stop</button></div>` :
    st === 'ok' ? '<p class="quiet">All meals analysed.</p>' : `${st === 'stale' ? '<p class="quiet">A meal changed after the analysis, so it is out of date.</p>' : ''}<button class="wide" id="analyse" data-act="analyse">${st === 'stale' ? 'Analyse again' : name}</button>`}${S.jobErr[S.date] ? `<div class="note" role="alert">${esc(S.jobErr[S.date])} Your entries are safe.</div>` : ''}</div>` : ''}
  ${gone.map(([id, m]) => `<p class="quiet">Deleted: ${esc((m.text || '').slice(0, 40))} <button class="link" data-act="restore" data-k="meals" data-id="${esc(id)}">Restore</button></p>`).join('')}`;
}
function analysisHtml(dd, m) {
  const e = E.effective(dd, m.id), st = E.mealState(dd, m); if (!e) return ''; const id = `data-id="${esc(m.id)}"`;
  return `<div class="an">${st === 'stale' ? '<p><b>Out of date:</b> <span class="quiet">you edited this meal after the analysis.</span></p>' : ''}
  ${e.questions.map((q, i) => `<div class="note"><p>${esc(q)}</p><div class="row"><input class="grow" id="ans-${esc(m.id)}-${i}" aria-label="${esc(q)}" placeholder="Your answer"><button data-act="answer" ${id} data-i="${i}">Add to meal</button></div></div>`).join('')}
  ${m.lactase == null && e.triggers.some(t => t.trigger === 'lactose' && t.level !== 'low') ? `<div class="field"><span>Contains lactose. Lactase taken?</span>${segs('lactase', [[true, 'Yes'], [false, 'No']], null, id)}</div>` : ''}
  <details class="sm" id="an-${esc(m.id)}"><summary>${e.triggers.length ? 'Possible triggers: ' + esc([...new Set(e.triggers.map(t => t.trigger))].join(', ')) : 'No likely triggers'}</summary>
  ${e.triggers.map(t => `<button class="trig" data-act="fix-trig" ${id} data-k="${esc(t.key)}"><span><em>${cap(esc(t.trigger))}</em> from ${esc(t.ingredient)}</span><span>${cap(esc(t.level))}</span><small>${t.mine ? 'Corrected by you' : 'Confidence: ' + esc(t.confidence)}</small></button>`).join('')}
  <button class="link" data-act="fix-trig" ${id} data-k="">Add trigger</button>
  <h4>Ingredients. Outlined ones are assumed. Tap to correct.</h4><div class="chips">${e.ingredients.map(i => `<button class="${i.source === 'assumed' ? 'assumed' : ''}" data-act="fix-ing" ${id} data-k="${esc(i.key)}">${esc(i.name)}${i.source === 'assumed' ? '<span hidden> (assumed)</span>' : ''}${i.mine ? ' ✓' : ''}</button>`).join('')}<button class="link" data-act="fix-ing" ${id} data-k="">Add</button></div>
  </details></div>`;
}

function symHtml(dd) {
  const list = E.symptoms(dd), st = E.stools(dd), own = (settings().custom || []).filter(x => !E.SYMPTOMS.includes(x)), cur = S.pad?.startsWith('b-') ? E.PERIODS.find(p => 'b-' + p.id === S.pad) : null;
  const gone = ['symptoms', 'stools'].flatMap(k => Object.entries(dd[k] || {}).filter(([, x]) => x?.deleted).map(([id, x]) => [k, id, x.name || 'stool type ' + x.type]));
  return `<h2>Gas</h2><div class="bloat">${E.PERIODS.map(p => { const v = E.bloat(dd, p.id); return `<button id="b-${p.id}" class="${v == null ? 'none' : 'v' + bucket(v)}" data-act="pad" data-k="b-${p.id}" aria-expanded="${S.pad === 'b-' + p.id}"><span>${p.label}</span><small>${p.hours}</small><strong>${v ?? 'Not filled in'}</strong></button>`; }).join('')}</div>
  ${cur ? pad(S.pad, E.bloat(dd, cur.id), cur.label + ' gas') : ''}
  <div class="field"><label for="worst">Time it was worst<small>Optional</small></label><input type="time" id="worst" data-f="worst" value="${esc(dd.worstTime || '')}"></div>
  <h2 style="margin-top:22px">Other symptoms</h2>
  ${list.map(s => `<div class="card"><div class="row between"><b>${cap(esc(s.name))}</b><button class="link danger" data-act="del" data-k="symptoms" data-id="${esc(s.id)}">Delete</button></div><div class="row"><button class="grow ${s.severity == null ? '' : 'v' + bucket(s.severity)}" id="s-${esc(s.id)}" data-act="pad" data-k="s-${esc(s.id)}" aria-expanded="${S.pad === 's-' + s.id}">${s.severity == null ? 'Set severity' : 'Severity ' + s.severity}</button><input class="grow" type="time" aria-label="Time of ${esc(s.name)}" id="st-${esc(s.id)}" data-f="stime" data-k="symptoms" data-id="${esc(s.id)}" value="${esc(s.time || '')}"></div>${pad('s-' + s.id, s.severity, cap(s.name) + ' severity')}${s.time ? lateNote(s.time) : '<p class="quiet">Without a time, this can’t be linked to a meal.</p>'}</div>`).join('')}
  <div class="chips">${[...E.SYMPTOMS, ...own].map(n => `<button data-act="add-sym" data-v="${esc(n)}">${cap(esc(n))}</button>`).join('')}<button data-act="own-sym">My own…</button>${list.length ? '' : `<button data-act="none-sym" id="none-sym" aria-pressed="${dd.noOther === true}">None today</button>`}</div>
  ${list.length ? '' : '<p class="quiet">“None today” tells the report you had no other symptoms. Left blank, the day counts as not filled in.</p>'}
  <h2 style="margin-top:26px">Stool</h2>
  ${st.map(s => { const x = `data-id="${esc(s.id)}"`; return `<div class="card"><div class="row between"><b>Type ${esc(s.type)}: ${BRISTOL[s.type - 1]?.toLowerCase() || ''}</b><button class="link danger" data-act="del" data-k="stools" ${x}>Delete</button></div>
  <div class="field num"><label for="st-${esc(s.id)}">Time</label><input type="time" id="st-${esc(s.id)}" data-f="stime" data-k="stools" ${x} value="${esc(s.time || '')}"></div>
  <div class="field full"><span>How it passed</span>${segs('st-ease', [['easy', 'Easy'], ['straining', 'Straining'], ['urgent', 'Urgent']], s.ease, x)}</div>
  <div class="field"><span>Felt fully emptied?</span>${segs('st-emptied', [[true, 'Yes'], [false, 'No']], s.emptied, x)}</div></div>`; }).join('')}
  ${S.pad === 'stool' ? `<p class="quiet">Pick the closest type (Bristol scale). 3 and 4 are typical.</p><div>${BRISTOL.map((t, i) => `<button class="item" data-act="add-stool" data-v="${i + 1}"><span><b>${i + 1}</b> &nbsp;${t}</span></button>`).join('')}<button class="link" data-act="pad" data-k="stool">Close</button></div>` : '<button data-act="pad" data-k="stool">Add stool</button>'}
  ${gone.map(([k, id, n]) => `<p class="quiet">Deleted: ${esc(n)} <button class="link" data-act="restore" data-k="${k}" data-id="${esc(id)}">Restore</button></p>`).join('')}`;
}
const BRISTOL = ['Separate hard lumps', 'Lumpy sausage', 'Sausage with cracks', 'Smooth, soft sausage', 'Soft blobs, clear edges', 'Mushy, ragged edges', 'Watery, no solid pieces'];
const hm = h => { const m = Math.round(h * 60), r = m % 60; return `${Math.floor(m / 60)} h${r ? ` ${r} min` : ''}`; };
function sleptText(f) { const h = E.inBed(f); return h == null ? 'Fill in both times to see how long.' : h > 16 ? `That makes ${hm(h)}, so it isn’t used. Please check both times.` : `${hm(h)} in bed.`; }
function sleepHtml(dd) {
  const f = dd.factors || {}, prev = nice(E.addDays(S.date, -1), { weekday: 'long' }), cur = nice(S.date, { weekday: 'long' });
  return `<h2>Sleep</h2><p class="quiet">The night from ${prev} to ${cur}</p>
  <div class="field num"><label for="bed">Went to bed</label><input type="time" id="bed" data-f="bed" value="${esc(f.bed || '')}"></div>
  <div class="field num"><label for="wake">Woke up</label><input type="time" id="wake" data-f="wake" value="${esc(f.wake || '')}"></div>
  <p class="quiet" id="slept" role="status">${sleptText(f)}</p>
  <div class="field num"><label for="sleep">Hours actually slept<small>Optional, if you lay awake</small></label><input id="sleep" data-f="sleep" inputmode="decimal" autocomplete="off" placeholder="7.5" value="${esc(f.sleep ?? '')}"></div>`;
}
function facHtml(dd) {
  const f = dd.factors || {}, n = Object.entries(f).filter(([k, x]) => !['sleep', 'bed', 'wake'].includes(k) && x != null && x !== '').length, yn = (k, l, s) => `<div class="field"><span>${l}${s ? `<small>${s}</small>` : ''}</span>${segs('fac', [[true, 'Yes'], [false, 'No']], f[k], `data-k="${k}"`)}</div>`, flags = E.redFlags({ [S.date]: dd });
  return `<details id="factors"><summary>Other factors<small>${n ? n + ' filled in' : 'Optional'}</small></summary>
  <div class="field"><span>Stress</span><button id="f-stress" class="${f.stress == null ? '' : 'v' + bucket(f.stress)}" data-act="pad" data-k="f-stress" aria-expanded="${S.pad === 'f-stress'}">${f.stress ?? 'Not filled in'}</button>${pad('f-stress', f.stress, 'Stress')}</div>
  <div class="field full"><span>Exercise</span>${segs('fac', [['none', 'None'], ['light', 'Light'], ['moderate', 'Moderate'], ['hard', 'Hard']], f.exercise, 'data-k="exercise"')}</div>
  ${yn('meds', 'Medication or supplements')}<div class="field full"><input id="medsText" data-f="medsText" aria-label="Which medication or supplements" placeholder="Which, and when" value="${esc(f.medsText || '')}"></div>
  ${yn('period', 'Period')}${yn('illness', 'Illness')}
  <div class="field full"><label for="note">Note</label><textarea id="note" data-f="note">${esc(f.note || '')}</textarea></div></details>
  <div id="flag">${flagHtml(flags)}</div>`;
}
const flagHtml = fl => fl.length ? `<div class="note"><p><b>You mentioned: ${esc(fl.map(x => x.label.toLowerCase()).join(', '))}.</b> ${esc(Report.DOCTOR)}</p></div>` : '';

/* ---------- History ---------- */
function drawHistory() {
  S.month ||= S.date.slice(0, 7); const ym = S.month, first = ym + '-01', lead = (new Date(first + 'T12:00').getDay() + 6) % 7, t = today(), n = new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
  $('head').innerHTML = `<div class="dates"><button data-act="mon" data-v="-1" aria-label="Previous month">‹</button><label style="cursor:default">${nice(first, { month: 'long' })}<small>${ym.slice(0, 4)}</small></label><button data-act="mon" data-v="1" aria-label="Next month" ${ym >= t.slice(0, 7) ? 'disabled' : ''}>›</button></div>`;
  if (!store) return void (view.innerHTML = '<p class="quiet pad">Opening your log…</p>');
  if (first < store.liveFrom && !store.months.has(ym) && !S.monErr) store.month(ym).then(refresh, () => { S.monErr = true; refresh(); });
  let c = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<span>${d}</span>`).join('') + '<span></span>'.repeat(lead);
  for (let i = 1; i <= n; i++) { const d = `${ym}-${String(i).padStart(2, '0')}`, x = day(d), w = E.worst(x), any = E.hasEntries(x), inc = any && !E.complete(x) && d < t, an = E.meals(x).length && E.analysisState(x) !== 'ok';
    c += `<button data-act="goto" data-v="${d}" class="${w == null ? 'blank' : 'v' + bucket(w)} ${d === t ? 'now' : ''}" ${d > t ? 'disabled' : ''} aria-label="${nice(d)}: ${w == null ? 'gas not filled in' : 'worst gas ' + w}${inc ? ', incomplete' : ''}${an ? ', food not analysed' : ''}">${i}<span class="marks" style="color:inherit">${inc ? '<i class="ring"></i>' : ''}${an ? '<i class="sq"></i>' : ''}</span></button>`; }
  const loading = first < store.liveFrom ? !store.months.has(ym) : !store.liveReady;
  view.innerHTML = `<section><div class="cal">${c}</div>${S.monErr ? '<div class="note"><p>This month could not be loaded.</p><button data-act="mon" data-v="0">Try again</button></div>' : loading ? '<p class="quiet">Loading…</p>' : ''}
  <div class="legend"><span>Worst gas</span>${['0', '1–2', '3–4', '5–6', '7–8', '9–10'].map((l, i) => `<span><i class="sw v${i}"></i>${l}</span>`).join('')}</div>
  <div class="legend"><span><i class="ring"></i>Incomplete: no meal, or a gas score missing</span><span><i class="sq"></i>Food not analysed, or out of date</span></div></section>`;
}

/* ---------- Report ---------- */
let ro;
function drawReport() {
  $('head').innerHTML = `<p class="h2">${S.report ? 'Report' : 'Reports'}</p>`; ro?.disconnect();
  if (!store) return void (view.innerHTML = '<p class="quiet pad">Opening your log…</p>');
  const r = S.report && store.view(store.report(S.report));
  if (r) {
    view.innerHTML = `<div class="row" style="padding-top:12px"><button data-act="rep-back">All reports</button><button data-act="pdf">Save as PDF to print</button></div>${Report.html(r)}<button class="link danger" data-act="rep-del">Delete this report</button>`;
    ro = new ResizeObserver(() => { const b = $('daily'); if (b && b.dataset.w !== String(b.clientWidth)) { b.dataset.w = b.clientWidth; Report.draw(b, $('daily-tip'), r.stats); } }); ro.observe($('daily')); return;
  }
  if (S.reports === null) loadReports();
  const all = [...store.docs.values()].filter(e => /\/reports\//.test(e.path)).map(e => store.view(e.path)).filter(x => x?.stats).sort((a, b) => b.createdAt - a.createdAt), list = all.filter(x => !x.deleted), gone = all.filter(x => x.deleted);
  view.innerHTML = conflictBox() + `<section><h2>New report</h2>${segs('period', [['14', '14 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All']], S.period)}
  ${S.repJob ? `<div class="card row between"><span>${esc(S.repJob.text)}</span><button data-act="rep-stop">Stop</button></div>` : '<button class="main wide" id="create" data-act="create">Create report</button>'}
  ${S.repErr ? `<div class="note" role="alert">${esc(S.repErr)}</div>` : ''}<p class="quiet">The figures are calculated on this page. Claude then explains them, which can take a minute or two.</p></section>
  <section><h2>Saved reports</h2>${list.map(x => `<button class="item" data-act="rep-open" data-v="${esc(x.id)}"><span>${nice(E.dateStr(new Date(x.createdAt)))}<br><small>${nice(x.stats.from)} to ${nice(x.stats.to)}</small></span><span aria-hidden="true">›</span></button>`).join('') || `<p class="quiet">${S.reports === 'ready' ? 'None yet. A first report needs about two weeks of meals and gas scores.' : S.reports === 'error' ? 'Saved reports could not be loaded. <button class="link" data-act="rep-load">Try again</button>' : 'Loading…'}</p>`}
  ${gone.map(x => `<p class="quiet">Deleted report of ${nice(E.dateStr(new Date(x.createdAt)))} <button class="link" data-act="rep-restore" data-v="${esc(x.id)}">Restore</button></p>`).join('')}</section>`;
}
function loadReports() { S.reports = 'loading'; store.allReports().then(() => { S.reports = 'ready'; if (S.tab === 'report') refresh(); }, () => { S.reports = 'error'; if (S.tab === 'report') refresh(); }); }

async function createReport() {
  if (S.repJob) return; const ctl = new AbortController(), say = t => { if (S.repJob) { S.repJob.text = t; if (S.tab === 'report' && !S.report) refresh(); } };
  S.repErr = null; S.repJob = { ctl, text: 'Reading your entries…' }; render();
  const stop = m => { S.repJob = null; S.repErr = m || null; refresh(); };
  try {
    const to = today(), n = +S.period, from0 = n ? E.addDays(to, 1 - n) : null, got = await store.days(from0 && E.addDays(from0, -2)); if (ctl.signal.aborted) return stop();
    const days = got.days, dates = Object.keys(days).filter(d => E.hasEntries(days[d]) && d <= to), from = from0 || dates[0]; if (!dates.length) return stop('There are no entries in this period yet.');
    const inside = dates.filter(d => d >= from), todo = inside.filter(d => E.meals(days[d]).some(m => !E.usable(days[d], m)));
    if (!inside.some(d => E.worst(days[d]) != null)) return stop('There are no gas scores in this period, so there is nothing to compare.');
    if (todo.length === inside.filter(d => E.meals(days[d]).length).length) return stop('No meals in this period are analysed yet. Open a day, then tap “Analyse this day’s food”.');
    if (todo.length && !await ask('Some days aren’t analysed', `${todo.length} ${todo.length === 1 ? 'day has' : 'days have'} meals that aren’t analysed: ${todo.slice(0, 8).map(d => nice(d, { day: 'numeric', month: 'short' })).join(', ')}${todo.length > 8 ? ' and more' : ''}. They can’t be used in the comparison.`, 'Create anyway')) return stop();
    const stats = E.stats(days, from, to), log = E.dailyLog(days, from, to), sample = await sampleP; if (!sample) return stop(COPY.none);
    say('Claude is reading the results…');
    const reply = await sample.json(E.reportPrompt(stats, log), { modelTier: 'complex', cache: false, signal: ctl.signal, onText: () => S.repJob?.text !== 'Claude is writing…' && say('Claude is writing…') });
    const ai = E.readReport(reply, stats, log), id = uid('r'), inPeriod = Object.fromEntries(inside.map(d => [d, days[d]]));
    store.edit(store.report(id), { v: E.VERSION, id, createdAt: Date.now(), period: S.period, stats, ai, flags: [...E.redFlags(inPeriod), ...(w => w ? [{ id: 'weight', label: `Weight down ${w.pct}% without weight loss being your aim`, dates: [w.from, w.to] }] : [])(E.weightDrop(inPeriod, settings().calorie?.aim))] }, { now: true });
    S.repJob = null; if (S.tab === 'report') { S.report = id; document.activeElement?.blur(); render(); scrollTo(0, 0); } else toast('Your report is ready.');
  } catch (e) { const m = claudeErr(e); stop(m && m + ' Your entries are safe.'); }
}

/* ---------- Claude: one day's food ---------- */
/* One day, one request. Returns null when all went well, or an error code. */
async function analyseDay(date, ctl) {
  const asked = E.meals(day(date)); if (!asked.length) return null; delete S.jobErr[date];
  try {
    const sample = await sampleP; if (!sample) throw { code: 'none' }; if (ctl.signal.aborted) throw { code: 'cancelled' };
    const known = [...new Set([...(settings().names || []), ...[...store.docs.values()].filter(e => /\/days\//.test(e.path)).flatMap(e => Object.values(store.view(e.path)?.corrections || {}).flatMap(c => Object.values(c.ing || {}).map(o => o?.name && E.cleanName(o.name)).filter(Boolean)))])];
    const reply = await sample.json(E.foodPrompt({ meals: Object.fromEntries(asked.map(m => [m.id, m])) }, known), { cache: false, signal: ctl.signal });
    const got = E.readFood(reply, asked, known);
    edit({ analysis: { at: Date.now(), meals: got.meals } }, date);
    if (got.names.length !== (settings().names || []).length) store.edit(store.root, { v: E.VERSION, names: got.names.slice(-800) });
    if (got.missing) { S.jobErr[date] = `Claude left out ${got.missing} ${got.missing === 1 ? 'meal' : 'meals'}. Try again.`; return 'missing'; }
    return null;
  } catch (e) { const m = claudeErr(e); if (m) S.jobErr[date] = m; return e?.code || 'unknown'; }
}
async function analyse() {
  if (S.job || !E.meals(day()).length) return; const date = S.date, ctl = new AbortController();
  S.job = { date, ctl }; delete S.jobErr[date]; render(); await analyseDay(date, ctl); S.job = null; refresh();
}
/* Every remaining day, one after the other, each with its own request and saved before the next one starts.
   Started only by the button in the Backup window. A failed day is never retried by itself. */
const todoDays = days => Object.keys(days).filter(d => d <= today() && E.meals(days[d]).length && E.analysisState(days[d]) !== 'ok').sort();
async function analyseRest(list) {
  if (S.job || !list.length) return; const ctl = new AbortController(), failed = []; let done = 0, stop = '', row = 0;
  S.bulkMsg = ''; S.job = { ctl, date: list[0], bulk: true, n: 0, total: list.length };
  for (const d of list) {
    Object.assign(S.job, { date: d, n: done + failed.length + 1 }); drawBulk(); refresh();
    const err = await analyseDay(d, ctl);
    if (ctl.signal.aborted) { stop = 'Stopped.'; break; }
    if (!err) { row = 0; done++; if (!await store.flush(store.day(d))) { stop = 'Stopped, because the last result isn’t saved yet. It is kept on this device.'; break; } continue; }
    failed.push(d); if (!['invalid_json', 'refused', 'missing'].includes(err) && (err !== 'upstream_error' || ++row > 1)) { stop = 'Stopped. ' + claudeErr({ code: err }); break; }
  }
  const left = list.length - done; S.job = null;
  S.bulkMsg = [stop, `${done} of ${list.length} ${list.length === 1 ? 'day' : 'days'} analysed and kept.`, left ? `Still to do: ${(failed.length ? failed : list.slice(done)).slice(0, 6).map(x => nice(x, { day: 'numeric', month: 'short' })).join(', ')}${left > 6 ? ' and more' : ''}. Press the button again to continue.` : ''].filter(Boolean).join(' ');
  if ($('bulk')) checkBulk(); else toast(S.bulkMsg); refresh();
}
function drawBulk() {
  const box = $('bulk'), j = S.job; if (!box) return;
  if (j) { box.innerHTML = `<div class="card row between"><span>${j.bulk ? `Day ${j.n} of ${j.total}: ${nice(j.date, { day: 'numeric', month: 'short' })}` : 'Claude is reading a day…'}</span><button id="bulk-stop">Stop</button></div><p class="quiet">You can close this window, but keep the app open. Finished days are kept.</p>`; $('bulk-stop').onclick = () => j.ctl.abort(); return; }
  const n = S.todo?.length, msg = S.bulkMsg ? `<p role="status">${esc(S.bulkMsg)}</p>` : '';
  box.innerHTML = msg + (S.todo === null ? '<p class="quiet">Checking which days still need analysing…</p>' : S.todo === false ? '<p class="quiet">Could not check which days still need analysing.</p>' : n ? `<button class="wide" id="bulk-go">Analyse ${n} remaining ${n === 1 ? 'day' : 'days'}</button><p class="quiet">Do this before exporting, so the file includes them. Claude reads each day separately, one request per day, so this can take a while and uses your Claude allowance.</p>` : '<p class="quiet">Every day with meals is analysed.</p>');
  if (n) $('bulk-go').onclick = () => analyseRest(S.todo);
}
async function checkBulk() { S.todo = null; drawBulk(); try { S.todo = todoDays((await store.days()).days); } catch { S.todo = false; } drawBulk(); }
function fixIng(id, key) {
  const e = E.effective(day(), id), cur = e.ingredients.find(i => i.key === key), date = S.date;
  dialog(`<h2>${cur ? 'Correct ingredient' : 'Add ingredient'}</h2><label for="ing">Name, in English if you can</label><input id="ing" list="names" value="${esc(cur?.name || '')}" autocomplete="off"><datalist id="names">${(settings().names || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist><p class="quiet">Your correction stays, even if you analyse this meal again.</p><div class="row"><button class="main grow" id="ok">Save</button>${cur ? '<button class="danger" id="rm">Not in this meal</button>' : ''}<button class="link" id="no">Cancel</button></div>`);
  const put = (k, o) => { const old = day(date).corrections?.[id]?.ing?.[k] || { op: null, name: null }; edit({ corrections: { [id]: { ing: { [k]: o } } } }, date); closeDlg(); render(); toast('Corrected.', () => edit({ corrections: { [id]: { ing: { [k]: { op: null, name: null, ...old } } } } }, date)); };
  $('no').onclick = closeDlg; $('ok').onclick = () => { const n = E.cleanName($('ing').value); if (!n) return closeDlg(); if (cur && n === cur.name && cur.source === 'stated') return closeDlg(); const o = day(date).corrections?.[id]?.ing?.[key]; put(cur ? key : E.keyOf(n), { op: cur && o?.op !== 'add' ? 'edit' : 'add', name: n }); };
  if (cur) $('rm').onclick = () => put(key, { op: 'remove', name: null });
}
function fixTrig(id, key) {
  const e = E.effective(day(), id), cur = e.triggers.find(t => t.key === key), date = S.date, ings = [...new Set([...(cur ? [cur.ingredient] : []), ...e.ingredients.map(i => i.name), 'whole meal'])], opt = (l, v) => l.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
  dialog(`<h2>${cur ? 'Correct trigger' : 'Add trigger'}</h2><label for="tg">Trigger</label><select id="tg">${opt(E.TRIGGERS, cur?.trigger)}</select><label for="ti">Ingredient responsible</label><select id="ti">${opt(ings, cur?.ingredient)}</select><label for="tl">Likely level</label><select id="tl">${opt(E.LEVELS, cur?.level || 'medium')}</select><p class="quiet">Your correction stays, even if you analyse this meal again.</p><div class="row"><button class="main grow" id="ok">Save</button>${cur ? '<button class="danger" id="rm">Not a trigger</button>' : ''}<button class="link" id="no">Cancel</button></div>`);
  const put = (k, o) => { const none = { op: null, trigger: null, ingredient: null, level: null }, old = day(date).corrections?.[id]?.trig?.[k] || none; edit({ corrections: { [id]: { trig: { [k]: { ...none, ...o } } } } }, date); closeDlg(); render(); toast('Corrected.', () => edit({ corrections: { [id]: { trig: { [k]: { ...none, ...old } } } } }, date)); };
  $('no').onclick = closeDlg; $('ok').onclick = () => { const o = { op: 'set', trigger: $('tg').value, ingredient: $('ti').value, level: $('tl').value }; put(cur ? key : E.keyOf(o.trigger + '|' + o.ingredient), o); };
  if (cur) $('rm').onclick = () => put(key, { op: 'remove', trigger: cur.trigger, ingredient: cur.ingredient });
}

/* ---------- copy a meal ---------- */
async function copyMeal() {
  const d = dialog('<h2>Copy an earlier meal</h2><input id="find" type="search" placeholder="Search" aria-label="Search meals"><div id="found" style="margin-top:12px"><p class="quiet">Loading…</p></div><button class="link" id="no">Close</button>'); $('no').onclick = closeDlg;
  let all; try { all = (await store.days(E.addDays(today(), -365))).days; } catch { all = Object.fromEntries([...store.docs.keys()].filter(p => /\/days\//.test(p)).map(p => [p.slice(-10), store.view(p)])); }
  if (!d.open || !$('found')) return; const seen = new Set(), list = [];
  for (const dt of Object.keys(all).sort().reverse()) for (const m of E.meals(all[dt]).reverse()) { const k = E.cleanName(m.text) + m.type; if (!seen.has(k)) { seen.add(k); list.push({ dt, m }); } }
  const show = () => { const q = $('find').value.toLowerCase(), f = list.map((x, i) => [x, i]).filter(([x]) => (x.m.text + ' ' + x.m.type).toLowerCase().includes(q)).slice(0, 40); $('found').innerHTML = f.map(([x, i]) => `<button class="item" data-i="${i}"><span>${esc(x.m.text.slice(0, 140))}<br><small>${cap(esc(x.m.type))}, ${nice(x.dt, { day: 'numeric', month: 'short' })}</small></span></button>`).join('') || '<p class="quiet">No meals found.</p>'; };
  $('find').oninput = show; show();
  $('found').onclick = ev => { const b = ev.target.closest('[data-i]'); if (!b) return; const { dt, m } = list[+b.dataset.i], src = all[dt], id = uid('m'), isToday = S.date === today(), nm = { type: m.type, time: isToday ? nowT() : m.time || USUAL[m.type], text: m.text, portion: m.portion || null, createdAt: Date.now() }, patch = { meals: { [id]: nm } };
    if (E.mealState(src, m) === 'ok') { patch.analysis = { meals: { [id]: { ...E.clone(src.analysis.meals[m.id]), sig: E.mealSig(nm) } } }; if (src.corrections?.[m.id]) patch.corrections = { [id]: E.clone(src.corrections[m.id]) }; }
    const date = S.date; edit(patch, date); closeDlg(); render(); toast(`Copied at ${nm.time}.`, () => edit({ meals: { [id]: { deleted: true } } }, date)); };
}

/* ---------- backup ---------- */
async function save(filename, data) {
  const dl = await downloadsP; if (!dl) { toast('Files can’t be saved in this view. Open the page in a browser.'); return false; }
  try { await dl.save({ filename, data }); return true; } catch (e) { toast(e?.code === 'declined' ? 'Not saved.' : e?.code === 'host_unavailable' ? 'This app can’t save files. Open the page in a browser.' : 'The file could not be saved. Try again.'); return false; }
}
async function everything() { await store.retry(); await store.load(store.root).catch(() => {}); const [d, r] = [await store.days(), await store.allReports()]; return { days: d.days, reports: r.reports, settings: settings(), confirmed: d.confirmed && r.confirmed }; }
async function exportAs(kind) {
  closeDlg(); toast('Collecting your entries…'); let a; try { a = await everything(); } catch { return toast('Your entries could not be read, so no file was made. Try again.'); }
  if (!Object.keys(a.days).length) return toast('There is nothing to export yet.');
  const name = `food-log-${E.dateStr(new Date())}`;
  const ok = kind === 'csv' ? await save(name + '.csv', E.toCSV(a.days)) : await save(name + '.json', JSON.stringify(E.makeBackup(a.settings, a.days, a.reports, new Date().toISOString()), null, 1));
  if (!ok) return; if (!a.confirmed) return toast('Saved, but storage was slow to answer. Export again later to be sure it is complete.');
  if (kind === 'json') store.edit(store.root, { v: E.VERSION, lastBackupAt: Date.now() }); toast(`${Object.keys(a.days).length} days exported.`); render();
}
function dataMenu() {
  const last = settings().lastBackupAt;
  dialog(`<h2>Backup</h2><p class="quiet">${last ? 'Last backup: ' + nice(E.dateStr(new Date(last))) : 'No backup yet.'} Keep the file somewhere private.</p><div id="bulk"></div><button class="wide main" id="x1">Export backup</button><p class="quiet">Everything, in one file this app can read back.</p><button class="wide" id="x2">Export CSV</button><p class="quiet">Your days as a spreadsheet, without reports.</p><button class="wide" id="x3">Import backup</button><p class="quiet">Shows what will change before anything is saved.</p><button class="link" id="no">Close</button>`);
  if (!S.job) S.bulkMsg = ''; checkBulk(); $('x1').onclick = () => exportAs('json'); $('x2').onclick = () => exportAs('csv'); $('x3').onclick = () => { closeDlg(); $('import-file').click(); }; $('no').onclick = closeDlg;
}
$('import-file').onchange = async ev => {
  const file = ev.target.files[0]; ev.target.value = ''; if (!file) return; let bak, cur;
  try { bak = E.readBackup(await file.text()); } catch (e) { dialog(`<h2>Can’t import this file</h2><p>${esc(e.message)}</p><button class="wide" id="no">Close</button>`); $('no').onclick = closeDlg; return; }
  dialog('<h2>Comparing…</h2>'); try { cur = await everything(); if (!cur.confirmed || store.busy()) throw 0; } catch { dialog('<h2>Can’t import right now</h2><p>Your current entries could not be read completely. Nothing was changed. Try again when you are online.</p><button class="wide" id="no">Close</button>'); $('no').onclick = closeDlg; return; }
  let prefer = false;
  const show = () => { const p = E.planImport(cur, bak, prefer), short = l => l.slice(0, 12).map(d => nice(d)).join(', ') + (l.length > 12 ? ` and ${l.length - 12} more` : '');
    dialog(`<h2>Import backup</h2><p><b>${p.newDays.length}</b> new ${p.newDays.length === 1 ? 'day' : 'days'}${p.newDays.length ? `: <span class="quiet">${short(p.newDays)}</span>` : ''}</p><p><b>${p.changedDays.length}</b> existing ${p.changedDays.length === 1 ? 'day differs' : 'days differ'}</p>${p.changedDays.slice(0, 30).map(c => `<p class="quiet">${nice(c.date)}: ${c.added} added, ${c.conflicts.length} different${c.conflicts.length ? ' (' + esc([...new Set(c.conflicts.map(x => x.split('.')[0]))].join(', ')) + ')' : ''}</p>`).join('')}<p><b>${p.newReports.length}</b> new ${p.newReports.length === 1 ? 'report' : 'reports'}</p><p><b>${p.same}</b> ${p.same === 1 ? 'day is' : 'days are'} the same</p>
    ${p.conflicts ? `<h3>Where both have a different value</h3>${segs('pref', [['', 'Keep the app’s'], ['1', 'Use the backup’s']], prefer ? '1' : '')}` : ''}<p class="quiet">Nothing in the app is deleted.</p><div class="row"><button class="grow" id="no">Cancel</button><button class="main grow" id="go" ${p.writes.length ? '' : 'disabled'}>${p.writes.length ? 'Import' : 'Nothing to import'}</button></div>`);
    for (const b of $('dlg').querySelectorAll('[data-act=pref]')) b.onclick = () => { prefer = b.dataset.v === '1'; show(); };
    $('no').onclick = closeDlg;
    $('go').onclick = async () => { let n = 0; const total = p.writes.length; $('go').disabled = $('no').disabled = true;
      for (const w of p.writes) { $('go').textContent = `${n} of ${total}`; const path = w.kind === 'day' ? store.day(w.id) : w.kind === 'report' ? store.report(w.id) : store.root;
        let ok = false; for (let i = 0; i < 4 && !ok; i++) { ok = i ? await store.flush(path) : await store.edit(path, w.whole || w.patch, { stamp: !w.whole, now: true }); if (!ok) await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
        if (!ok) { closeDlg(); render(); return toast(`Import stopped after ${n} of ${total}. Import the same file again to finish.`); } n++; }
      closeDlg(); render(); toast(`Import finished: ${n} ${n === 1 ? 'record' : 'records'} saved.`); }; };
  show();
};

const { drawCal, calInput, calActions } = Calories({ S, E, $, view, esc, nice, day, settings, today, edit, segs, cap, dialog, closeDlg, toast, dayHead, refresh, render: () => render(), store: () => store });

/* ---------- actions ---------- */
function commitDraft(text) { const { id, edited, guessed, ...m } = S.draft; if (!edited && S.date === today()) m.time = nowT(); S.draft = null; S.open = id; edit({ meals: { [id]: { ...m, text } } }); }
function setMeal(id, patch) { if (S.draft?.id === id) Object.assign(S.draft, patch); else edit({ meals: { [id]: patch } }); }
async function openDay(d) { if (!E.validDate(d) || d > today()) return; S.date = d; S.wasToday = d === today(); S.open = S.pad = S.draft = S.dayErr = null; try { sessionStorage.setItem('ibs-date', S.wasToday ? '' : d); } catch { } render(); scrollTo(0, 0); if (store && d < store.liveFrom) { try { await store.load(store.day(d)); } catch { S.dayErr = true; } if (S.date === d) refresh(); } }
const A = {
  tab: b => { const n = b.dataset.v; if (n === 'today' && S.tab === 'today') return openDay(today()); S.tab = n; S.report = null; S.monErr = false; if (n === 'history') S.month = S.date.slice(0, 7); render(); scrollTo(0, 0); },
  step: b => openDay(E.addDays(S.date, +b.dataset.v)), goto: b => { S.tab = 'today'; openDay(b.dataset.v); }, 'reload-day': () => { store.loadError ? location.reload() : openDay(S.date); },
  mon: b => { S.monErr = false; const [y, m] = S.month.split('-').map(Number), d = new Date(y, m - 1 + +b.dataset.v, 1); S.month = E.dateStr(d).slice(0, 7); render(); },
  add: () => { const isToday = S.date === today(), time = nowT(), type = guessType(time); S.pad = null; S.draft = { id: uid('m'), type, time: isToday ? time : USUAL[type], text: '', portion: null, createdAt: Date.now(), guessed: !isToday }; S.open = S.draft.id; render(); $('text-' + S.open)?.focus(); },
  drop: () => { S.draft = S.open = null; render(); }, open: b => { S.draft = null; S.open = b.dataset.id; S.pad = null; render(); }, done: () => { S.open = S.draft = null; document.activeElement?.blur(); render(); },
  mtype: b => { const p = { type: b.dataset.v }, d = S.draft; if (d?.guessed && !d.edited) p.time = USUAL[p.type]; setMeal(b.dataset.id, p); render(); }, portion: b => { const m = S.draft?.id === b.dataset.id ? S.draft : day().meals[b.dataset.id]; setMeal(b.dataset.id, { portion: m.portion === b.dataset.v ? null : b.dataset.v }); render(); },
  lactase: b => { const { id } = b.dataset, v = b.dataset.v === 'true', m = S.draft?.id === id ? S.draft : day().meals[id]; setMeal(id, { lactase: m.lactase === v ? null : v }); render(); },
  copy: copyMeal, analyse, stop: () => S.job?.ctl.abort(), answer: b => { const m = day().meals[b.dataset.id], q = E.effective(day(), b.dataset.id).questions[+b.dataset.i], a = $(`ans-${b.dataset.id}-${b.dataset.i}`).value.trim(); if (!a) return; edit({ meals: { [b.dataset.id]: { text: `${m.text.trim()} (${q} ${a})` } } }); document.activeElement?.blur(); render(); },
  'fix-ing': b => fixIng(b.dataset.id, b.dataset.k), 'fix-trig': b => fixTrig(b.dataset.id, b.dataset.k),
  pad: b => { S.pad = S.pad === b.dataset.k ? null : b.dataset.k; render(); showPad(); },
  score: b => { const k = b.dataset.k, v = b.dataset.v === '' ? null : +b.dataset.v, id = k.slice(2), dd = day(), set = x => edit(k[0] === 'b' ? { bloating: { [id]: x } } : k[0] === 's' ? { symptoms: { [id]: { severity: x } } } : { factors: { stress: x } }), old = (k[0] === 'b' ? dd.bloating?.[id] : k[0] === 's' ? dd.symptoms?.[id]?.severity : dd.factors?.stress) ?? null;
    S.pad = null; if (v !== old) { set(v); if (v === null) toast('Cleared: not filled in.', () => set(old)); } render(); $(k)?.focus({ preventScroll: true }); },
  'add-sym': b => addSym(b.dataset.v), 'none-sym': () => { edit({ noOther: day().noOther === true ? null : true }); render(); },
  'own-sym': () => { dialog('<h2>Add your own symptom</h2><input id="own" aria-label="Symptom" maxlength="40"><div class="row"><button class="main grow" id="ok">Add</button><button class="link" id="no">Cancel</button></div>'); $('no').onclick = closeDlg; $('ok').onclick = () => { const n = E.cleanName($('own').value); closeDlg(); if (!n) return; const c = settings().custom || []; if (!E.SYMPTOMS.includes(n) && !c.includes(n)) store.edit(store.root, { v: E.VERSION, custom: [...c, n] }); addSym(n); }; },
  'add-stool': b => { edit({ stools: { [uid('b')]: { type: +b.dataset.v, time: S.date === today() ? nowT() : null, createdAt: Date.now() } } }); S.pad = null; render(); },
  del: async b => { const { k, id } = b.dataset, date = S.date, what = { meals: 'meal', symptoms: 'symptom', stools: 'stool entry' }[k]; if (!await ask(`Delete this ${what}?`, 'You can undo it or restore it later.', 'Delete', true)) return; edit({ [k]: { [id]: { deleted: true } } }, date); S.open = null; render(); toast(`Deleted the ${what}.`, () => edit({ [k]: { [id]: { deleted: false } } }, date)); },
  'st-ease': b => { const { id, v } = b.dataset; edit({ stools: { [id]: { ease: day().stools[id].ease === v ? null : v } } }); render(); }, 'st-emptied': b => { const { id } = b.dataset, v = b.dataset.v === 'true'; edit({ stools: { [id]: { emptied: day().stools[id].emptied === v ? null : v } } }); render(); },
  restore: b => { edit({ [b.dataset.k]: { [b.dataset.id]: { deleted: false } } }); render(); },
  fac: b => { const k = b.dataset.k, raw = b.dataset.v, v = raw === 'true' ? true : raw === 'false' ? false : raw; edit({ factors: { [k]: day().factors?.[k] === v ? null : v } }); render(); },
  period: b => { S.period = b.dataset.v; render(); }, create: createReport, 'rep-stop': () => { S.repJob?.ctl.abort(); }, 'rep-open': b => { S.report = b.dataset.v; render(); scrollTo(0, 0); }, 'rep-back': () => { S.report = null; render(); scrollTo(0, 0); }, 'rep-load': () => { S.reports = null; render(); },
  'rep-del': async () => { const id = S.report; if (!await ask('Delete this report?', 'You can undo it or restore it later.', 'Delete', true)) return; store.edit(store.report(id), { deleted: true }); S.report = null; render(); toast('Deleted the report.', () => store.edit(store.report(id), { deleted: false })); }, 'rep-restore': b => { store.edit(store.report(b.dataset.v), { deleted: false }); render(); },
  pdf: async b => { b.disabled = true; const r = store.view(store.report(S.report)); try { const f = await Report.pdf(r); await save(`food-report-${E.dateStr(new Date(r.createdAt))}.pdf`, f); } catch { toast('The PDF could not be made. Check your connection, then try again.'); } b.disabled = false; },
  data: () => store && dataMenu(), cal: () => { S.tab = 'cal'; S.report = null; render(); scrollTo(0, 0); }, ...calActions, export: () => exportAs('json'), snooze: () => { S.snooze = true; render(); }, retry: () => store.retry(), conflict: b => { const e = S.conflicts.splice(+b.dataset.i, 1)[0]; store.resolve(e, !!b.dataset.v); render(); },
};
function addSym(name) { const id = uid('s'); edit({ noOther: null, symptoms: { [id]: { name, severity: null, time: S.date === today() ? nowT() : null, createdAt: Date.now() } } }); S.pad = 's-' + id; render(); showPad(); }
/* Keep the score buttons clear of the bottom bar. */
function showPad() { const p = view.querySelector('.padbox'); if (!p) return; const over = p.getBoundingClientRect().bottom + 12 - document.querySelector('nav').getBoundingClientRect().top; if (over > 0) scrollBy(0, over); }
document.addEventListener('click', ev => { const b = ev.target.closest('[data-act]'); if (b && !b.disabled && !b.closest('dialog')) A[b.dataset.act]?.(b); });
view.addEventListener('input', ev => {
  const t = ev.target, { f, id } = t.dataset, v = t.value;
  if (f === 'text') { if (S.draft?.id === id) { if (v.trim()) commitDraft(v); } else if (v.trim()) edit({ meals: { [id]: { text: v } } }); }
  else if (f?.startsWith('cal-')) calInput(f.slice(4), v);
  else if (f === 'lac') setMeal(id, { lactaseAmount: v.trim() || null });
  else if (f === 'note' || f === 'medsText') { edit({ factors: { [f]: v || null } }); $('flag').innerHTML = flagHtml(E.redFlags({ [S.date]: day() })); }
  else if (f === 'sleep') { const n = v.trim() === '' ? null : Number(v.replace(',', '.')); if (n === null || (n >= 0 && n <= 24)) edit({ factors: { sleep: n } }); }
});
view.addEventListener('change', ev => {
  const t = ev.target, { f, id, k } = t.dataset, v = E.minutes(t.value) == null ? null : t.value;
  if (f === 'time') { if (S.draft?.id === id) S.draft.edited = true; setMeal(id, { time: v }); dirty = true; } else if (f === 'stime') { edit({ [k]: { [id]: { time: v } } }); dirty = true; } else if (f?.startsWith('cal-')) { if (calInput(f.slice(4), t.value) === false) toast('That value looks out of range, so it was not saved.'); dirty = true; } else if (f === 'worst') edit({ worstTime: v });
  else if (f === 'bed' || f === 'wake') { edit({ factors: { [f]: v } }); $('slept').textContent = sleptText(day().factors); }
  else if (f === 'sleep' && t.value.trim() && !(Number(t.value.replace(',', '.')) <= 24)) toast('Enter hours of sleep from 0 to 24.');
});
$('head').addEventListener('change', ev => { if (ev.target.id === 'pick' && ev.target.value) openDay(ev.target.value); });
document.addEventListener('visibilitychange', () => { if (!store) return; if (document.hidden) store.retry(); else { if (store.error) store.retry(); if (S.wasToday && S.date !== today() && !S.draft) openDay(today()); } });
addEventListener('pagehide', () => store?.retry()); addEventListener('online', () => store?.retry());

/* ---------- start ---------- */
(async () => {
  try { const d = sessionStorage.getItem('ibs-date'); if (d && E.validDate(d) && d <= today()) { S.date = d; S.wasToday = d === today(); } } catch { }
  sampleP = use('sample'); downloadsP = use('downloads'); render();
  const slow = setTimeout(() => { S.slow = true; refresh(); }, 10000);
  const [db, user] = await Promise.all([use('db'), use('user')]), me = user ? await user.id() : null;
  if (!db || !me) { clearTimeout(slow); S.fatal = 'Storage isn’t available in this view, so nothing you type would be kept. Open this page from claude.ai while signed in to your own account.'; return render(); }
  let ls; try { ls = globalThis.localStorage; } catch { }
  store = new Store(db, me, { storage: ls, onStatus: status, onChange: () => { if (store.liveReady || store.loadError) { clearTimeout(slow); S.slow = false; } refresh(); }, onConflict: e => { S.conflicts.push(e); refresh(); } });
  store.start(E.addDays(today(), -120)); render(); if (S.date < store.liveFrom) openDay(S.date);
})();
}
