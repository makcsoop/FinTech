/* ============================================================
   Honey Money · технический анализ в браузере
   Те же индикаторы, что у сервера (live/tech.py) и модели (src/hm2/facts.py):
   EMA с затравкой первой точкой, сглаживание Уайлдера, ATR14, RSI14, ADX14, Supertrend(10, 3).
   Тренд — 4 условия: close > EMA20 · EMA20 > EMA50 · EMA20 растёт (к бару −3) · Supertrend вверх.
   Совпадение с Python проверяет tools/test_tech.py.

   Свечи: [tsSec, open, close, high, low, volume] — порядок o, c, h, l, как в /api/watch.
   Тексты — описательные факты, без «покупать/продавать».

   HMTech.facts(candles)                  — тренд 0–4 вверх/вниз, ADX, RSI, ATR%, объём к обычному
   HMTech.segment(candles)                — анализ выделенного отрезка графика
   HMTech.describe(summary, t, plural)    — текст по ответу /api/tech
   HMTech.describeSegment(seg, t, plural, locale)
   ============================================================ */
(function (root) {
  'use strict';
  const MIN_BARS = 30;
  const num = (x) => (x == null || !isFinite(x) ? null : x);
  const col = (cs, j) => cs.map((k) => +k[j] || 0);

  /* ---------- индикаторы (массивы той же длины, NaN в начале) ---------- */
  function ema(x, n) {
    const out = new Array(x.length); if (!x.length) return out;
    const k = 2 / (n + 1); out[0] = x[0];
    for (let i = 1; i < x.length; i++) out[i] = x[i] * k + out[i - 1] * (1 - k);
    return out;
  }
  function wilder(x, n) {
    const out = new Array(x.length).fill(NaN);
    if (x.length < n) return out;
    let s = 0; let m = 0;
    for (let i = 0; i < n; i++) if (!Number.isNaN(x[i])) { s += x[i]; m++; }
    out[n - 1] = m ? s / m : NaN;
    for (let i = n; i < x.length; i++) out[i] = (out[i - 1] * (n - 1) + x[i]) / n;
    return out;
  }
  function sma(x, n) {
    const out = new Array(x.length).fill(NaN); let s = 0;
    for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function trueRange(h, l, c) {
    return c.map((_, i) => { const pc = i ? c[i - 1] : c[0]; return Math.max(h[i] - l[i], Math.abs(h[i] - pc), Math.abs(l[i] - pc)); });
  }
  const atr = (h, l, c, n = 14) => wilder(trueRange(h, l, c), n);
  function rsi(c, n = 14) {
    const d = c.map((x, i) => (i ? x - c[i - 1] : 0));
    const up = wilder(d.map((x) => Math.max(x, 0)), n); const dn = wilder(d.map((x) => Math.max(-x, 0)), n);
    return up.map((u, i) => { const rs = dn[i] > 0 ? u / dn[i] : Infinity; return 100 - 100 / (1 + rs); });
  }
  function adx(h, l, c, n = 14) {
    const pdm = []; const ndm = [];
    for (let i = 0; i < c.length; i++) {
      const up = i ? h[i] - h[i - 1] : 0; const dn = i ? -(l[i] - l[i - 1]) : 0;
      pdm.push(up > dn && up > 0 ? up : 0); ndm.push(dn > up && dn > 0 ? dn : 0);
    }
    const tr = wilder(trueRange(h, l, c), n); const p = wilder(pdm, n); const q = wilder(ndm, n);
    const dx = c.map((_, i) => {
      const pdi = 100 * p[i] / tr[i]; const ndi = 100 * q[i] / tr[i]; const s = pdi + ndi;
      const v = s === 0 ? NaN : 100 * Math.abs(pdi - ndi) / s;
      return Number.isNaN(v) ? 0 : v === Infinity ? Number.MAX_VALUE : v;   // как np.nan_to_num
    });
    return wilder(dx, n);
  }
  /** Supertrend(10, 3) — направление на последнем баре; полосы с первого бара с готовым ATR (как live/tech.py) */
  function supertrendUp(h, l, c, n = 10, mult = 3) {
    const a = atr(h, l, c, n); const s = a.findIndex((x) => !Number.isNaN(x));
    if (s < 0) return null;
    const U = (i) => (h[i] + l[i]) / 2 + mult * a[i]; const L = (i) => (h[i] + l[i]) / 2 - mult * a[i];
    let fu = U(s); let fl = L(s); let up = true;
    for (let i = s + 1; i < c.length; i++) {
      const u = U(i); const lo = L(i);
      fu = (u < fu || c[i - 1] > fu) ? u : fu;
      fl = (lo > fl || c[i - 1] < fl) ? lo : fl;
      if (up && c[i] < fl) up = false; else if (!up && c[i] > fu) up = true;
    }
    return up;
  }
  /** линейная регрессия y по индексу: наклон, сдвиг, R² */
  function linreg(y) {
    const n = y.length; if (n < 2) return { slope: 0, intercept: y[0] || 0, r2: 0 };
    let sx = 0; let sy = 0; let sxx = 0; let sxy = 0; let syy = 0;
    for (let i = 0; i < n; i++) { sx += i; sy += y[i]; sxx += i * i; sxy += i * y[i]; syy += y[i] * y[i]; }
    const vx = n * sxx - sx * sx; const vy = n * syy - sy * sy; const cov = n * sxy - sx * sy;
    const slope = vx ? cov / vx : 0;
    return { slope, intercept: (sy - slope * sx) / n, r2: vx && vy ? (cov * cov) / (vx * vy) : 0 };
  }

  /* ---------- факты ---------- */
  function facts(cs) {
    const out = { bars: cs.length, last: null, trend_up: null, trend_down: null, adx: null, rsi: null, atr_pct: null,
      vol_vs_typical: null, ema20: null, ema50: null, supertrend_up: null };
    if (!cs.length) return out;
    const c = col(cs, 2); const h = col(cs, 3); const l = col(cs, 4); const v = col(cs, 5);
    out.last = c[c.length - 1];
    if (cs.length < MIN_BARS) return out;
    const e20 = ema(c, 20); const e50 = ema(c, 50); const n = c.length;
    const st = supertrendUp(h, l, c); const slopeUp = e20[n - 1] > e20[n - 4];
    out.trend_up = [c[n - 1] > e20[n - 1], e20[n - 1] > e50[n - 1], slopeUp, st === true].filter(Boolean).length;
    out.trend_down = [c[n - 1] < e20[n - 1], e20[n - 1] < e50[n - 1], !slopeUp, st === false].filter(Boolean).length;
    out.adx = num(adx(h, l, c)[n - 1]); out.rsi = num(rsi(c)[n - 1]);
    out.ema20 = e20[n - 1]; out.ema50 = e50[n - 1]; out.supertrend_up = st;
    const a = num(atr(h, l, c)[n - 1]); if (a != null && c[n - 1]) out.atr_pct = a / c[n - 1] * 100;
    if (n > 21) { let s = 0; for (let i = n - 21; i < n - 1; i++) s += v[i]; const m = s / 20; if (m > 0) out.vol_vs_typical = v[n - 1] / m; }
    return out;
  }

  /** выделенный отрезок графика */
  function segment(cs) {
    if (!cs || !cs.length) return null;
    const o = col(cs, 1); const c = col(cs, 2); const h = col(cs, 3); const l = col(cs, 4); const v = col(cs, 5);
    const n = c.length; const open = o[0] || c[0]; const close = c[n - 1];
    const high = Math.max(...h); const low = Math.min(...l);
    let peak = open; let trough = open; let dd = 0; let ru = 0;
    for (let i = 0; i < n; i++) {
      peak = Math.max(peak, h[i]); dd = Math.min(dd, (l[i] / peak - 1) * 100);
      trough = Math.min(trough, l[i]); ru = Math.max(ru, (h[i] / trough - 1) * 100);
    }
    const ret = []; for (let i = 1; i < n; i++) if (c[i - 1]) ret.push((c[i] / c[i - 1] - 1) * 100);
    const mean = ret.reduce((s, x) => s + x, 0) / (ret.length || 1);
    const sd = ret.length > 1 ? Math.sqrt(ret.reduce((s, x) => s + (x - mean) ** 2, 0) / (ret.length - 1)) : 0;
    const lr = linreg(c); const mid = c.reduce((s, x) => s + x, 0) / n;
    const vt = v.reduce((s, x) => s + x, 0);
    let ups = 0; for (let i = 0; i < n; i++) if (c[i] > o[i]) ups++;
    const r = n > 14 ? num(rsi(c)[n - 1]) : null;
    return {
      bars: n, from: cs[0][0], to: cs[n - 1][0], open, close,
      change_pct: open ? (close / open - 1) * 100 : null, high, low, range_pct: low ? (high / low - 1) * 100 : null,
      max_drawdown_pct: dd, max_runup_pct: ru, volatility_pct: sd,
      slope_pct_per_bar: mid ? lr.slope / mid * 100 : 0, r2: lr.r2, up_bars_share: ups / n,
      volume_total: vt, volume_avg: vt / n, trend: n >= MIN_BARS ? facts(cs) : null, rsi_end: r,
    };
  }

  /* ---------- тексты ---------- */
  const nf = (x, d, loc) => (x == null ? '—' : x.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d }));
  const sg = (x, d, loc) => (x == null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${nf(Math.abs(x), d, loc)}`);
  const pd = (x) => (x < 1 ? 4 : x < 100 ? 2 : x < 10000 ? 1 : 0);
  const rub = (x, loc) => (x == null ? '—' : `${nf(x, pd(x), loc)} ₽`);
  const tone = (x, eps = 0.05) => (x == null ? 'neu' : x > eps ? 'pos' : x < -eps ? 'neg' : 'neu');

  function describe(s, t, plural, locale) {
    const loc = locale || (root.HMI18N && root.HMI18N.locale) || 'ru-RU';
    if (!s || !s.daily) return { state: null, title: t('Недостаточно данных для технического анализа'), chips: [], lines: [] };
    const d = s.daily; const h = s.hourly || {};
    const ST = { up: t('Восходящий тренд'), down: t('Нисходящий тренд'), flat: t('Боковик'), mixed: t('Смешанная картина') };
    const SR = { weak: t('слабый'), moderate: t('умеренный'), strong: t('сильный') };
    const title = s.state ? ST[s.state] + (s.strength && s.state !== 'flat' ? ' · ' + SR[s.strength] : '') : t('Недостаточно данных для технического анализа');
    const stTone = s.state === 'up' ? 'pos' : s.state === 'down' ? 'neg' : 'neu';
    const chips = [];
    if (d.trend_up != null) chips.push({ k: 'trend_d', label: t('Тренд, день'), value: d.trend_up >= d.trend_down ? t('{n} из 4 вверх', { n: d.trend_up }) : t('{n} из 4 вниз', { n: d.trend_down }), tone: d.trend_up >= 3 ? 'pos' : d.trend_down >= 3 ? 'neg' : 'neu' });
    if (h.trend_up != null) chips.push({ k: 'trend_h', label: t('Тренд, час'), value: h.trend_up >= h.trend_down ? t('{n} из 4 вверх', { n: h.trend_up }) : t('{n} из 4 вниз', { n: h.trend_down }), tone: h.trend_up >= 3 ? 'pos' : h.trend_down >= 3 ? 'neg' : 'neu' });
    if (d.adx != null) chips.push({ k: 'adx', label: 'ADX', value: nf(d.adx, 0, loc), tone: 'neu' });
    if (d.rsi != null) chips.push({ k: 'rsi', label: 'RSI', value: nf(d.rsi, 0, loc), tone: s.rsi_zone === 'overbought' ? 'warn' : s.rsi_zone === 'oversold' ? 'warn' : 'neu' });
    if (d.volatility_20d != null) chips.push({ k: 'vol', label: t('Волатильность'), value: `${nf(d.volatility_20d, 0, loc)}%`, tone: 'neu' });
    if (s.score != null) chips.push({ k: 'score', label: t('Тех. балл'), value: sg(s.score, 2, loc), tone: tone(s.score, 0.1) });

    const lines = [];
    if (d.vs_sma50_pct != null && d.vs_sma200_pct != null) {
      lines.push(t('Цена {a} SMA50 на {x}% и {b} SMA200 на {y}%', {
        a: d.vs_sma50_pct >= 0 ? t('выше') : t('ниже'), x: nf(Math.abs(d.vs_sma50_pct), 1, loc),
        b: d.vs_sma200_pct >= 0 ? t('выше') : t('ниже'), y: nf(Math.abs(d.vs_sma200_pct), 1, loc) }));
    } else if (d.vs_sma50_pct != null) {
      lines.push(t('Цена {a} SMA50 на {x}%', { a: d.vs_sma50_pct >= 0 ? t('выше') : t('ниже'), x: nf(Math.abs(d.vs_sma50_pct), 1, loc) }));
    }
    if (d.golden_cross) lines.push(t('SMA50 недавно пересекла SMA200 снизу вверх («золотой крест»)'));
    if (d.death_cross) lines.push(t('SMA50 недавно пересекла SMA200 сверху вниз («крест смерти»)'));
    if (d.adx != null) {
      lines.push(d.adx < 20 ? t('ADX {x} — выраженного тренда нет', { x: nf(d.adx, 0, loc) })
        : d.adx <= 30 ? t('ADX {x} — тренд умеренной силы', { x: nf(d.adx, 0, loc) })
          : t('ADX {x} — сильный тренд', { x: nf(d.adx, 0, loc) }));
    }
    if (d.rsi != null) {
      lines.push(d.rsi > 70 ? t('RSI {x} — зона перекупленности', { x: nf(d.rsi, 0, loc) })
        : d.rsi >= 65 ? t('RSI {x} — близко к перекупленности', { x: nf(d.rsi, 0, loc) })
          : d.rsi < 30 ? t('RSI {x} — зона перепроданности', { x: nf(d.rsi, 0, loc) })
            : d.rsi <= 35 ? t('RSI {x} — близко к перепроданности', { x: nf(d.rsi, 0, loc) })
              : t('RSI {x} — нейтральная зона', { x: nf(d.rsi, 0, loc) }));
    }
    if (h.trend_up != null && s.state && s.state !== 'flat') {
      const hu = h.trend_up >= 3; const hd = h.trend_down >= 3;
      if ((s.state === 'up' && hd) || (s.state === 'down' && hu)) lines.push(t('На часовом графике движение против дневного тренда — возможна коррекция'));
      else if ((s.state === 'up' && hu) || (s.state === 'down' && hd)) lines.push(t('Часовой график подтверждает дневной тренд'));
    }
    const sup = (d.support || [])[0]; const res = (d.resistance || [])[0];
    if (sup != null && res != null) lines.push(t('Ближайшая поддержка {s}, сопротивление {r}', { s: rub(sup, loc), r: rub(res, loc) }));
    else if (sup != null) lines.push(t('Ближайшая поддержка {s}; выше цены уровней сопротивления за полгода нет', { s: rub(sup, loc) }));
    else if (res != null) lines.push(t('Ближайшее сопротивление {r}; ниже цены уровней поддержки за полгода нет', { r: rub(res, loc) }));
    if (d.from_high_pct != null && d.high_52w != null) {
      lines.push(d.from_high_pct > -1 ? t('Цена у годового максимума ({h})', { h: rub(d.high_52w, loc) })
        : t('До годового максимума {h}: {x}%', { h: rub(d.high_52w, loc), x: nf(Math.abs(d.from_high_pct), 1, loc) }));
    }
    if (d.volatility_20d != null) lines.push(t('Волатильность {x}% годовых (20 дней)', { x: nf(d.volatility_20d, 0, loc) }));
    const ch = d.change_pct || {};
    const per = [['1w', t('неделя')], ['1m', t('месяц')], ['3m', t('3 месяца')], ['1y', t('год')]].filter(([k]) => ch[k] != null);
    if (per.length) lines.push(t('Изменение: {list}', { list: per.map(([k, lb]) => `${lb} ${sg(ch[k], 1, loc)}%`).join(' · ') }));
    if (h.vol_vs_typical != null && h.vol_vs_typical >= 2) lines.push(t('Объём последнего часа в {x} раза выше обычного', { x: nf(h.vol_vs_typical, 1, loc) }));
    return { state: s.state, tone: stTone, title, chips, lines };
  }

  function describeSegment(g, t, plural, locale) {
    const loc = locale || (root.HMI18N && root.HMI18N.locale) || 'ru-RU';
    if (!g) return { title: '', tone: 'neu', chips: [], lines: [] };
    const dt = (s) => new Date(s * 1000).toLocaleDateString(loc, { day: 'numeric', month: 'short' });
    const tm = (s) => new Date(s * 1000).toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const sameDay = new Date(g.from * 1000).toDateString() === new Date(g.to * 1000).toDateString();
    const span = sameDay ? `${tm(g.from)} — ${new Date(g.to * 1000).toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' })}` : `${dt(g.from)} — ${dt(g.to)}`;
    const steady = g.r2 >= 0.6; const flat = Math.abs(g.change_pct || 0) < 0.5 || g.r2 < 0.2;
    const verdict = flat ? t('движение без выраженного направления')
      : g.change_pct > 0 ? (steady ? t('устойчивый рост') : t('рост с откатами'))
        : (steady ? t('устойчивое снижение') : t('снижение с отскоками'));
    const title = t('{span}: {x}% — {v}', { span, x: sg(g.change_pct, 2, loc), v: verdict });
    const chips = [
      { k: 'chg', label: t('Изменение'), value: `${sg(g.change_pct, 2, loc)}%`, tone: tone(g.change_pct) },
      { k: 'range', label: t('Диапазон'), value: `${rub(g.low, loc)} — ${rub(g.high, loc)}`, tone: 'neu' },
      { k: 'dd', label: t('Макс. просадка'), value: `${sg(g.max_drawdown_pct, 2, loc)}%`, tone: g.max_drawdown_pct < -0.05 ? 'neg' : 'neu' },
      { k: 'ru', label: t('Макс. рост'), value: `${sg(g.max_runup_pct, 2, loc)}%`, tone: g.max_runup_pct > 0.05 ? 'pos' : 'neu' },
      { k: 'bars', label: t('Свечей'), value: nf(g.bars, 0, loc), tone: 'neu' },
    ];
    const lines = [
      t('Наклон {x}% за свечу (R² {r}) — {v}', { x: sg(g.slope_pct_per_bar, 3, loc), r: nf(g.r2, 2, loc), v: steady ? t('движение ровное') : t('движение рваное') }),
      t('Растущих свечей {x}%, волатильность {v}% за свечу', { x: nf(g.up_bars_share * 100, 0, loc), v: nf(g.volatility_pct, 2, loc) }),
      t('Размах {x}%: от {lo} до {hi}', { x: nf(g.range_pct, 2, loc), lo: rub(g.low, loc), hi: rub(g.high, loc) }),
    ];
    if (g.rsi_end != null) lines.push(t('RSI в конце отрезка {x}', { x: nf(g.rsi_end, 0, loc) }));
    if (g.trend) {
      const tu = g.trend.trend_up; const td = g.trend.trend_down;
      lines.push(tu >= td ? t('Тренд на отрезке: {n} из 4 условий вверх', { n: tu }) : t('Тренд на отрезке: {n} из 4 условий вниз', { n: td }));
    } else {
      lines.push(t('Для оценки тренда выделите не меньше {n} свечей', { n: MIN_BARS }));
    }
    return { title, tone: flat ? 'neu' : tone(g.change_pct), chips, lines };
  }

  root.HMTech = { ema, sma, wilder, atr, rsi, adx, supertrendUp, linreg, facts, segment, describe, describeSegment, MIN_BARS };
})(typeof window !== 'undefined' ? window : globalThis);
