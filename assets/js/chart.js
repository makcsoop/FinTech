/* ============================================================
   Honey Money · график цены уровня брокерского терминала
   Чистый canvas, без библиотек и сборки (CSP script-src 'self').

   const ch = HMChart.create(container, { t, locale, height });
   ch.setData({ candles, tf: '1h'|'1d', events, verdicts, since, keepView });
     height — число или функция (пересчитывается при изменении ширины), напр. () => innerHeight * 0.5.
     candles — [tsSec, open, close, high, low, volume] (порядок o, c, h, l — как в /api/watch).
     Ось X — по индексу бара: ночи и выходные не оставляют пустот, подписи времени — по ts (время МСК).
   ch.setType('candles'|'line'|'area'); ch.setIndicators({ ema20, ema50, sma50, sma200, bb, volume, rsi });
   ch.on('select'|'view'|'pick'|'verdict'|'miss'|'draw', fn); ch.select(i0, i1); ch.clearSelection(); ch.highlight(id);
   ch.fit(); ch.resize(); ch.destroy(); ch.getState(); ch.overlay(); ch.anchor(id);
     events[]: { id, ts, title, rel: 'core'|'mention', tone: 1|0|-1, ... } — дорожка «Новости» под ценой;
     verdicts[]: { at, s, why } — дорожка «Мани». Поле цены маркерами не загромождаем.
     'pick' → (id, { x, y, ids }) — клик/тап по отметке новостей: id новости, координаты отметки в слое сцены
       и id всех новостей кластера по времени (второй аргумент можно не читать — старые обработчики работают как раньше);
     'verdict' → { at, s, why, ... } (клик по отметке оценки); 'miss' → { x, y } — тап по пустому месту графика (без сдвига);
     'draw' → { W, H, plotW, railTop } — после каждой отрисовки (чтобы двигать свои подсказки вслед за графиком).
   ch.overlay() — слой поверх сцены для своих карточек (сам слой прозрачен для указателя, дочерние элементы — нет);
   ch.anchor(id) → { x, y, r, ids, inView } — где на дорожке «Новости» сейчас отметка новости (null, если новости нет).

   Управление: колесо / щипок трекпада — зум вокруг курсора, shift+колесо и горизонтальная прокрутка — сдвиг,
   перетаскивание (одним пальцем) — сдвиг, щипок двумя пальцами — зум, правая шкала — растяжение по Y (двойной клик — авто), двойной клик — вписать,
   «Отрезок» или shift+перетаскивание — выделить отрезок (на таче — долгое нажатие), клавиши + − ← → Home Esc.
   ============================================================ */
