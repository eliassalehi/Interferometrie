/* The Calories screen. It opens only from its button and makes no Claude calls of its own:
   it adds up the estimates the daily analysis already saved. Weight is saved on the day's record. */
globalThis.Calories = ({ S, E, $, view, esc, nice, day, settings, today, edit, segs, cap, dialog, closeDlg, toast, dayHead, refresh, render, store }) => {
  const n0 = x => Math.round(x).toLocaleString('en-GB'), prof = () => settings().calorie || {}, save = p => store().edit(store().root, { v: E.VERSION, calorie: p });
  const recent = n => { const out = {}; for (let i = n - 1; i >= 0; i--) { const d = E.addDays(today(), -i), v = store().view(store().day(d)); if (v) out[d] = v; } return out; };
  const latest = () => { const r = recent(184), d = Object.keys(r).filter(x => E.weightOf(r[x]) != null).at(-1), s = prof().last; return d && !(s?.date > d) ? { kg: r[d].weight, date: d } : s?.kg ? s : null; };
  const goalNow = () => E.energyGoal(prof(), latest()?.kg, +today().slice(0, 4));
  const say = (t, g) => { const v = E.versus(t, g); return !v ? '' : v === 'on' ? `About on your goal of ${n0(g)} kcal` : `${n0(Math.abs(t - g))} kcal ${v} your goal of ${n0(g)}`; };
  let ro, past = '';      // older days are not kept on the device: read them once before showing averages, graphs or the goal
  async function loadPast() { past = 'loading'; try { past = (await store().days(E.addDays(today(), -184))).confirmed ? 'ok' : 'failed'; } catch { past = 'failed'; } if (S.tab === 'cal') refresh(); }

  function drawCal() {
    ro?.disconnect(); if (!dayHead()) return;
    if (!past) loadPast(); if (past === 'loading') return void (view.innerHTML = '<p class="quiet pad">Loading your calories…</p>');
    const dd = day(), e = E.dayEnergy(dd), G = goalNow(), g = G.goal, isToday = S.date === today(), max = Math.max(1, ...e.list.map(m => m.kcal || 0)), N = +(S.calDays ||= '30');
    const r = recent(N), full = Object.entries(r).map(([d, x]) => [d, E.dayEnergy(x)]).filter(([d, x]) => d < today() && x.total != null && !x.missing), avg = full.length ? full.reduce((s, [, x]) => s + x.total, 0) / full.length : null, cnt = k => full.filter(([, x]) => E.versus(x.total, g) === k).length;
    const w = E.weightOf(dd), ws = Object.entries(r).filter(([, x]) => E.weightOf(x) != null).map(([d, x]) => [d, x.weight]), drop = E.weightDrop(recent(184), prof().aim), p = prof();
    view.innerHTML = `${past === 'failed' ? '<div class="note"><p>Could not load all older days, so averages and graphs may be incomplete.</p><button data-act="cal-retry">Try again</button></div>' : ''}<section><h2>Calories ${isToday ? 'so far today' : 'on this day'}</h2>
    ${e.total != null ? `<p class="sum">${n0(e.total)} <small>kcal, estimated</small></p>${g ? `<p><b>${isToday && e.total < g * .9 ? `${n0(g - e.total)} kcal left of your goal of ${n0(g)}` : say(e.total, g)}</b></p>` : ''}<p class="quiet">Protein ${n0(e.protein)} g, carbohydrate ${n0(e.carbs)} g, fat ${n0(e.fat)} g, fibre ${n0(e.fibre)} g</p>` : e.list.length ? '' : '<p>No meals logged on this day.</p>'}
    ${e.missing ? `<div class="note"><p>${e.missing} ${e.missing === 1 ? 'meal isn’t' : 'meals aren’t'} counted yet. Estimates come from the daily food analysis.</p>${S.job ? '<p>Claude is reading your meals…</p>' : '<button data-act="analyse" id="cal-an">Analyse this day’s food</button>'}${S.jobErr[S.date] ? `<p>${esc(S.jobErr[S.date])}</p>` : ''}</div>` : ''}
    ${e.list.map(m => `<button class="mealbar" data-act="cal-meal" data-id="${esc(m.id)}" id="cm-${esc(m.id)}"><span>${cap(esc(m.type))} ${esc(m.time || '')}<b>${m.kcal == null ? 'Not counted' : n0(m.kcal) + ' kcal'}</b></span>${m.kcal == null ? '' : `<i style="width:${m.kcal / max * 100}%"></i>`}<small>${esc(m.text.slice(0, 90))}${m.kcal != null && e.total ? `. ${Math.round(m.kcal / e.total * 100)}% of the day` : ''}${m.mine ? '. Your figure' : ''}${m.why === 'changed' ? '. Changed since the analysis' : ''}</small></button>`).join('')}
    ${e.list.length ? '<p class="quiet">Tap a meal to enter your own figure.</p>' : ''}</section>
    <section><h2>Intake against your goal</h2>${segs('cal-days', [['7', '7 days'], ['30', '30 days'], ['90', '90 days']], S.calDays)}
    ${avg == null ? '<p class="quiet">No fully counted days in this period yet.</p>' : `<div class="trio"><p><b>${n0(avg)}</b>average kcal a day</p>${g ? `<p><b>${cnt('above')}</b>${cnt('above') === 1 ? 'day' : 'days'} above goal</p><p><b>${cnt('below')}</b>${cnt('below') === 1 ? 'day' : 'days'} below goal</p>` : `<p><b>${full.length}</b>${full.length === 1 ? 'day' : 'days'} counted</p>`}</div>${g ? `<p><b>On average: ${say(avg, g).replace(/^A/, 'a')}.</b> <span class="quiet">${cnt('on')} of ${full.length} days were within 10% of it.</span></p>` : ''}`}
    <div class="chart" id="cal-chart"></div><p class="tip" id="cal-tip">${g ? 'The dashed line is your current goal. ' : ''}Tap a bar for the day.</p>
    <div class="legend"><span><i class="sw v3"></i>All meals counted</span><span><i class="sw v1"></i>Today, or some meals not counted</span></div>
    <p class="quiet">Meals you didn’t log can’t be counted, so those days look lower than they were.</p></section>
    <section><h2>Weight</h2>${drop ? `<div class="note"><p><b>Your weight is down ${drop.pct}% (${drop.kg} kg) since ${nice(drop.from)}.</b> If you weren’t trying to lose weight, please contact a doctor.</p></div>` : ''}
    <div class="field num"><label for="cal-weight">Weight in kg<small>${nice(S.date, { weekday: 'long', day: 'numeric', month: 'long' })}</small></label><input id="cal-weight" data-f="cal-weight" inputmode="decimal" autocomplete="off" placeholder="Not filled in" value="${esc(w ?? '')}"></div>
    ${ws.length > 1 ? `<div class="chart" id="w-chart"></div><p class="tip" id="w-tip">${(x => Math.abs(x) < .05 ? 'No change' : `${x > 0 ? 'Up' : 'Down'} ${Math.abs(x).toFixed(1)} kg`)(ws.at(-1)[1] - ws[0][1])} from ${nice(ws[0][0], { day: 'numeric', month: 'short' })} to ${nice(ws.at(-1)[0], { day: 'numeric', month: 'short' })}. Tap a point for its date.</p>` : `<p class="quiet">${ws.length ? 'One entry in this period.' : 'No entries in this period.'} A graph appears once there are two.</p>`}</section>
    <section><h2>Your goal</h2>${g ? `<p class="sum">${n0(g)} <small>kcal a day</small></p><p class="quiet">${G.own ? 'Set by you.' : `Estimated to keep your weight steady: ${n0(G.need)} kcal. Uses your latest weight, ${latest().kg} kg.`}</p>` : G.missing?.length ? `<p>To calculate it, fill in: ${G.missing.join(', ')}.</p>` : ''}${G.notes.map(x => `<div class="note">${esc(x)}</div>`).join('')}
    <details id="goal-set"${g ? '' : ' open'} class="sm"><summary>Goal settings</summary>
    <div class="field num"><label for="cal-height">Height in cm</label><input id="cal-height" data-f="cal-height" inputmode="decimal" autocomplete="off" value="${esc(p.height ?? '')}"></div>
    <div class="field num"><label for="cal-birthYear">Year of birth</label><input id="cal-birthYear" data-f="cal-birthYear" inputmode="numeric" autocomplete="off" value="${esc(p.birthYear ?? '')}"></div>
    <div class="field"><span>Sex<small>The formula differs</small></span>${segs('cal-set', [['female', 'Female'], ['male', 'Male']], p.sex, 'data-k="sex"')}</div>
    <div class="field full"><span>Activity<small>Low: mostly sitting. Light: active 1–3 days a week. Medium: 3–5 days. High: 6–7 days.</small></span>${segs('cal-set', [['low', 'Low'], ['light', 'Light'], ['medium', 'Medium'], ['high', 'High']], p.activity, 'data-k="activity"')}</div>
    <div class="field full"><span>Aim</span>${segs('cal-set', [['lose', 'Lose weight'], ['slow', 'Lose slowly'], ['keep', 'Keep weight'], ['gain', 'Gain slowly']], p.aim, 'data-k="aim"')}</div>
    <div class="field num"><label for="cal-own">Use my own goal<small>In kcal. Replaces the calculation</small></label><input id="cal-own" data-f="cal-own" inputmode="numeric" autocomplete="off" placeholder="Optional" value="${esc(p.own ?? '')}"></div>
    <p class="quiet">The goal uses the Mifflin-St Jeor formula and is a rough guide, not medical advice. It doesn’t fit pregnancy or breastfeeding. With IBS, see a dietitian before eating much less.</p></details></section>`;
    ro = new ResizeObserver(() => { const b = $('cal-chart'); if (!b || b.dataset.w === String(b.clientWidth)) return; b.dataset.w = b.clientWidth; bars(b, $('cal-tip'), r, N, g); if ($('w-chart')) line($('w-chart'), $('w-tip'), ws, N); }); ro.observe($('cal-chart'));
  }

  const X = (N, W, L) => { const slot = (W - L) / N, from = E.dayNo(today()) - N + 1; return { slot, i: d => E.dayNo(d) - from, d: i => E.addDays(today(), i - N + 1), ticks: H => [0, Math.floor(N / 2), N - 1].map((i, k) => `<text x="${k === 2 ? W : L + i * slot + (k ? slot / 2 : 0)}" y="${H - 4}" text-anchor="${['start', 'middle', 'end'][k]}">${nice(E.addDays(today(), i - N + 1), { day: 'numeric', month: 'short' })}</text>`).join('') }; };
  function bars(box, tip, r, N, g) {
    const W = box.clientWidth, H = 210, L = 42, B = 24, x = X(N, W, L), v = Object.entries(r).map(([d, q]) => ({ d, ...E.dayEnergy(q) })).filter(q => q.total != null), top = Math.max(1000, g || 0, ...v.map(q => q.total)) * 1.12, step = top > 4000 ? 2000 : top > 2000 ? 1000 : 500, y = k => 8 + (H - B - 8) * (1 - k / top), w = Math.min(24, x.slot - (x.slot > 5 ? 2 : .6)), rad = Math.min(4, w / 2);
    let s = ''; for (let k = 0; k <= top; k += step) s += `<line x1="${L}" x2="${W}" y1="${y(k)}" y2="${y(k)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(k) + 4}" text-anchor="end">${n0(k)}</text>`;
    for (const q of v) { const a = L + x.i(q.d) * x.slot + (x.slot - w) / 2, h = Math.min(y(q.total) + rad, y(0)); s += `<path d="M${a} ${y(0)}V${h}q0 -${rad} ${rad} -${rad}h${w - 2 * rad}q${rad} 0 ${rad} ${rad}V${y(0)}z" fill="var(${q.missing || q.d === today() ? '--b1' : '--b3'})"/>`; }
    if (g) s += `<line x1="${L}" x2="${W}" y1="${y(g)}" y2="${y(g)}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W}" y="${y(g) - 6}" text-anchor="end" style="fill:var(--ink);font-weight:600;paint-order:stroke;stroke:var(--bg);stroke-width:4px">Goal ${n0(g)}</text>`;
    box.innerHTML = `<svg role="img" aria-label="Bar chart of calories per day${g ? ', with your goal as a line' : ''}" height="${H}">${s}${x.ticks(H)}</svg>`;
    box.firstChild.onclick = e => { const i = Math.floor((e.clientX - box.getBoundingClientRect().left - L) / x.slot); if (i < 0 || i >= N) return; const d = x.d(i), q = v.find(z => z.d === d); tip.innerHTML = `${nice(d, { weekday: 'short', day: 'numeric', month: 'long' })}: ${q ? `<b>${n0(q.total)} kcal</b>${q.missing ? `, ${q.missing} not counted` : g && d !== today() ? ', ' + say(q.total, g).replace(/^A/, 'a') : ''}` : 'nothing counted'} <button class="link" data-act="cal-open" data-v="${d}">Open day</button>`; };
  }
  function line(box, tip, ws, N) {
    const W = box.clientWidth, H = 170, L = 42, B = 24, x = X(N, W, L), lo = Math.floor(Math.min(...ws.map(q => q[1])) - 1), hi = Math.ceil(Math.max(...ws.map(q => q[1])) + 1), y = k => 10 + (H - B - 10) * (1 - (k - lo) / (hi - lo)), px = d => L + (x.i(d) + .5) * x.slot, mid = (lo + hi) / 2;
    let s = [lo, mid, hi].map(k => `<line x1="${L}" x2="${W}" y1="${y(k)}" y2="${y(k)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(k) + 4}" text-anchor="end">${+k.toFixed(1)}</text>`).join('');
    s += `<polyline points="${ws.map(q => `${px(q[0])},${y(q[1])}`).join(' ')}" fill="none" stroke="var(--b4)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` + ws.map(q => `<circle cx="${px(q[0])}" cy="${y(q[1])}" r="4.5" fill="var(--b4)" stroke="var(--bg)" stroke-width="2"/>`).join('');
    box.innerHTML = `<svg role="img" aria-label="Line chart of your weight in kilograms" height="${H}">${s}${x.ticks(H)}</svg>`;
    box.firstChild.onclick = e => { const at = e.clientX - box.getBoundingClientRect().left, q = ws.reduce((a, b) => Math.abs(px(b[0]) - at) < Math.abs(px(a[0]) - at) ? b : a); tip.textContent = `${nice(q[0], { weekday: 'short', day: 'numeric', month: 'long' })}: ${q[1]} kg`; };
  }

  const RANGE = { weight: [25, 350], height: [100, 230], birthYear: [1900, 2100], own: [800, 6000] };
  /* Saves as you type once the number makes sense; an unfinished number such as "7" is never saved. Returns false if out of range. */
  function calInput(k, raw) {
    const t = raw.trim(), v = t === '' ? null : Number(t.replace(',', '.')); if (v !== null && !(v >= RANGE[k][0] && v <= RANGE[k][1])) return false;
    if (k !== 'weight') { if ((prof()[k] ?? null) !== v) save({ [k]: v }); return true; }
    if ((day().weight ?? null) === v) return true; edit({ weight: v }); const l = prof().last;
    if (v !== null ? !(l?.date > S.date) : l?.date === S.date) { const b = v !== null ? null : Object.entries(recent(184)).filter(([, x]) => E.weightOf(x) != null).at(-1); save({ last: v !== null ? { kg: v, date: S.date } : b ? { kg: b[1].weight, date: b[0] } : { kg: null, date: null } }); }
    return true;
  }
  const calActions = {
    'cal-retry': () => { past = ''; render(); },
    'cal-days': b => { S.calDays = b.dataset.v; render(); }, 'cal-set': b => { const k = b.dataset.k; save({ [k]: prof()[k] === b.dataset.v ? null : b.dataset.v }); render(); },
    'cal-open': b => { const p = $('pick'); p.value = b.dataset.v; p.dispatchEvent(new Event('change', { bubbles: true })); },
    'cal-meal': b => { const id = b.dataset.id, date = S.date, m = E.dayEnergy(day()).list.find(x => x.id === id), put = v => { const old = day(date).corrections?.[id]?.kcal ?? null; edit({ corrections: { [id]: { kcal: v } } }, date); closeDlg(); render(); toast('Changed.', () => edit({ corrections: { [id]: { kcal: old } } }, date)); };
      dialog(`<h2>Calories in this meal</h2><p>${esc(m.text.slice(0, 200))}</p><label for="kc">kcal</label><input id="kc" inputmode="numeric" autocomplete="off" value="${esc(m.kcal ?? '')}"><p class="quiet">${m.estimate != null ? `Claude’s estimate: ${n0(m.estimate)} kcal. ` : ''}Your figure stays, even if you analyse this meal again.</p><div class="row"><button class="main grow" id="ok">Save</button>${m.mine ? '<button id="rm">Remove my figure</button>' : ''}<button class="link" id="no">Cancel</button></div>`);
      $('no').onclick = closeDlg; if (m.mine) $('rm').onclick = () => put(null); $('ok').onclick = () => { const t = $('kc').value.trim(), v = Number(t.replace(',', '.')); if (!t || !(v >= 0 && v <= 10000)) return $('kc').focus(); if (v === m.kcal) return closeDlg(); put(Math.round(v)); }; },
  };
  return { drawCal, calInput, calActions };
};
