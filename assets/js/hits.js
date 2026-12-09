/* Honey Money · как сработали оценки Мани на истории.
   Общий расчёт для терминала, главной и закрытой статистики (/admin/).
   Сигнал: оценка Мани с явным знаком (|s| ≥ 0,05); выход — через сутки по часовым свечам
   (если суток ещё нет — через час, такой сигнал помечается early и в итог не входит). */
(function () {
  'use strict';
  const HOUR = 3600; const DAY = 86400;
  // публично показываем статистику только по этим бумагам, остальное — в /admin/
  const PUBLIC = ['LKOH', 'ROSN', 'GAZP'];

  function backtest(vds, c) {
    if (!c || c.length < 2) return [];
    const out = [];
    for (const v of (vds || []).slice().sort((x, y) => x.at - y.at)) {
      if (!v || !isFinite(v.at) || !isFinite(v.s) || Math.abs(v.s) < 0.05 || v.at < c[0][0]) continue;
      let k0 = null; for (const k of c) { if (k[0] <= v.at) k0 = k; else break; }
      if (!k0) continue;
      let k1 = c.find((k) => k[0] >= v.at + DAY); let early = false;
      if (!k1) { k1 = c.find((k) => k[0] >= v.at + HOUR); early = true; }
      const p0 = k0[2]; const p1 = k1 ? k1[2] : null;
      const ch = p1 != null && p0 ? (p1 / p0 - 1) * 100 : null;
      out.push({ at: v.at, s: v.s, p0, p1, ch, early, exit: k1 ? k1[0] : null, hit: ch == null ? null : ch !== 0 && Math.sign(ch) === Math.sign(v.s) });
    }
    return out;
  }

  // итог: { rows, done, x, y, pct, strat, hold } или null, если завершённых сигналов меньше двух
  function summary(vds, c) {
    const rows = backtest(vds, c);
    const done = rows.filter((r) => !r.early && r.ch != null);
    if (done.length < 2) return { rows, done, x: 0, y: done.length, pct: null, strat: null, hold: null };
    const x = done.filter((r) => r.hit).length; const y = done.length;
    const strat = done.reduce((a, r) => a + (r.s > 0 ? r.ch : -r.ch), 0);
    const lastExit = Math.max(...done.map((r) => r.exit));
    const kEnd = c.filter((k) => k[0] <= lastExit).pop(); const p0 = done[0].p0;
    const hold = kEnd && p0 ? (kEnd[2] / p0 - 1) * 100 : null;
    return { rows, done, x, y, pct: Math.round(x / y * 100), strat, hold };
  }

  window.HMHits = { PUBLIC, isPublic: (t) => PUBLIC.includes(String(t || '').toUpperCase()), backtest, summary };
})();