(function () {
  'use strict';

  /* ---------- индикаторы (как в модели: EMA с затравкой первым значением, RSI по Уайлдеру) ---------- */
  function ema(x, n) {
    const out = new Array(x.length).fill(NaN); if (!x.length) return out;
    const k = 2 / (n + 1); out[0] = x[0];
    for (let i = 1; i < x.length; i++) out[i] = x[i] * k + out[i - 1] * (1 - k);
    return out;
  }
  function sma(x, n) {
    const out = new Array(x.length).fill(NaN); let s = 0;
    for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  function rsi(x, n) {
    n = n || 14;
    const out = new Array(x.length).fill(NaN); if (x.length <= n) return out;
    let g = 0; let l = 0;
    for (let i = 1; i <= n; i++) { const d = x[i] - x[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n;
    out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < x.length; i++) {
      const d = x[i] - x[i - 1];
      g = (g * (n - 1) + (d > 0 ? d : 0)) / n; l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function bollinger(x, n, k) {
    n = n || 20; k = k || 2;
    const mid = sma(x, n); const up = new Array(x.length).fill(NaN); const dn = new Array(x.length).fill(NaN);
    for (let i = n - 1; i < x.length; i++) {
      let v = 0; for (let j = i - n + 1; j <= i; j++) v += (x[j] - mid[i]) ** 2;
      const sd = Math.sqrt(v / n); up[i] = mid[i] + k * sd; dn[i] = mid[i] - k * sd;
    }
    return { mid, up, dn };
  }

  const C = {
    up: '#DFF867', down: '#F08A6C', text: '#A5A296', textHi: '#FAF8F3', grid: 'rgba(250,248,243,.06)',
    axisLine: 'rgba(250,248,243,.10)', cross: 'rgba(250,248,243,.38)', ink: '#151512', panel: '#23231E',
    ema20: '#8EC5FF', ema50: '#E9B949', sma50: '#C792EA', sma200: 'rgba(250,248,243,.75)', bb: '#A5A296', rsi: '#E9B949',
    neu: '#CFC7B8', sel: 'rgba(223,248,103,.10)', selEdge: 'rgba(223,248,103,.55)',
  };
  // приглушённые тона для дорожек под ценой: без кислотного лайма, мягко на тёмном
  const TONE = { pos: [190, 208, 120], neg: [214, 146, 124], neu: [186, 180, 166], mute: [165, 162, 150] };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const IND_DEFAULT = { ema20: true, ema50: false, sma50: false, sma200: false, bb: false, volume: true, rsi: false };
  const FONT = '"Manrope", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
  const ICON = {
    candles: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3v3M6 13v4M14 2v4M14 12v5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="4" y="6" width="4" height="7" rx="1" fill="currentColor"/><rect x="12" y="6" width="4" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    line: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 15l5-5 4 3 7-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    area: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 15l5-5 4 3 7-8v13H2z" fill="currentColor" opacity=".35"/><path d="M2 15l5-5 4 3 7-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    range: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 3v14M15 3v14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><rect x="5" y="6" width="10" height="8" fill="currentColor" opacity=".3"/><path d="M8 10h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    minus: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 13l4 4M6.5 9h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    plus: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13 13l4 4M6.5 9h5M9 6.5v5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    fit: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 12l3-3 2 2 3-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    full: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V3h5M12 3h5v5M17 12v5h-5M8 17H3v-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    exit: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3v5H3M12 3v5h5M17 12h-5v5M3 12h5v5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ind: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 14c3-6 6-6 8-2s5 4 8-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M2 9c3-3 6-3 8 0s5 2 8-2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".5"/></svg>',
  };

  function create(container, opts) {
    opts = opts || {};
    const t = opts.t || ((s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : s));
    const loc = opts.locale || 'ru-RU';
    const en = /^en/.test(loc);
    const plural = opts.plural || (window.HMI18N && window.HMI18N.plural) || ((k, ru, e) => {
      if (en) return Math.abs(k) === 1 ? e[0] : e[1];
      const a = Math.abs(k) % 100; const b = a % 10;
      return ru[a >= 11 && a <= 14 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2];
    });
    const fixedH = () => (typeof opts.height === 'function' ? opts.height() : opts.height) || null;

    /* ---------- DOM ---------- */
    container.classList.add('hmc');
    container.innerHTML = `
      <div class="hmc__bar" role="toolbar" aria-label="${t('Инструменты графика')}">
        <div class="hmc__seg" role="radiogroup" aria-label="${t('Тип графика')}">
          <button type="button" role="radio" data-type="candles" aria-label="${t('Свечи')}" title="${t('Свечи')}">${ICON.candles}</button>
          <button type="button" role="radio" data-type="line" aria-label="${t('Линия')}" title="${t('Линия')}">${ICON.line}</button>
          <button type="button" role="radio" data-type="area" aria-label="${t('Область')}" title="${t('Область')}">${ICON.area}</button>
        </div>
        <div class="hmc__dd">
          <button type="button" class="hmc__btn hmc__btn--txt" data-act="ind" aria-haspopup="true" aria-expanded="false">${ICON.ind}<span>${t('Индикаторы')}</span><i aria-hidden="true">▾</i></button>
          <div class="hmc__pop" role="menu" hidden>
            ${[['ema20', 'EMA 20'], ['ema50', 'EMA 50'], ['sma50', 'SMA 50'], ['sma200', 'SMA 200'], ['bb', t('Полосы Боллинджера')], ['volume', t('Объём')], ['rsi', 'RSI 14']]
              .map(([k, l]) => `<label class="hmc__opt"><input type="checkbox" data-ind="${k}"><i class="hmc__sw hmc__sw--${k}"></i><span>${l}</span></label>`).join('')}
          </div>
        </div>
        <button type="button" class="hmc__btn hmc__btn--txt" data-act="range" aria-pressed="false" title="${t('Выделить отрезок для анализа (или shift + перетаскивание)')}">${ICON.range}<span>${t('Отрезок')}</span></button>
        <span class="hmc__sp"></span>
        <button type="button" class="hmc__btn" data-act="out" aria-label="${t('Отдалить')}" title="${t('Отдалить')}">${ICON.minus}</button>
        <button type="button" class="hmc__btn" data-act="in" aria-label="${t('Приблизить')}" title="${t('Приблизить')}">${ICON.plus}</button>
        <button type="button" class="hmc__btn" data-act="fit" aria-label="${t('Вписать весь период')}" title="${t('Вписать весь период')}">${ICON.fit}</button>
        <button type="button" class="hmc__btn" data-act="full" aria-label="${t('На весь экран')}" title="${t('На весь экран')}">${ICON.full}</button>
      </div>
      <div class="hmc__stage">
        <canvas class="hmc__cv" tabindex="0" role="img"></canvas>
        <div class="hmc__legend" aria-hidden="true"></div>
        <div class="hmc__selchip" hidden><span></span><button type="button" aria-label="${t('Сбросить отрезок')}">×</button></div>
        <div class="hmc__tip" hidden></div>
        <div class="hmc__ov"></div>
      </div>`;
    const $ = (s) => container.querySelector(s);
    const bar = $('.hmc__bar'); const stage = $('.hmc__stage'); const cv = $('.hmc__cv');
    const legendEl = $('.hmc__legend'); const chip = $('.hmc__selchip'); const tip = $('.hmc__tip'); const pop = $('.hmc__pop'); const ov = $('.hmc__ov');
    const ctx = cv.getContext('2d');

    /* ---------- состояние ---------- */
    let K = []; let tf = '1h'; let events = []; let verdicts = []; let since = null;
    let closes = []; let calc = {};
    let type = 'candles'; let ind = Object.assign({}, IND_DEFAULT);
    let v0 = 0; let v1 = 1;                 // видимое окно в индексах баров (дробное)
    let yFactor = 1;                        // растяжение по Y (правая шкала)
    let sel = null;                         // { i0, i1 }
    let selMode = false;
    let hover = null;                       // { x, y }
    let hiId = null;
    let W = 0; let H = 0; let dpr = 1; let L = null;
    let raf = 0; let destroyed = false;
    let clusters = [];                      // отметки на дорожках: { lane: 'news'|'vd', x, y, r, items }
    let hotKey = '';                        // отметка под курсором
    let pendingHome = false;                // стартовый вид отложен до появления реальной ширины
    const listeners = { select: [], view: [], pick: [], verdict: [], miss: [], draw: [] };
    const emit = (ev, ...a) => listeners[ev].forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } });

    const priceDec = (x) => { const a = Math.abs(x); return a < 1 ? 4 : a < 10000 ? 2 : 0; };
    const num = (x, d) => x.toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d });
    const price = (x) => (x == null || !isFinite(x) ? '—' : num(x, priceDec(x)));
    const pct = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${num(Math.abs(x), 2)}%`;
    const vol = (v) => {
      if (v == null || !isFinite(v)) return '—';
      const a = Math.abs(v);
      if (a >= 1e9) return t('{n} млрд', { n: num(v / 1e9, 1) });
      if (a >= 1e6) return t('{n} млн', { n: num(v / 1e6, 1) });
      if (a >= 1e3) return t('{n} тыс.', { n: num(v / 1e3, 1) });
      return num(v, 0);
    };
    const TZ = { timeZone: 'Europe/Moscow' };
    const F = {
      day: new Intl.DateTimeFormat(loc, Object.assign({ day: 'numeric', month: 'short' }, TZ)),
      mon: new Intl.DateTimeFormat(loc, Object.assign({ month: 'short' }, TZ)),
      year: new Intl.DateTimeFormat(loc, Object.assign({ year: 'numeric' }, TZ)),
      hour: new Intl.DateTimeFormat(loc, Object.assign({ hour: '2-digit', minute: '2-digit', hour12: false }, TZ)),
      full1h: new Intl.DateTimeFormat(loc, Object.assign({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }, TZ)),
      full1d: new Intl.DateTimeFormat(loc, Object.assign({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, TZ)),
      dayY: new Intl.DateTimeFormat(loc, Object.assign({ day: 'numeric', month: 'short', year: 'numeric' }, TZ)),
    };
    const fmt = (f, ts) => f.format(new Date(ts * 1000));
    const fullTime = (ts) => fmt(tf === '1d' ? F.full1d : F.full1h, ts);
    const msk = (ts) => { const d = new Date((ts + 10800) * 1000); return { day: Math.floor((ts + 10800) / 86400), m: d.getUTCMonth(), y: d.getUTCFullYear(), d: d.getUTCDate() }; };
    const barDur = () => (tf === '1d' ? 86400 : 3600);

    /* ---------- окно просмотра ---------- */
    const n = () => K.length;
    const span = () => v1 - v0;
    const minSpan = () => Math.min(12, Math.max(2, n()));
    const maxSpan = () => Math.max(minSpan(), n() * 1.15 + 4);
    function clampView() {
      let s = Math.max(minSpan(), Math.min(maxSpan(), span()));
      if (!isFinite(s)) s = minSpan();
      const N = n();
      // хотя бы несколько баров на экране; справа — немного воздуха, как в терминалах
      let a = v0;
      a = Math.max(-s * 0.5 + Math.min(3, N), Math.min(a, N - Math.min(3, N)));
      if (a + s > N + s * 0.5) a = N + s * 0.5 - s;
      v0 = a; v1 = a + s;
    }
    function fit() {
      const N = n(); const pad = Math.max(1, N * 0.04);
      pendingHome = false; v0 = 0; v1 = Math.max(N + pad, minSpan()); yFactor = 1; clampView(); viewChanged(); draw();
    }
    // стартовый вид: последние бары так, чтобы свеча была не уже ~8 px (на телефоне ~7), остальное — прокруткой/зумом
    function homeView() {
      const N = n(); const plotW = Math.max(40, W - 66);
      pendingHome = W < 120;
      const minB = W < 520 ? 7 : 8.5;
      const maxBars = Math.max(minSpan(), Math.floor(plotW / minB));
      const pad = Math.max(1, Math.min(4, N * 0.04));
      if (N + pad <= maxBars) { v0 = 0; v1 = Math.max(N + pad, minSpan()); } else { v1 = N + Math.min(3, maxBars * 0.04 + 1); v0 = v1 - maxBars; }
      yFactor = 1; clampView();
    }
    function zoomAt(factor, px) {
      if (!n() || !L) return;
      pendingHome = false;
      const anchor = v0 + (px / L.plotW) * span();
      let s = span() * factor; s = Math.max(minSpan(), Math.min(maxSpan(), s));
      v0 = anchor - (px / L.plotW) * s; v1 = v0 + s; clampView(); viewChanged(); draw();
    }
    function panBy(bars) { pendingHome = false; v0 += bars; v1 += bars; clampView(); viewChanged(); draw(); }
    let viewT = 0;
    function viewChanged() {
      if (viewT) return;
      viewT = setTimeout(() => {
        viewT = 0; if (destroyed || !n()) return;
        const i0 = Math.max(0, Math.ceil(v0 - 0.5)); const i1 = Math.min(n() - 1, Math.floor(v1 - 0.5));
        if (i1 >= i0) emit('view', { i0, i1, from: K[i0][0], to: K[i1][0] });
      }, 100);
    }

    /* ---------- раскладка ---------- */
    function layout() {
      const AX = 66; const TB = 24;
      const plotW = Math.max(40, W - AX);
      // две тонкие дорожки под ценой: «Новости» и «Мани» (каждая — только если есть данные)
      const laneH = W < 520 ? 20 : 22;
      const newsH = events.length ? laneH : 0; const vdH = verdicts.length ? laneH : 0;
      const railH = newsH + vdH;
      const avail = Math.max(60, H - TB - railH);
      const rsiH = ind.rsi ? Math.round(avail * 0.21) : 0;
      const priceH = avail - rsiH;
      const padT = 24; const padB = ind.volume ? Math.max(28, priceH * 0.2) : 10;
      return { AX, TB, plotW, railH, rsiH, priceH, padT, padB, railTop: priceH, rsiTop: priceH + railH, timeTop: H - TB,
        newsTop: priceH, newsH, vdTop: priceH + newsH, vdH,
        volTop: priceH - Math.max(24, priceH * 0.18), volBot: priceH - 2 };
    }
    const bw = () => L.plotW / span();
    const X = (i) => (i + 0.5 - v0) * bw();
    const idxAt = (px) => Math.max(0, Math.min(n() - 1, Math.floor(v0 + px / bw())));
    let lo = 0; let hi = 1;
    const Y = (v) => L.padT + ((hi - v) / (hi - lo)) * (L.priceH - L.padT - L.padB);
    const Yinv = (y) => hi - ((y - L.padT) / (L.priceH - L.padT - L.padB)) * (hi - lo);
    const RY = (v) => L.rsiTop + 6 + ((100 - v) / 100) * (L.rsiH - 12);

    function visRange() {
      const a = Math.max(0, Math.floor(v0)); const b = Math.min(n() - 1, Math.ceil(v1));
      return [a, b];
    }
    function scaleY(a, b) {
      let mn = Infinity; let mx = -Infinity;
      for (let i = a; i <= b; i++) {
        const k = K[i];
        if (type === 'candles') { if (k[4] < mn) mn = k[4]; if (k[3] > mx) mx = k[3]; } else { if (k[2] < mn) mn = k[2]; if (k[2] > mx) mx = k[2]; }
      }
      if (!isFinite(mn)) { mn = 0; mx = 1; }
      const pad = (mx - mn) * 0.06 || Math.abs(mx) * 0.01 || 1;
      mn -= pad; mx += pad;
      const mid = (mx + mn) / 2; const half = ((mx - mn) / 2) * yFactor;
      lo = mid - half; hi = mid + half;
    }
    function niceStep(range, count) {
      const raw = range / Math.max(1, count); const mag = Math.pow(10, Math.floor(Math.log10(raw)));
      const nn = raw / mag; return (nn < 1.5 ? 1 : nn < 3 ? 2 : nn < 7 ? 5 : 10) * mag;
    }

    /* ---------- подписи времени: без наложений, по важности (год > месяц > день > час) ---------- */
    const widths = new Map();
    function tw(s, bold) {
      const key = (bold ? 'b' : 'n') + s; let w = widths.get(key);
      if (w == null) { ctx.font = `${bold ? 700 : 500} 11px ${FONT}`; w = ctx.measureText(s).width; widths.set(key, w); }
      return w;
    }
    let labelsMemo = { key: '', list: [] };
    function timeLabels(a, b) {
      const key = `${v0.toFixed(3)}|${v1.toFixed(3)}|${L.plotW}|${tf}|${n()}`;
      if (labelsMemo.key === key) return labelsMemo.list;
      const cand = [];
      const lowOk = bw() > 0.6;
      for (let i = a; i <= b; i++) {
        const m = msk(K[i][0]); const p = i > 0 ? msk(K[i - 1][0]) : null;
        if (tf === '1d') {
          if (!p || m.y !== p.y) cand.push({ i, pr: 3, s: String(m.y), b: true });
          else if (m.m !== p.m) cand.push({ i, pr: 2, s: fmt(F.mon, K[i][0]).replace('.', ''), b: true });
          else if (lowOk) cand.push({ i, pr: 1, s: String(m.d), b: false });
        } else if (!p || m.day !== p.day) cand.push({ i, pr: 2, s: fmt(F.day, K[i][0]).replace('.', ''), b: true });
        else if (lowOk) cand.push({ i, pr: 1, s: fmt(F.hour, K[i][0]), b: false });
      }
      cand.sort((x, y) => y.pr - x.pr || x.i - y.i);
      const acc = [];
      for (const c of cand) {
        const x = X(c.i); const w = tw(c.s, c.b);
        if (x - w / 2 < 2 || x + w / 2 > L.plotW - 2) continue;
        // соседи в отсортированном по x списке
        let lo2 = 0; let hi2 = acc.length;
        while (lo2 < hi2) { const mid = (lo2 + hi2) >> 1; if (acc[mid].x < x) lo2 = mid + 1; else hi2 = mid; }
        const L0 = acc[lo2 - 1]; const R0 = acc[lo2];
        if (L0 && x - L0.x < (w + L0.w) / 2 + 14) continue;
        if (R0 && R0.x - x < (w + R0.w) / 2 + 14) continue;
        acc.splice(lo2, 0, { x, w, s: c.s, b: c.b, i: c.i });
      }
      labelsMemo = { key, list: acc };
      return acc;
    }

    /* ---------- отрисовка ---------- */
    function draw() { if (!raf && !destroyed) raf = requestAnimationFrame(render); }
    function render() {
      raf = 0; if (destroyed) return;
      L = layout();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.textBaseline = 'middle';
      if (!n()) {
        ctx.fillStyle = C.text; ctx.font = `600 13px ${FONT}`; ctx.textAlign = 'center';
        ctx.fillText(t('Нет торгов за период'), W / 2, H / 2);
        legendEl.innerHTML = ''; chip.hidden = true; clusters = []; emitDraw(); return;
      }
      const [a, b] = visRange();
      scaleY(a, b);
      const B = bw();
      const pTop = 0; const pBot = L.priceH;

      // сетка и шкала цен
      const step = niceStep(hi - lo, (L.priceH - L.padT - L.padB) / 52);
      const tdec = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step) - 1e-9));
      const ticks = [];
      for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) { const y = Y(v); if (y > pTop + 8 && y < pBot - 6) ticks.push([v, y]); }
      ctx.lineWidth = 1; ctx.strokeStyle = C.grid; ctx.beginPath();
      ticks.forEach(([, y]) => { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(L.plotW, Math.round(y) + 0.5); });
      const labels = timeLabels(a, b);
      labels.forEach((l) => { const x = Math.round(l.x) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, L.timeTop); });
      ctx.stroke();

      ctx.save(); ctx.beginPath(); ctx.rect(0, pTop, L.plotW, L.priceH); ctx.clip();

      // выделенный отрезок — под графиком
      if (sel) {
        const x0 = X(sel.i0) - B / 2; const x1 = X(sel.i1) + B / 2;
        ctx.fillStyle = C.sel; ctx.fillRect(x0, pTop, x1 - x0, L.priceH);
        ctx.strokeStyle = C.selEdge; ctx.setLineDash([]); ctx.beginPath();
        ctx.moveTo(Math.round(x0) + 0.5, pTop); ctx.lineTo(Math.round(x0) + 0.5, pBot);
        ctx.moveTo(Math.round(x1) + 0.5, pTop); ctx.lineTo(Math.round(x1) + 0.5, pBot); ctx.stroke();
      }

      // Боллинджер — заливка коридора
      if (ind.bb && calc.bb) {
        ctx.fillStyle = 'rgba(165,162,150,.07)'; ctx.beginPath(); let started = false;
        for (let i = a; i <= b; i++) { const u = calc.bb.up[i]; if (!isFinite(u)) continue; const x = X(i); if (!started) { ctx.moveTo(x, Y(u)); started = true; } else ctx.lineTo(x, Y(u)); }
        for (let i = b; i >= a; i--) { const d = calc.bb.dn[i]; if (!isFinite(d)) continue; ctx.lineTo(X(i), Y(d)); }
        if (started) { ctx.closePath(); ctx.fill(); }
      }

      // объём
      if (ind.volume) {
        let vmax = 0; for (let i = a; i <= b; i++) vmax = Math.max(vmax, K[i][5] || 0);
        if (vmax > 0) {
          const hh = L.volBot - L.volTop; const w = Math.max(1, B >= 4 ? B - Math.max(1.5, Math.min(7, B * 0.28)) : B * 0.72);
          ['up', 'down'].forEach((side) => {
            ctx.fillStyle = side === 'up' ? 'rgba(223,248,103,.2)' : 'rgba(240,138,108,.22)'; ctx.beginPath();
            for (let i = a; i <= b; i++) {
              const k = K[i]; if ((k[2] >= k[1]) !== (side === 'up')) continue;
              const h = ((k[5] || 0) / vmax) * hh; ctx.rect(X(i) - w / 2, L.volBot - h, w, h);
            }
            ctx.fill();
          });
        }
      }

      // «вы следите»
      let sinceX = null;
      if (since && since >= K[0][0]) {
        const si = barOf(since); sinceX = X(si);
        ctx.strokeStyle = 'rgba(250,248,243,.2)'; ctx.setLineDash([3, 5]); ctx.beginPath();
        ctx.moveTo(Math.round(sinceX) + 0.5, pTop); ctx.lineTo(Math.round(sinceX) + 0.5, pBot); ctx.stroke(); ctx.setLineDash([]);
      }

      // подсветка выбранной новости — тихая вертикаль до дорожки новостей
      let hiX = null;
      if (hiId != null) {
        const e = events.find((x) => x.id === hiId);
        if (e) { hiX = Math.round(X(e._i)) + 0.5; ctx.strokeStyle = 'rgba(250,248,243,.32)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(hiX, pTop); ctx.lineTo(hiX, pBot); ctx.stroke(); ctx.setLineDash([]); }
      }

      // цена
      if (type === 'candles') drawCandles(a, b, B); else drawLine(a, b, type === 'area');

      // индикаторы-линии
      const lineOf = (arr, color, w) => {
        ctx.strokeStyle = color; ctx.lineWidth = w || 1.4; ctx.beginPath(); let s = false;
        const stepI = Math.max(1, Math.floor(1 / B));
        for (let i = a; i <= b; i += stepI) { const v = arr[i]; if (!isFinite(v)) { s = false; continue; } const x = X(i); const y = Y(v); if (!s) { ctx.moveTo(x, y); s = true; } else ctx.lineTo(x, y); }
        ctx.stroke(); ctx.lineWidth = 1;
      };
      if (ind.bb && calc.bb) { lineOf(calc.bb.up, 'rgba(165,162,150,.55)', 1); lineOf(calc.bb.dn, 'rgba(165,162,150,.55)', 1); lineOf(calc.bb.mid, 'rgba(165,162,150,.35)', 1); }
      if (ind.sma200) lineOf(calc.sma200, C.sma200, 1.4);
      if (ind.sma50) lineOf(calc.sma50, C.sma50, 1.4);
      if (ind.ema50) lineOf(calc.ema50, C.ema50, 1.4);
      if (ind.ema20) lineOf(calc.ema20, C.ema20, 1.4);

      // последняя цена — пунктир
      const last = K[n() - 1]; const lastUp = last[2] >= last[1]; const ly = Y(last[2]);
      ctx.strokeStyle = lastUp ? 'rgba(223,248,103,.3)' : 'rgba(240,138,108,.34)'; ctx.setLineDash([1, 3]); ctx.beginPath();
      ctx.moveTo(0, Math.round(ly) + 0.5); ctx.lineTo(L.plotW, Math.round(ly) + 0.5); ctx.stroke(); ctx.setLineDash([]);

      ctx.restore();

      // дорожки «Новости» и «Мани» под ценой
      drawLanes(a, b, B, hiX);

      // RSI
      if (ind.rsi && calc.rsi) {
        const top = L.rsiTop;
        ctx.strokeStyle = C.axisLine; ctx.beginPath(); ctx.moveTo(0, top + 0.5); ctx.lineTo(W, top + 0.5); ctx.stroke();
        ctx.fillStyle = 'rgba(233,185,73,.06)'; ctx.fillRect(0, RY(70), L.plotW, RY(30) - RY(70));
        ctx.strokeStyle = 'rgba(250,248,243,.18)'; ctx.setLineDash([3, 4]); ctx.beginPath();
        [70, 30].forEach((v) => { ctx.moveTo(0, Math.round(RY(v)) + 0.5); ctx.lineTo(L.plotW, Math.round(RY(v)) + 0.5); }); ctx.stroke(); ctx.setLineDash([]);
        ctx.save(); ctx.beginPath(); ctx.rect(0, top, L.plotW, L.rsiH); ctx.clip();
        ctx.strokeStyle = C.rsi; ctx.lineWidth = 1.4; ctx.beginPath(); let s = false;
        for (let i = a; i <= b; i++) { const v = calc.rsi[i]; if (!isFinite(v)) { s = false; continue; } const x = X(i); const y = RY(v); if (!s) { ctx.moveTo(x, y); s = true; } else ctx.lineTo(x, y); }
        ctx.stroke(); ctx.lineWidth = 1; ctx.restore();
        ctx.fillStyle = C.text; ctx.font = `600 10px ${FONT}`; ctx.textAlign = 'left';
        ctx.fillText('RSI 14', 8, top + 11);
        [70, 30].forEach((v) => ctx.fillText(String(v), L.plotW + 8, RY(v)));
        const rl = calc.rsi[n() - 1];
        if (isFinite(rl)) axisTag(RY(rl), num(rl, 1), C.rsi, C.ink);
      }

      // правая шкала
      ctx.strokeStyle = C.axisLine; ctx.beginPath(); ctx.moveTo(L.plotW + 0.5, 0); ctx.lineTo(L.plotW + 0.5, L.timeTop); ctx.moveTo(0, L.timeTop + 0.5); ctx.lineTo(W, L.timeTop + 0.5); ctx.stroke();
      ctx.fillStyle = C.text; ctx.font = `500 11px ${FONT}`; ctx.textAlign = 'left';
      ticks.forEach(([v, y]) => ctx.fillText(num(v, tdec), L.plotW + 8, y));
      axisTag(ly, price(last[2]), lastUp ? C.up : C.down, C.ink);

      // ось времени
      ctx.textAlign = 'center';
      labels.forEach((l) => { ctx.fillStyle = l.b ? C.textHi : C.text; ctx.font = `${l.b ? 700 : 500} 11px ${FONT}`; ctx.fillText(l.s, l.x, L.timeTop + L.TB / 2); });

      // «вы следите» — плашка
      if (sinceX != null && sinceX > 0 && sinceX < L.plotW) {
        const s = t('вы следите'); ctx.font = `600 9.5px ${FONT}`; const w = ctx.measureText(s).width + 12;
        const x0 = sinceX + w + 4 > L.plotW ? sinceX - w - 4 : sinceX + 4;
        const y0 = 5;
        roundRect(x0, y0, w, 14, 7, 'rgba(250,248,243,.07)'); ctx.fillStyle = C.text; ctx.textAlign = 'center'; ctx.fillText(s, x0 + w / 2, y0 + 7.5);
      }

      // перекрестие
      let li = n() - 1;
      if (hover && hover.x < L.plotW && hover.y < L.timeTop) {
        li = idxAt(hover.x); const x = Math.round(X(li)) + 0.5; const y = Math.round(hover.y) + 0.5;
        ctx.strokeStyle = C.cross; ctx.setLineDash([3, 3]); ctx.beginPath();
        ctx.moveTo(x, 0); ctx.lineTo(x, L.timeTop); ctx.moveTo(0, y); ctx.lineTo(L.plotW, y); ctx.stroke(); ctx.setLineDash([]);
        if (hover.y < L.priceH) axisTag(hover.y, price(Yinv(hover.y)), '#3A3A33', C.textHi);
        else if (ind.rsi && hover.y >= L.rsiTop) axisTag(hover.y, num(Math.max(0, Math.min(100, 100 - ((hover.y - L.rsiTop - 6) / (L.rsiH - 12)) * 100)), 1), '#3A3A33', C.textHi);
        const s = fullTime(K[li][0]); ctx.font = `600 11px ${FONT}`; const w = ctx.measureText(s).width + 16;
        const x0 = Math.max(0, Math.min(L.plotW - w, X(li) - w / 2));
        roundRect(x0, L.timeTop + 2, w, L.TB - 4, 6, '#3A3A33'); ctx.fillStyle = C.textHi; ctx.textAlign = 'center'; ctx.fillText(s, x0 + w / 2, L.timeTop + L.TB / 2);
      }
      legend(li);
      placeChip();
      emitDraw();
    }
    function emitDraw() { if (listeners.draw.length) emit('draw', { W, H, plotW: L ? L.plotW : W, railTop: L ? L.railTop : H }); }
    function roundRect(x, y, w, h, r, fill) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
    }
    function axisTag(y, s, bg, fg) {
      ctx.font = `700 11px ${FONT}`; const h = 18; const yy = Math.max(h / 2, Math.min(L.timeTop - h / 2, y));
      roundRect(L.plotW + 2, yy - h / 2, L.AX - 4, h, 5, bg); ctx.fillStyle = fg; ctx.textAlign = 'left'; ctx.fillText(s, L.plotW + 8, yy + 0.5);
    }
    function drawCandles(a, b, B) {
      if (B < 1.3) {
        // много баров на пиксель — агрегируем по столбцам пикселей
        const cols = new Map();
        for (let i = a; i <= b; i++) {
          const k = K[i]; const x = Math.round(X(i)); let c = cols.get(x);
          if (!c) { c = { o: k[1], c: k[2], h: k[3], l: k[4] }; cols.set(x, c); } else { c.c = k[2]; if (k[3] > c.h) c.h = k[3]; if (k[4] < c.l) c.l = k[4]; }
        }
        ['up', 'down'].forEach((side) => {
          ctx.strokeStyle = side === 'up' ? C.up : C.down; ctx.beginPath();
          cols.forEach((c, x) => { if ((c.c >= c.o) !== (side === 'up')) return; ctx.moveTo(x + 0.5, Y(c.h)); ctx.lineTo(x + 0.5, Y(c.l) + 1); });
          ctx.stroke();
        });
        return;
      }
      // тело ≥ 60% бара, между свечами — видимый зазор; ширина нечётная, чтобы фитиль шёл ровно по центру
      const gap = Math.max(1.5, Math.min(7, B * 0.28));
      let w = Math.max(1, Math.min(25, Math.max(B * 0.6, B - gap)));
      w = B >= 4 ? Math.max(1, Math.round(w) - (Math.round(w) % 2 === 0 ? 1 : 0)) : Math.max(1, Math.round(w));
      const half = Math.floor(w / 2);
      ['up', 'down'].forEach((side) => {
        const col = side === 'up' ? C.up : C.down;
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1; ctx.beginPath();
        for (let i = a; i <= b; i++) {
          const k = K[i]; if ((k[2] >= k[1]) !== (side === 'up')) continue;
          const x = Math.round(X(i)) + 0.5; ctx.moveTo(x, Y(k[3])); ctx.lineTo(x, Y(k[4]));
        }
        ctx.stroke(); ctx.beginPath();
        for (let i = a; i <= b; i++) {
          const k = K[i]; if ((k[2] >= k[1]) !== (side === 'up')) continue;
          const y0 = Y(Math.max(k[1], k[2])); const y1 = Y(Math.min(k[1], k[2]));
          ctx.rect(B >= 4 ? Math.round(X(i)) - half : Math.round(X(i) - w / 2), Math.round(y0), w, Math.max(1, Math.round(y1 - y0)));
        }
        ctx.fill();
      });
    }
    function drawLine(a, b, area) {
      const stepI = Math.max(1, Math.floor(1 / bw()));
      ctx.beginPath();
      for (let i = a, f = true; i <= b; i += stepI) { const x = X(i); const y = Y(K[i][2]); if (f) { ctx.moveTo(x, y); f = false; } else ctx.lineTo(x, y); }
      if (b % stepI) ctx.lineTo(X(b), Y(K[b][2]));
      if (area) {
        ctx.save(); ctx.lineTo(X(b), L.priceH); ctx.lineTo(X(a), L.priceH); ctx.closePath();
        const g = ctx.createLinearGradient(0, L.padT, 0, L.priceH);
        g.addColorStop(0, 'rgba(223,248,103,.32)'); g.addColorStop(1, 'rgba(223,248,103,0)'); ctx.fillStyle = g; ctx.fill(); ctx.restore();
        ctx.beginPath();
        for (let i = a, f = true; i <= b; i += stepI) { const x = X(i); const y = Y(K[i][2]); if (f) { ctx.moveTo(x, y); f = false; } else ctx.lineTo(x, y); }
        if (b % stepI) ctx.lineTo(X(b), Y(K[b][2]));
      }
      ctx.strokeStyle = C.up; ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.stroke(); ctx.lineWidth = 1;
    }

    /* ---------- дорожки «Новости» / «Мани»: тихие отметки с кластеризацией по пикселям ---------- */
    const vdSide = (x) => (x >= 0.05 ? 'pos' : x <= -0.05 ? 'neg' : 'neu');
    const toneSide = (x) => (x > 0 ? 'pos' : x < 0 ? 'neg' : 'neu');
    function clusterize(pts, thr) {
      // жадно слева направо, затем сливаем соседей, чьи центры всё равно ближе порога
      const out = [];
      pts.forEach((p) => {
        const c = out[out.length - 1];
        if (c && p.x - c.x0 < thr) { c.items.push(p.it); c.sx += p.x; c.x = c.sx / c.items.length; } else out.push({ x0: p.x, x: p.x, sx: p.x, items: [p.it] });
      });
      for (let k = 1; k < out.length;) {
        const A = out[k - 1]; const Bc = out[k];
        if (Bc.x - A.x < thr) { A.items = A.items.concat(Bc.items); A.sx += Bc.sx; A.x = A.sx / A.items.length; out.splice(k, 1); if (k > 1) k--; } else k++;
      }
      return out;
    }
    function laneLabel(s, top, h) {
      ctx.font = `600 10px ${FONT}`; const w = ctx.measureText(s).width;
      const g = ctx.createLinearGradient(0, 0, w + 22, 0);
      g.addColorStop(0, 'rgba(21,21,18,.92)'); g.addColorStop(0.7, 'rgba(21,21,18,.75)'); g.addColorStop(1, 'rgba(21,21,18,0)');
      ctx.fillStyle = g; ctx.fillRect(0, top + 1, w + 22, h - 1);
      ctx.fillStyle = 'rgba(165,162,150,.9)'; ctx.textAlign = 'left'; ctx.fillText(s, 7, top + h / 2 + 0.5);
    }
    function diamond(x, y, r) { ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); }
    function countText(nn, x, y, col) {
      const s = nn > 99 ? '99+' : String(nn);
      ctx.font = `700 ${s.length > 2 ? 8 : 9}px ${FONT}`; ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.fillText(s, x, y + 0.5);
    }
    function drawLanes(a, b, B, hiX) {
      clusters = [];
      if (!L.railH) return;
      const thr = Math.max(W < 520 ? 18 : 16, Math.min(B * 0.95, 28));
      ctx.save(); ctx.beginPath(); ctx.rect(0, L.railTop, L.plotW, L.railH); ctx.clip();
      // фон дорожек и тонкие направляющие
      ctx.fillStyle = 'rgba(250,248,243,.015)'; ctx.fillRect(0, L.railTop, L.plotW, L.railH);
      ctx.strokeStyle = C.axisLine; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, L.railTop + 0.5); ctx.lineTo(L.plotW, L.railTop + 0.5);
      if (L.newsH && L.vdH) { ctx.moveTo(0, L.vdTop + 0.5); ctx.lineTo(L.plotW, L.vdTop + 0.5); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(250,248,243,.04)'; ctx.beginPath();
      if (L.newsH) { const y = Math.round(L.newsTop + L.newsH / 2) + 0.5; ctx.moveTo(0, y); ctx.lineTo(L.plotW, y); }
      if (L.vdH) { const y = Math.round(L.vdTop + L.vdH / 2) + 0.5; ctx.moveTo(0, y); ctx.lineTo(L.plotW, y); }
      ctx.stroke();
      if (hiX != null && L.newsH) { ctx.strokeStyle = 'rgba(250,248,243,.32)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(hiX, L.newsTop); ctx.lineTo(hiX, L.newsTop + L.newsH); ctx.stroke(); ctx.setLineDash([]); }
      const inView = (x) => x >= -8 && x <= L.plotW + 8;

      // новости: core — заполненные, mention — полые серые; тон — лёгкий оттенок
      if (L.newsH) {
        const y = L.newsTop + L.newsH / 2;
        const pts = events.filter((e) => e._i >= a && e._i <= b).map((e) => ({ it: e, x: X(e._i) })).filter((p) => inView(p.x)).sort((p, q) => p.x - q.x);
        clusterize(pts, thr).forEach((c) => {
          const core = c.items.filter((e) => e.rel !== 'mention');
          const tone = toneSide(core.reduce((acc, e) => acc + (+e.tone || 0), 0));
          const col = core.length ? TONE[tone] : TONE.mute;
          const key = 'news|' + c.items[0].id; const hot = key === hotKey;
          const on = hiId != null && c.items.some((e) => e.id === hiId);
          const many = c.items.length > 1; const r = many ? 7 : core.length ? 3.8 : 3.4;
          ctx.beginPath(); ctx.arc(c.x, y, r + (on ? 0.5 : 0), 0, Math.PI * 2);
          if (many) {
            ctx.fillStyle = core.length ? rgba(col, hot || on ? 0.3 : 0.18) : 'rgba(21,21,18,.9)'; ctx.fill();
            ctx.strokeStyle = rgba(col, core.length ? (hot ? 0.85 : 0.55) : (hot ? 0.7 : 0.42)); ctx.lineWidth = 1; ctx.stroke();
            countText(c.items.length, c.x, y, core.length ? (hot || on ? C.textHi : 'rgba(250,248,243,.78)') : C.text);
          } else if (core.length) {
            ctx.fillStyle = rgba(col, hot || on ? 1 : 0.85); ctx.fill();
          } else {
            ctx.fillStyle = C.ink; ctx.fill(); ctx.strokeStyle = rgba(col, hot || on ? 0.85 : 0.5); ctx.lineWidth = 1.1; ctx.stroke();
          }
          if (on) { ctx.beginPath(); ctx.arc(c.x, y, r + 2.6, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(250,248,243,.75)'; ctx.lineWidth = 1.2; ctx.stroke(); }
          ctx.lineWidth = 1;
          clusters.push({ lane: 'news', key, x: c.x, y, r: Math.max(r, 4), items: c.items });
        });
      }

      // оценки Мани: ромбики, цвет по знаку s (приглушённый)
      if (L.vdH) {
        const y = L.vdTop + L.vdH / 2;
        const pts = verdicts.filter((v) => v._i >= a && v._i <= b).map((v) => ({ it: v, x: X(v._i) })).filter((p) => inView(p.x)).sort((p, q) => p.x - q.x);
        clusterize(pts, thr).forEach((c) => {
          const mean = c.items.reduce((acc, v) => acc + (+v.s || 0), 0) / c.items.length;
          const col = TONE[vdSide(mean)];
          const key = 'vd|' + c.items[0].at; const hot = key === hotKey;
          const many = c.items.length > 1; const r = many ? 8 : 4.8;
          diamond(c.x, y, r);
          if (many) {
            ctx.fillStyle = rgba(col, hot ? 0.3 : 0.18); ctx.fill(); ctx.strokeStyle = rgba(col, hot ? 0.85 : 0.55); ctx.lineWidth = 1; ctx.stroke();
            countText(c.items.length, c.x, y, hot ? C.textHi : 'rgba(250,248,243,.78)');
          } else { ctx.fillStyle = rgba(col, hot ? 1 : 0.85); ctx.fill(); }
          clusters.push({ lane: 'vd', key, x: c.x, y, r: Math.max(r, 4), items: c.items });
        });
      }

      if (L.newsH) laneLabel(t('Новости'), L.newsTop, L.newsH);
      if (L.vdH) laneLabel(t('Мани'), L.vdTop, L.vdH);
      ctx.restore();
    }

    /* ---------- легенда и плашка отрезка (DOM) ---------- */
    let legendKey = '';
    function legend(i) {
      const k = K[i]; if (!k) return;
      const key = `${i}|${JSON.stringify(ind)}|${type}`; if (key === legendKey) return; legendKey = key;
      const prev = i > 0 ? K[i - 1][2] : k[1]; const ch = prev ? (k[2] / prev - 1) * 100 : 0;
      const cls = ch > 0 ? 'up' : ch < 0 ? 'down' : '';
      const it = (lab, v) => `<span><em>${lab}</em> <b class="${cls}">${price(v)}</b></span>`;
      const extra = [['ema20', 'EMA 20', calc.ema20], ['ema50', 'EMA 50', calc.ema50], ['sma50', 'SMA 50', calc.sma50], ['sma200', 'SMA 200', calc.sma200]]
        .filter(([key2]) => ind[key2]).map(([key2, lab, arr]) => `<span class="hmc__li hmc__li--${key2}"><em>${lab}</em> <b>${price(arr[i])}</b></span>`).join('');
      const bb = ind.bb && calc.bb && isFinite(calc.bb.up[i]) ? `<span class="hmc__li hmc__li--bb"><em>BB</em> <b>${price(calc.bb.dn[i])} – ${price(calc.bb.up[i])}</b></span>` : '';
      const r = ind.rsi && isFinite(calc.rsi[i]) ? `<span class="hmc__li hmc__li--rsi"><em>RSI</em> <b>${num(calc.rsi[i], 1)}</b></span>` : '';
      legendEl.innerHTML = `<div class="hmc__ohlc">${type === 'candles' ? it(t('О'), k[1]) + it(t('М'), k[3]) + it(t('Н'), k[4]) + it(t('З'), k[2]) : it(t('Цена'), k[2])}<span class="hmc__chg ${cls}">${pct(ch)}</span><span><em>${t('Об')}</em> <b>${vol(k[5])}</b></span></div>${extra || bb || r ? `<div class="hmc__ind">${extra}${bb}${r}</div>` : ''}`;
    }
    function selInfo() {
      const a = K[sel.i0]; const b = K[sel.i1]; const ch = a[1] ? (b[2] / a[1] - 1) * 100 : 0; const cnt = sel.i1 - sel.i0 + 1;
      const sameY = msk(a[0]).y === msk(b[0]).y;
      const d = (ts) => fmt(tf === '1d' && !sameY ? F.dayY : F.day, ts).replace('.', '');
      const dates = msk(a[0]).day === msk(b[0]).day && tf !== '1d' ? `${d(a[0])}, ${fmt(F.hour, a[0])}–${fmt(F.hour, b[0])}` : `${d(a[0])} — ${d(b[0])}`;
      return { ch, cnt, dates };
    }
    function placeChip() {
      if (!sel || !L) { chip.hidden = true; return; }
      const x0 = X(sel.i0) - bw() / 2; const x1 = X(sel.i1) + bw() / 2;
      if (x1 < 0 || x0 > L.plotW) { chip.hidden = true; return; }
      const { ch, cnt, dates } = selInfo();
      const s = chip.querySelector('span');
      s.innerHTML = `<b class="${ch > 0 ? 'up' : ch < 0 ? 'down' : ''}">${pct(ch)}</b> · ${cnt} ${plural(cnt, ['свеча', 'свечи', 'свечей'], ['candle', 'candles'])} · ${dates}`;
      chip.hidden = false;
      const cw = chip.offsetWidth; const mid = (Math.max(0, x0) + Math.min(L.plotW, x1)) / 2;
      chip.style.left = Math.max(4, Math.min(L.plotW - cw - 4, mid - cw / 2)) + 'px';
    }

    /* ---------- данные ---------- */
    function barOf(ts) {
      // последний бар, начавшийся не позже ts
      let lo2 = 0; let hi2 = n() - 1;
      if (ts < K[0][0]) return 0;
      while (lo2 < hi2) { const mid = (lo2 + hi2 + 1) >> 1; if (K[mid][0] <= ts) lo2 = mid; else hi2 = mid - 1; }
      return lo2;
    }
    function recalc() {
      closes = K.map((k) => k[2]);
      calc = { ema20: ema(closes, 20), ema50: ema(closes, 50), sma50: sma(closes, 50), sma200: sma(closes, 200), rsi: rsi(closes, 14), bb: bollinger(closes, 20, 2) };
    }
    function setData(d) {
      d = d || {};
      const prevN = n(); const prevTf = tf; const fromRight = prevN - v1; const keepSpan = span();
      K = (d.candles || []).filter((k) => k && isFinite(k[0]) && isFinite(k[2])).map((k) => [k[0], k[1] == null ? k[2] : k[1], k[2], k[3] == null ? Math.max(k[1], k[2]) : k[3], k[4] == null ? Math.min(k[1], k[2]) : k[4], k[5] || 0]);
      tf = d.tf === '1d' ? '1d' : '1h';
      since = d.since || null;
      recalc();
      const N = n();
      events = N ? (d.events || []).filter((e) => e && isFinite(e.ts) && e.ts >= K[0][0]).map((e) => Object.assign({}, e, { _i: barOf(e.ts) })) : [];
      verdicts = N ? (d.verdicts || []).filter((v) => v && isFinite(v.at) && v.at >= K[0][0]).map((v) => Object.assign({}, v, { _i: barOf(v.at) })) : [];
      if (d.keepView && prevN && prevTf === tf) {
        v1 = N - fromRight; v0 = v1 - keepSpan; clampView();
        if (sel && sel.i1 >= N) sel = null;
      } else {
        sel = null; homeView();
      }
      labelsMemo.key = ''; legendKey = ''; hotKey = '';
      cv.setAttribute('aria-label', N ? t('График цены: {n} {w}, {from} — {to}', { n: N, w: plural(N, ['свеча', 'свечи', 'свечей'], ['candle', 'candles']), from: fmt(F.dayY, K[0][0]), to: fmt(F.dayY, K[N - 1][0]) }) : t('Нет торгов за период'));
      viewChanged(); draw();
    }

    /* ---------- размеры ---------- */
    function resize() {
      const full = container.classList.contains('hmc--full') || document.fullscreenElement === container;
      if (!full) {
        const h = fixedH() || (container.clientWidth < 520 ? 320 : 440);
        stage.style.height = h + 'px';
      } else stage.style.height = '';
      W = stage.clientWidth; H = stage.clientHeight; dpr = Math.min(3, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px';
      labelsMemo.key = ''; legendKey = '';
      if (pendingHome && W >= 120 && n()) { homeView(); viewChanged(); }
      render();
    }
    // высота-функция пересчитывается только при смене ширины: на телефоне панель адреса меняет innerHeight на каждой прокрутке
    const ro = new ResizeObserver(() => { if (stage.clientWidth !== W || stage.clientHeight !== H) resize(); });
    ro.observe(stage);

    /* ---------- указатель: сдвиг, зум, отрезок, шкала ---------- */
    const pts = new Map(); let drag = null; let pinch = null; let pressT = 0;
    const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    function startSelect(p) { drag = { mode: 'sel', i0: idxAt(p.x), moved: false }; sel = { i0: drag.i0, i1: drag.i0 }; draw(); }
    cv.addEventListener('pointerdown', (e) => {
      if (!n() || (e.pointerType === 'mouse' && e.button !== 0)) return;
      cv.focus({ preventScroll: true }); closePop();
      const p = local(e); pts.set(e.pointerId, p);
      try { cv.setPointerCapture(e.pointerId); } catch (_) { /* старые браузеры */ }
      if (pts.size === 2) {
        clearTimeout(pressT); const [A, B2] = [...pts.values()];
        pinch = { d: Math.hypot(A.x - B2.x, A.y - B2.y), mid: (A.x + B2.x) / 2 }; drag = null; return;
      }
      if (p.x >= L.plotW) { drag = { mode: 'y', y: p.y, f: yFactor }; return; }
      if (selMode || e.shiftKey) { startSelect(p); return; }
      drag = { mode: 'pan', x: p.x, v0, moved: false, p };
      if (e.pointerType === 'touch') pressT = setTimeout(() => { if (drag && drag.mode === 'pan' && !drag.moved) { if (navigator.vibrate) navigator.vibrate(10); startSelect(p); } }, 450);
    });
    cv.addEventListener('pointermove', (e) => {
      const p = local(e);
      if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
      if (pinch && pts.size === 2) {
        const [A, B2] = [...pts.values()]; const d = Math.hypot(A.x - B2.x, A.y - B2.y);
        if (d > 0 && pinch.d > 0) zoomAt(pinch.d / d, (A.x + B2.x) / 2);
        const mid = (A.x + B2.x) / 2; panBy(-(mid - pinch.mid) / bw());
        pinch = { d, mid }; return;
      }
      if (drag) {
        if (drag.mode === 'pan') {
          if (Math.abs(p.x - drag.x) > 4) { drag.moved = true; clearTimeout(pressT); }
          const s0 = span(); v0 = drag.v0 - (p.x - drag.x) / bw(); v1 = v0 + s0; clampView(); viewChanged(); cv.classList.add('is-grab');
        } else if (drag.mode === 'sel') {
          const i = idxAt(p.x); drag.moved = drag.moved || i !== drag.i0;
          sel = { i0: Math.min(drag.i0, i), i1: Math.max(drag.i0, i) };
        } else if (drag.mode === 'y') {
          yFactor = Math.max(0.1, Math.min(20, drag.f * Math.exp((p.y - drag.y) * 0.006)));
        }
      }
      hover = e.pointerType === 'mouse' || drag ? p : hover;
      if (e.pointerType !== 'mouse' && !drag) hover = p;
      tipAt(drag ? null : p);
      cv.style.cursor = p.x >= (L ? L.plotW : W) ? 'ns-resize' : !drag && cv.classList.contains('is-link') ? 'pointer' : selMode || e.shiftKey ? 'crosshair' : drag && drag.mode === 'pan' ? 'grabbing' : 'crosshair';
      draw();
    });
    function endPointer(e) {
      clearTimeout(pressT); pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!drag) return;
      const d = drag; drag = null; cv.classList.remove('is-grab');
      if (d.mode === 'sel') {
        if (!sel || sel.i1 - sel.i0 < 1) { sel = null; emit('select', null); } else emitSel();
      } else if (d.mode === 'pan' && !d.moved && e.type === 'pointerup') clickAt(local(e));
      draw();
    }
    cv.addEventListener('pointerup', endPointer);
    cv.addEventListener('pointercancel', endPointer);
    cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !drag) { hover = null; hotKey = ''; tip.hidden = true; cv.classList.remove('is-link'); draw(); } });
    // тач: щипок и долгое нажатие не должны листать страницу или звать системное меню
    cv.addEventListener('touchmove', (e) => {
      if (e.touches.length > 1 || pinch || (drag && (drag.mode === 'sel' || drag.mode === 'y'))) e.preventDefault();
    }, { passive: false });
    cv.addEventListener('gesturestart', (e) => e.preventDefault());       // Safari: щипок — зум графика, а не страницы
    cv.addEventListener('contextmenu', (e) => { if (pts.size || (drag && drag.mode === 'sel')) e.preventDefault(); });
    cv.addEventListener('wheel', (e) => {
      if (!n()) return;
      e.preventDefault();
      const p = local(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; const dx = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaX;
      if (e.ctrlKey) zoomAt(Math.exp(dy * 0.01), p.x);                       // щипок на трекпаде
      else if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) panBy((dx || dy) / bw());
      else zoomAt(Math.exp(dy * 0.0016), Math.min(p.x, L.plotW));
    }, { passive: false });
    cv.addEventListener('dblclick', (e) => {
      const p = local(e);
      if (p.x >= L.plotW) { yFactor = 1; draw(); } else fit();
    });
    cv.addEventListener('keydown', (e) => {
      const k = e.key; const mid = L ? L.plotW / 2 : 0;
      if (k === '+' || k === '=') zoomAt(0.8, mid);
      else if (k === '-' || k === '_') zoomAt(1.25, mid);
      else if (k === 'ArrowLeft') panBy(-Math.max(1, span() * 0.1));
      else if (k === 'ArrowRight') panBy(Math.max(1, span() * 0.1));
      else if (k === 'Home') fit();
      else if (k === 'Escape') { if (sel) { sel = null; emit('select', null); draw(); } else return; }
      else return;
      e.preventDefault();
    });
    chip.querySelector('button').addEventListener('click', () => { sel = null; emit('select', null); draw(); cv.focus({ preventScroll: true }); });
    function emitSel() { emit('select', { i0: sel.i0, i1: sel.i1, from: K[sel.i0][0], to: K[sel.i1][0], candles: K.slice(sel.i0, sel.i1 + 1) }); }

    function hitCluster(p) {
      if (!L || !L.railH || p.y < L.railTop || p.y > L.railTop + L.railH || p.x > L.plotW) return null;
      const lane = L.newsH && p.y < L.newsTop + L.newsH ? 'news' : 'vd';
      let best = null; let bd = Infinity;
      clusters.forEach((c) => { if (c.lane !== lane) return; const d = Math.abs(c.x - p.x); if (d <= Math.max(9, c.r + 4) && d < bd) { best = c; bd = d; } });
      return best;
    }
    const cleanV = (v) => { const o = Object.assign({}, v); delete o._i; return o; };
    const idsOf = (items) => items.slice().sort((x, y) => x.ts - y.ts).map((e) => e.id);   // по времени, слева направо
    function clickAt(p) {
      const c = hitCluster(p);
      if (!c) { if (L && p.x < L.plotW && p.y < L.timeTop) emit('miss', { x: p.x, y: p.y }); return; }
      if (c.lane === 'news') {
        // если в кластере выбранная новость — листаем к следующей, иначе открываем самую свежую
        const list = c.items.slice().sort((x, y) => y.ts - x.ts);
        const k = list.findIndex((e) => e.id === hiId);
        tip.hidden = true;
        emit('pick', list[k >= 0 ? (k + 1) % list.length : 0].id, { x: c.x, y: c.y, ids: idsOf(c.items) });
      } else {
        const v = c.items.reduce((m, x) => (x.at > m.at ? x : m), c.items[0]);
        emit('verdict', cleanV(v));
      }
    }
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const sVal = (s) => (s > 0 ? '+' : s < 0 ? '−' : '') + num(Math.abs(s), 2);
    function tipAt(p) {
      const c = p ? hitCluster(p) : null;
      const key = c ? c.key : '';
      if (key !== hotKey) { hotKey = key; draw(); }
      if (!c) { tip.hidden = true; cv.classList.remove('is-link'); return; }
      cv.classList.toggle('is-link', c.lane === 'news' || listeners.verdict.length > 0);
      if (c.lane === 'news') {
        const list = c.items.slice().sort((x, y) => y.ts - x.ts);
        const items = list.slice(0, 3).map((e) => {
          const tag = e.rel === 'mention' ? ` · ${esc(t('упоминание'))}` : '';
          const cls = e.rel === 'mention' ? ' class="hmc__tipm"' : '';
          return `<li${cls}><small>${esc(fullTime(e.ts))}${tag}</small>${esc(e.title)}</li>`;
        }).join('');
        tip.innerHTML = `<ul>${items}</ul>${list.length > 3 ? `<p>${esc(t('и ещё {n}', { n: list.length - 3 }))}</p>` : ''}<p class="hmc__tiphint">${esc(t('Нажмите, чтобы открыть новость'))}</p>`;
      } else {
        const list = c.items.slice().sort((x, y) => y.at - x.at);
        const items = list.slice(0, 4).map((v) => {
          const sd = vdSide(+v.s || 0);
          return `<li><small>${esc(fullTime(v.at))}</small><b class="${sd === 'pos' ? 'up' : sd === 'neg' ? 'down' : ''}">${esc(t('Мани: {s}', { s: sVal(+v.s || 0) }))}</b>${v.why ? ` <span class="hmc__tipwhy">${esc(v.why)}</span>` : ''}</li>`;
        }).join('');
        tip.innerHTML = `<ul>${items}</ul>${list.length > 4 ? `<p>${esc(t('и ещё {n}', { n: list.length - 4 }))}</p>` : ''}`;
      }
      tip.hidden = false;
      const tw2 = tip.offsetWidth; const th = tip.offsetHeight;
      tip.style.left = Math.max(4, Math.min(W - tw2 - 4, c.x - tw2 / 2)) + 'px';
      tip.style.top = Math.max(4, L.railTop - th - 8) + 'px';
    }

    /* ---------- тулбар ---------- */
    function syncBar() {
      bar.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.type === type)));
      bar.querySelectorAll('[data-ind]').forEach((c) => { c.checked = !!ind[c.dataset.ind]; });
      const r = bar.querySelector('[data-act="range"]'); r.setAttribute('aria-pressed', String(selMode)); r.classList.toggle('on', selMode);
      const full = container.classList.contains('hmc--full') || document.fullscreenElement === container;
      const f = bar.querySelector('[data-act="full"]'); f.innerHTML = full ? ICON.exit : ICON.full;
      f.setAttribute('aria-label', full ? t('Выйти из полноэкранного режима') : t('На весь экран')); f.title = f.getAttribute('aria-label');
    }
    function closePop() { if (!pop.hidden) { pop.hidden = true; bar.querySelector('[data-act="ind"]').setAttribute('aria-expanded', 'false'); } }
    bar.addEventListener('click', (e) => {
      const tb = e.target.closest('[data-type]'); if (tb) { setType(tb.dataset.type); return; }
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act; const mid = L ? L.plotW / 2 : 0;
      if (act === 'ind') { pop.hidden = !pop.hidden; b.setAttribute('aria-expanded', String(!pop.hidden)); if (!pop.hidden) { const f = pop.querySelector('input'); if (f) f.focus(); } return; }
      closePop();
      if (act === 'range') { selMode = !selMode; syncBar(); cv.focus({ preventScroll: true }); }
      else if (act === 'in') zoomAt(0.7, mid);
      else if (act === 'out') zoomAt(1.45, mid);
      else if (act === 'fit') fit();
      else if (act === 'full') toggleFull();
    });
    pop.addEventListener('change', (e) => { const c = e.target.closest('[data-ind]'); if (!c) return; ind[c.dataset.ind] = c.checked; legendKey = ''; draw(); });
    const onDocDown = (e) => { if (!pop.hidden && !e.target.closest('.hmc__dd')) closePop(); };
    const onDocKey = (e) => {
      if (e.key !== 'Escape') return;
      if (!pop.hidden) { closePop(); return; }
      if (container.classList.contains('hmc--full') && document.fullscreenElement !== container) toggleFull();
    };
    document.addEventListener('pointerdown', onDocDown);
    document.addEventListener('keydown', onDocKey);
    function toggleFull() {
      const fs = document.fullscreenElement === container;
      if (fs) { document.exitFullscreen().catch(() => {}); return; }
      if (container.classList.contains('hmc--full')) { container.classList.remove('hmc--full'); document.documentElement.classList.remove('hmc-lock'); syncBar(); resize(); return; }
      const req = container.requestFullscreen || container.webkitRequestFullscreen;
      const fallback = () => { container.classList.add('hmc--full'); document.documentElement.classList.add('hmc-lock'); syncBar(); resize(); };
      if (req) { try { const r = req.call(container); if (r && r.catch) r.catch(fallback); } catch (_) { fallback(); } } else fallback();
    }
    const onFs = () => { syncBar(); setTimeout(resize, 30); };
    document.addEventListener('fullscreenchange', onFs);

    /* ---------- публичное API ---------- */
    function setType(x) { if (['candles', 'line', 'area'].includes(x)) { type = x; legendKey = ''; syncBar(); draw(); } }
    function setIndicators(o) { Object.keys(o || {}).forEach((k) => { if (k in ind) ind[k] = !!o[k]; }); legendKey = ''; syncBar(); draw(); }
    const api = {
      setData,
      setType,
      setIndicators,
      on(ev, fn) { if (listeners[ev]) listeners[ev].push(fn); return api; },
      select(i0, i1) {
        if (!n()) return; i0 = Math.max(0, Math.min(n() - 1, i0 | 0)); i1 = Math.max(0, Math.min(n() - 1, i1 | 0));
        sel = { i0: Math.min(i0, i1), i1: Math.max(i0, i1) }; draw();
      },
      clearSelection() { sel = null; draw(); },
      getSelection() { return sel ? Object.assign({}, sel) : null; },
      highlight(id) {
        hiId = id == null ? null : id;
        const e = events.find((x) => x.id === hiId);
        if (e && (e._i < v0 || e._i > v1 - 1)) { const s = span(); v0 = e._i - s / 2; v1 = v0 + s; clampView(); viewChanged(); }
        draw();
      },
      fit,
      resize,
      getState() { return { type, indicators: Object.assign({}, ind) }; },
      overlay() { return ov; },
      anchor(id) {
        if (!L || id == null) return null;
        const c = clusters.find((x) => x.lane === 'news' && x.items.some((e) => e.id === id));
        if (c) return { x: c.x, y: c.y, r: c.r, ids: idsOf(c.items), inView: c.x >= 0 && c.x <= L.plotW };
        const e = events.find((x) => x.id === id); if (!e || !L.newsH) return null;
        const x = X(e._i); return { x, y: L.newsTop + L.newsH / 2, r: 4, ids: [id], inView: false };
      },
      destroy() {
        destroyed = true; cancelAnimationFrame(raf); clearTimeout(viewT); ro.disconnect();
        document.removeEventListener('pointerdown', onDocDown); document.removeEventListener('keydown', onDocKey);
        document.removeEventListener('fullscreenchange', onFs);
        if (document.fullscreenElement === container) document.exitFullscreen().catch(() => {});
        document.documentElement.classList.remove('hmc-lock');
        container.classList.remove('hmc', 'hmc--full'); container.innerHTML = '';
      },
    };
    syncBar();
    resize();
    return api;
  }

  window.HMChart = { create, calc: { ema, sma, rsi, bollinger } };
})();
