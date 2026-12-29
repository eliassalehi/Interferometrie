/* Draws a saved report on screen and as a PDF. All figures come from report.stats, never from Claude's text. */
const Report = (() => {
  const E = IBS, esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nice = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d + 'T12:00').toLocaleDateString('en-GB', o);
  const signed = x => { if (x == null) return '–'; const a = Math.abs(x).toFixed(1); return (a === '0.0' ? '' : x > 0 ? '+' : '−') + a; };
  const f1 = x => x == null ? '–' : x.toFixed(1);
  const winLabel = id => E.WINDOWS.find(w => w.id === id)?.label || '';
  const rowsOf = st => new Map([...st.groups, ...st.ingredients].map(r => [r.id, r]));
  const label = r => r.name[0].toUpperCase() + r.name.slice(1) + (r.note ? ' ' + r.note : '') + (r.kind === 'group' ? ' (group)' : '');
  const DOCTOR = 'Contact a doctor about blood in your stool, weight loss you can’t explain, fever, or symptoms that regularly wake you at night.';
  const LIMITS = 'This report shows associations in your own diary. It is not a diagnosis, and it cannot show what causes your symptoms. See a dietitian before cutting out several food groups.';
  const METHOD = st => `Each filled-in gas score is one observation, placed at the middle of its part of the day (or at your time of worst gas). “With” is the average in that window of hours after eating the food, “without” the average when it was not eaten in that window. “Same time of day” compares mornings with mornings, evenings with evenings and so on, because gas and meals both follow the clock; the ranking uses it. “±” is a rough margin: a difference smaller than it may be chance. ${st.counts.foodsCompared} foods and groups were compared, so one or two will look high by luck. Trigger groups count when the level was medium or high. Lactose counts only for meals marked as eaten without lactase; meals with lactase, or not answered, are left out of that comparison. Blank scores and days without analysed meals are left out, never counted as zero.`;
  const flagsOf = r => { const out = (r.flags || []).map(f => `${f.label} (${f.dates.slice(0, 4).map(d => nice(d, { day: 'numeric', month: 'short' })).join(', ')})`); for (const f of r.ai.flags || []) out.push(f.detail ? `${f.type}: ${f.detail}` : f.type); return out; };

  function table(rows) {
    return `<div class="scroll"><table><thead><tr><th>Food</th><th>Eaten</th><th>Window</th><th>With (n)</th><th>Without (n)</th><th>Difference</th><th>Same time of day</th></tr></thead><tbody>${rows.map(r => E.WINDOWS.map((w, i) => { const x = r.windows[w.id];
      return `<tr>${i ? '' : `<td rowspan="3">${esc(r.name + (r.note ? ' ' + r.note : ''))}</td><td rowspan="3">${r.eaten}×</td>`}<td>${w.label}</td>${x && x.enough ? `<td>${f1(x.with)} (${x.nWith})</td><td>${f1(x.without)} (${x.nWithout})</td><td>${signed(x.diff)}</td><td>${signed(x.adj)}${x.margin == null ? '' : ' ± ' + f1(x.margin)}</td>` : `<td colspan="4">Not enough data${x ? ` (n ${x.nWith} with, ${x.nWithout} without)` : ''}</td>`}</tr>`; }).join('')).join('')}</tbody></table></div>`;
  }
  const evidence = r => { const w = r.windows[r.best]; return `Eaten ${r.eaten} times. ${winLabel(r.best)} later: ${f1(w.with)} with (${w.nWith} scores), ${f1(w.without)} without (${w.nWithout}). At the same time of day: ${signed(w.adj)} points${w.margin == null ? '' : ', ± ' + f1(w.margin)}.`; };

  function html(r) {
    const st = r.stats, ai = r.ai, rows = rowsOf(st), fl = flagsOf(r), top = [...rows.values()].filter(x => x.enough && x.score > 0).sort((a, b) => b.score - a.score).slice(0, 8), max = Math.max(...top.map(x => x.score), 1);
    const strong = s => `<span class="tag ${{ strong: 'v5', moderate: 'v3', weak: 'v1' }[s]}">${{ strong: 'Strong', moderate: 'Moderate', weak: 'Weak' }[s]} suspicion</span>`;
    const few = [...st.groups, ...st.ingredients].filter(x => !x.enough).map(x => `${x.name} (${x.eaten}×)`).concat(st.rare.map(x => `${x.name} (${x.eaten}×)`));
    const block = (t, body) => body ? `<h3>${t}</h3>${body}` : '';
    return `<section><p class="quiet">${nice(st.from)} to ${nice(st.to)}, created ${nice(E.dateStr(new Date(r.createdAt)))}</p>
    ${fl.length ? `<div class="note"><p><b>Please contact a doctor.</b> Your entries mention:</p>${fl.map(x => `<p>${esc(x)}</p>`).join('')}</div>` : ''}
    <p class="lede">${ai.summary.map(esc).join(' ')}</p>
    ${ai.thin ? `<div class="note"><p><b>Too little data for a conclusion.</b> ${esc(ai.thin)}</p></div>` : ''}
    <p class="quiet">Based on ${st.counts.bloatingObservations} gas scores over ${st.counts.daysWithBloating} days, and ${st.counts.mealsAnalysed} of ${st.counts.meals} meals analysed.</p></section>
    <section><h2>Worst gas each day</h2><div class="chart" id="daily"></div><p class="tip" id="daily-tip">Tap a bar for its date. Gaps are days not filled in.</p></section>
    <section><h2>Foods followed by more gas</h2>${top.length ? `<p class="quiet">Extra points on the 0–10 scale, at the same time of day, in each food’s strongest window.</p>${top.map(x => `<div class="hbar"><span>${esc(label(x))}</span><i style="width:${Math.max(1, x.score / max * 100)}%"></i><b>${signed(x.score)}</b></div>`).join('')}` : '<p>No food with enough data was followed by more gas.</p>'}</section>
    <section><h2>Most likely triggers</h2>${ai.triggers.map(t => { const x = rows.get(t.id); return `<div class="card"><div class="row between"><b>${esc(label(x))}</b>${strong(t.strength)}</div><p>${esc(t.reason)}</p><p class="quiet">${evidence(x)}</p></div>`; }).join('') || '<p>Nothing stands out clearly enough to suspect.</p>'}
    ${block('Foods you seem to tolerate well', ai.tolerated.map(t => `<p><b>${esc(label(rows.get(t.id)))}.</b> ${esc(t.reason)}</p>`).join(''))}
    ${block('Eaten together, so hard to tell apart', ai.together.map(t => `<p><b>${esc(t.foods.join(' and '))}.</b> ${esc(t.note)}</p>`).join('') || st.pairs.slice(0, 3).map(p => `<p><b>${esc(p.a)} and ${esc(p.b)}</b> were in the same meal ${p.together} times.</p>`).join(''))}
    ${block('Other possible explanations', ai.other.map(t => `<p><b>${esc(t.title)}.</b> ${esc(t.detail)}</p>`).join(''))}
    ${block('Time of day', (ai.patterns.time ? `<p>${esc(ai.patterns.time)}</p>` : '') + `<p class="quiet">Average gas: ${st.periods.map(p => `${p.label.toLowerCase()} ${f1(p.mean)} (${p.n})`).join(', ')}.</p>`)}
    ${block('Typical delay', ai.patterns.delay ? `<p>${esc(ai.patterns.delay)}</p>` : '')}
    ${ai.next.what ? `<h3>What to test next: ${esc(ai.next.what)}</h3><p>${esc(ai.next.how)}</p>` : ''}
    ${ai.unmatched ? '<p class="quiet">A figure in the written text could not be matched to the calculated results. Trust the tables below over the text.</p>' : ''}</section>
    <section><h2>The figures</h2>
    <details class="sm"><summary>Trigger groups</summary>${table(st.groups.filter(x => x.enough))}</details>
    <details class="sm"><summary>Ingredients</summary>${table(st.ingredients.filter(x => x.enough))}</details>
    <details class="sm"><summary>Stress, sleep and other factors</summary><div class="scroll"><table><thead><tr><th>Factor</th><th>Average gas (days)</th><th>Difference</th></tr></thead><tbody>${st.factors.map(x => `<tr><td>${esc(x.label)}</td>${x.enough ? `<td>${x.high}: ${f1(x.meanHigh)} (${x.nHigh})<br>${x.low}: ${f1(x.meanLow)} (${x.nLow})</td><td>${signed(x.diff)}${x.r == null ? '' : `<br>r = ${x.r.toFixed(2)}`}</td>` : `<td colspan="2">Not enough data (${x.nHigh} and ${x.nLow} days)</td>`}</tr>`).join('')}</tbody></table></div></details>
    <details class="sm"><summary>Other symptoms</summary>${st.other.map(o => `<h3>${esc(o.name)}</h3>${o.enough ? (o.rows.length ? `<p class="quiet">Average severity, 0 when you noted it was absent.</p>${table(o.rows)}` : '<p>No food was followed by more of it.</p>') : `<p>Not enough data (${o.times} times, ${o.daysKnown} days noted).</p>`}`).join('') || '<p>None logged.</p>'}</details>
    <details class="sm"><summary>Not enough data</summary><p>Eaten fewer than ${st.minExposures} times, or with too few days to compare: ${esc(few.join(', ') || 'none')}.</p></details>
    <details class="sm"><summary>How this was calculated</summary><p>${METHOD(st)}</p></details>
    <p>${LIMITS}</p><p>${DOCTOR}</p></section>`;
  }

  function draw(box, tip, st) {
    const n = E.dayNo(st.to) - E.dayNo(st.from) + 1, W = box.clientWidth, H = 170, L = 24, B = 24, slot = Math.max(3, (W - L) / n), w = Math.min(24, slot - (slot > 5 ? 2 : .6)), y = v => 8 + (H - B - 8) * (1 - v / 10);
    let g = ''; for (const v of [0, 5, 10]) g += `<line x1="${L}" x2="${L + slot * n}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    for (let i = 0; i < n; i++) { const d = E.addDays(st.from, i), v = st.series[d], x = L + i * slot; if (v == null) continue;
      g += `<path d="M${x} ${y(0)}V${y(v) - (v ? 0 : 2) + Math.min(3, w / 2)}q0 -${Math.min(3, w / 2)} ${Math.min(3, w / 2)} -${Math.min(3, w / 2)}h${Math.max(0, w - 2 * Math.min(3, w / 2))}q${Math.min(3, w / 2)} 0 ${Math.min(3, w / 2)} ${Math.min(3, w / 2)}V${y(0)}z" fill="var(--b3)"/>`; }
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((slot * n) / 80))));
    for (let i = 0; i < n; i += every) if (L + i * slot + 40 <= L + slot * n) g += `<text x="${L + i * slot}" y="${H - 4}">${nice(E.addDays(st.from, i), { day: 'numeric', month: 'short' })}</text>`;
    box.innerHTML = `<div class="scroll"><svg role="img" aria-label="Bar chart of the worst gas score on each day" width="${L + slot * n}" height="${H}" style="width:${L + slot * n}px">${g}</svg></div>`;
    const svg = box.querySelector('svg'), show = e => { const i = Math.floor((e.clientX - svg.getBoundingClientRect().left - L) / slot); if (i < 0 || i >= n) return; const d = E.addDays(st.from, i), v = st.series[d]; tip.textContent = `${nice(d, { weekday: 'short', day: 'numeric', month: 'long' })}: ${v == null ? 'not filled in' : v + ' out of 10'}`; };
    svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show);
  }

  let lib; const loadPdf = () => lib ||= new Promise((ok, no) => { if (globalThis.jspdf) return ok(); const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js'; s.onload = ok; s.onerror = () => { lib = null; no(new Error('pdf')); }; document.head.append(s); });
  /* The built-in PDF fonts cover Western European letters only. */
  const plain = s => String(s ?? '').replace(/−/g, '-').replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/≈/g, '~').replace(/→/g, '->').replace(/[\u2000-\u200b\u202f]/g, ' ').replace(/[^\x20-\x7e\xa0-\xff‘’“”–—•…€œŒ\n]/g, '?');
  async function pdf(r) {
    await loadPdf(); const d = new globalThis.jspdf.jsPDF({ unit: 'mm', format: 'a4' }), st = r.stats, ai = r.ai, rows = rowsOf(st), X = 18, W = 174; let y = 20;
    const room = h => { if (y + h > 280) { d.addPage(); y = 20; } };
    const p = (t, { size = 10.5, bold = false, gap = 2.5, grey = false } = {}) => { d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(grey ? 95 : 20); const lh = size * .47; for (const line of d.splitTextToSize(plain(t), W)) { room(lh); d.text(line, X, y); y += lh; } y += gap; };
    const h = t => { room(18); y += 3; p(t, { size: 13, bold: true, gap: 2 }); };
    p('Food and symptom report', { size: 19, bold: true }); p(`${nice(st.from)} to ${nice(st.to)}. Created ${nice(E.dateStr(new Date(r.createdAt)))}. ${st.counts.bloatingObservations} gas scores (0-10) over ${st.counts.daysWithBloating} days; ${st.counts.mealsAnalysed} of ${st.counts.meals} meals analysed.`, { grey: true });
    const fl = flagsOf(r); if (fl.length) { h('Mentioned in the entries: please discuss with a doctor'); fl.forEach(x => p('• ' + x)); }
    p(ai.summary.join(' '), { size: 12 }); if (ai.thin) p('Too little data for a conclusion. ' + ai.thin, { bold: true });
    h('Worst gas each day (0-10)'); room(50); const n = E.dayNo(st.to) - E.dayNo(st.from) + 1, slot = (W - 8) / n, H = 36;
    d.setFontSize(8); d.setTextColor(95); d.setDrawColor(215); for (const v of [0, 5, 10]) { const yy = y + H - H * v / 10; d.line(X + 8, yy, X + W, yy); d.text(String(v), X + 5, yy + 1, { align: 'right' }); }
    d.setFillColor(116, 61, 103); for (let i = 0; i < n; i++) { const v = st.series[E.addDays(st.from, i)]; if (v != null) { const hh = Math.max(.5, H * v / 10); d.rect(X + 8 + i * slot, y + H - hh, Math.max(.25, Math.min(6, slot * .8)), hh, 'F'); } }
    d.text(plain(nice(st.from)), X + 8, y + H + 5); d.text(plain(nice(st.to)), X + W, y + H + 5, { align: 'right' }); y += H + 10; p('Gaps are days not filled in.', { size: 9, grey: true });
    const top = [...rows.values()].filter(x => x.enough && x.score > 0).sort((a, b) => b.score - a.score).slice(0, 8), max = Math.max(...top.map(x => x.score), 1);
    h('Foods followed by more gas (extra points, same time of day)'); for (const x of top) { room(7); d.setFont('helvetica', 'normal'); d.setFontSize(10); d.setTextColor(20); d.text(plain(label(x)).slice(0, 34), X, y); d.setFillColor(116, 61, 103); d.rect(X + 62, y - 3.4, 92 * x.score / max, 4.2, 'F'); d.text(plain(signed(x.score)), X + W, y, { align: 'right' }); y += 6.5; } if (!top.length) p('None with enough data.');
    h('Most likely triggers'); for (const t of ai.triggers) { const x = rows.get(t.id); p(`${label(x)}: ${t.strength} suspicion`, { bold: true, gap: .5 }); p(t.reason, { gap: .5 }); p(evidence(x), { size: 9, grey: true }); } if (!ai.triggers.length) p('Nothing stands out clearly enough to suspect.');
    if (ai.tolerated.length) { h('Seem well tolerated'); ai.tolerated.forEach(t => p(`• ${label(rows.get(t.id))}: ${t.reason}`, { gap: 1 })); }
    const tg = ai.together.length ? ai.together.map(t => `${t.foods.join(' and ')}: ${t.note}`) : st.pairs.slice(0, 3).map(q => `${q.a} and ${q.b}: in the same meal ${q.together} times.`); if (tg.length) { h('Eaten together, so hard to tell apart'); tg.forEach(t => p('• ' + t, { gap: 1 })); }
    if (ai.other.length) { h('Other possible explanations'); ai.other.forEach(t => p(`• ${t.title}: ${t.detail}`, { gap: 1 })); }
    h('Patterns'); [ai.patterns.time, ai.patterns.delay].filter(Boolean).forEach(t => p(t, { gap: 1 })); p(`Average gas (scores): ${st.periods.map(q => `${q.label} ${f1(q.mean)} (${q.n})`).join(', ')}.`, { grey: true });
    if (ai.next.what) { h('What to test next: ' + ai.next.what); p(ai.next.how); }
    if (ai.unmatched) p('A figure in the written text could not be matched to the calculated results. Trust the tables over the text.', { grey: true });
    const cols = [0, 46, 62, 80, 106, 134, 152];
    const line = (c, bold) => { room(5.5); d.setFont('helvetica', bold ? 'bold' : 'normal'); d.setFontSize(9); d.setTextColor(20); c.forEach((t, i) => d.text(plain(t).slice(0, i ? 22 : 26), X + cols[i], y)); y += 4.8; };
    const tb = (t, rs) => { if (!rs.length) return; h(t); line(['Food', 'Eaten', 'Hours', 'With (n)', 'Without (n)', 'Diff.', 'Same time of day'], true); for (const x of rs) { room(E.WINDOWS.length * 4.8 + 1); E.WINDOWS.forEach((w, i) => { const q = x.windows[w.id]; line([i ? '' : x.name + (x.note ? ' ' + x.note : ''), i ? '' : x.eaten + 'x', w.label.replace(' h', ''), ...(q && q.enough ? [`${f1(q.with)} (${q.nWith})`, `${f1(q.without)} (${q.nWithout})`, signed(q.diff), signed(q.adj) + (q.margin == null ? '' : ' ± ' + f1(q.margin))] : ['not enough data'])]); }); y += 1.2; } };
    tb('Figures: trigger groups', st.groups.filter(x => x.enough)); tb('Figures: ingredients', st.ingredients.filter(x => x.enough).slice(0, 25));
    h('Figures: other factors (average daily gas)'); st.factors.forEach(x => p(x.enough ? `${x.label}: ${x.high} ${f1(x.meanHigh)} (${x.nHigh} days), ${x.low} ${f1(x.meanLow)} (${x.nLow} days), difference ${signed(x.diff)}` : `${x.label}: not enough data`, { size: 9.5, gap: .8 }));
    h('How this was calculated'); p(METHOD(st), { size: 9 }); p(LIMITS, { size: 9, bold: true }); p(DOCTOR, { size: 9 });
    const pages = d.getNumberOfPages(); for (let i = 1; i <= pages; i++) { d.setPage(i); d.setFontSize(8); d.setTextColor(120); d.text(`Page ${i} of ${pages}`, X + W, 290, { align: 'right' }); }
    return d.output('blob');
  }
  return { html, draw, pdf, esc, nice, DOCTOR };
})();
