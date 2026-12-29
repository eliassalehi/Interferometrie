/* Made-up diary for tests only. Planted trigger: garlic (fructans), gas +4 from 6 to 24 hours later.
   Never published and never written to the real app's storage. */
const I = globalThis.IBS;
function rng(seed) { return () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296; }
const DISHES = {
  oats: { type: 'breakfast', text: 'porridge with blueberries', ing: ['oats', 'blueberry'], tr: [] },
  eggs: { type: 'breakfast', text: 'eggs on sourdough, coffee', ing: ['egg', 'wheat bread', 'coffee'], tr: [['caffeine', 'coffee', 'medium'], ['fructans', 'wheat bread', 'low']] },
  yog: { type: 'breakfast', text: 'yoghurt and banana', ing: ['yoghurt', 'banana'], tr: [['lactose', 'yoghurt', 'medium']] },
  rice: { type: 'lunch', text: 'chicken, rice and carrots', ing: ['chicken', 'rice', 'carrot'], tr: [] },
  salad: { type: 'lunch', text: 'tuna salad with tomato', ing: ['tuna', 'tomato', 'lettuce'], tr: [] },
  soup: { type: 'lunch', text: 'potato soup with cream', ing: ['potato', 'cream'], tr: [['lactose', 'cream', 'medium'], ['high fat', 'cream', 'medium']] },
  garlic: { type: 'dinner', text: 'prawns with garlic and rice', ing: ['prawn', 'garlic', 'rice'], tr: [['fructans', 'garlic', 'high']] },
  gchick: { type: 'dinner', text: 'garlic chicken with potatoes', ing: ['chicken', 'garlic', 'potato'], tr: [['fructans', 'garlic', 'high']] },
  fish: { type: 'dinner', text: 'salmon with potatoes', ing: ['salmon', 'potato'], tr: [] },
  steak: { type: 'dinner', text: 'steak, rice, red wine', ing: ['beef', 'rice', 'red wine'], tr: [['alcohol', 'red wine', 'medium'], ['high fat', 'beef', 'medium']] },
};
function fakeDays(n = 45, start = '2026-01-05', seed = 7) {
  const R = rng(seed), pick = a => a[Math.floor(R() * a.length)], days = {}, garlicAt = [];
  for (let i = 0; i < n; i++) {
    const date = I.addDays(start, i), meals = {}, an = {};
    const plan = [[pick(['oats', 'eggs', 'yog']), '08:00'], [pick(['rice', 'salad', 'soup']), '12:30'], [R() < 0.35 ? pick(['garlic', 'gchick']) : pick(['fish', 'steak']), '19:00']];
    plan.forEach(([k, time], j) => { const d = DISHES[k], id = `t${i}_${j}`; meals[id] = { type: d.type, time, text: d.text, createdAt: j };
      if (d.ing.includes('garlic')) garlicAt.push(I.dayNo(date) * 1440 + I.dayMinutes(time));
      an[id] = { sig: I.mealSig(meals[id]), ingredients: d.ing.map(name => ({ name, source: 'stated' })), triggers: d.tr.map(([trigger, ingredient, level]) => ({ trigger, ingredient, level, confidence: 'high' })), nutrition: { kcal: 500, protein: 25, carbs: 50, fat: 18, fibre: 5 }, questions: [] }; });
    const bloating = {};
    for (const p of I.PERIODS) { if (R() < 0.12) continue;      // some blanks
      const t = I.dayNo(date) * 1440 + (p.from + p.to) / 2, hit = garlicAt.some(g => t - g >= 360 && t - g < 1440);
      bloating[p.id] = Math.max(0, Math.min(10, Math.round({ morning: 1, midday: 2, evening: 3, night: 2 }[p.id] + (hit ? 4 : 0) + (R() - .5) * 2))); }
    days[date] = { v: 1, date, updatedAt: 1, meals, bloating, analysis: { at: 1, meals: an }, factors: { stress: Math.floor(R() * 10), sleep: 5 + Math.floor(R() * 4) } };
    if (R() < 0.8) { if (Object.values(bloating).some(v => v >= 6)) days[date].symptoms = { s1: { name: 'bloating', severity: 6, time: '09:00' } }; else days[date].noOther = true; }
  }
  return days;
}
globalThis.fakeDays = fakeDays;
if (typeof module !== 'undefined') module.exports = { fakeDays };
