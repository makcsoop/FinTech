/* ============================================================
   Honey Money · скринер голубых фишек (индекс MOEXBC)
   GET /api/blue — тренд каждой бумаги по теханализу модели (live/tech.py):
   4 условия тренда на дне и на часе, сила (ADX), RSI, к SMA200, за месяц и год.
   Клик по бумаге — терминал с графиком, теханализом и новостями Мани.
   Без сервера (GitHub Pages, file://) блок не показывается.
   ============================================================ */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const { t: tx, locale: LOC } = window.HMI18N;
  const box = $('#market'); const scr = $('#scr');
  if (!box || !scr) return;

  const API = (p) => {
    const m = /[?&]api=([^&]+)/.exec(location.search);
    const root = m ? decodeURIComponent(m[1]).replace(/\/$/, '') : '';
    return root + p + (window.HMI18N.lang === 'en' ? (p.includes('?') ? '&' : '?') + 'lang=en' : '');
  };
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const dec = (x) => (x < 1 ? 4 : x < 10000 ? 2 : 0);
  const money = (x) => (x == null ? '—' : x.toLocaleString(LOC, { minimumFractionDigits: dec(x), maximumFractionDigits: dec(x) }));
  const pct = (c, d = 1) => (c == null || !isFinite(c) ? '—' : `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c).toLocaleString(LOC, { minimumFractionDigits: d, maximumFractionDigits: d })}%`);
  const tone = (c) => (c == null ? 'neu' : c > 0.05 ? 'pos' : c < -0.05 ? 'neg' : 'neu');

  const STATE = {
    up: [tx('Восходящий'), 'pos', '↗'],
    down: [tx('Нисходящий'), 'neg', '↘'],
    flat: [tx('Боковик'), 'neu', '→'],
    mixed: [tx('Разнонаправленный'), 'mix', '⇅'],
  };
  const STRENGTH = { weak: tx('слабый'), moderate: tx('умеренный'), strong: tx('сильный') };
  const FILTERS = [['all', tx('Все')], ['up', tx('Рост')], ['down', tx('Падение')], ['flat', tx('Боковик')], ['mixed', tx('Смешанный')]];
  const COLS = [
    ['ticker', tx('Бумага')], ['last', tx('Цена')], ['change', tx('День')], ['score', tx('Тренд')],
    ['rsi', 'RSI'], ['vs_sma200_pct', tx('к SMA200')], ['change_1m', tx('Месяц')], ['change_1y', tx('Год')],
  ];

  const TOP = 5;                        // сколько бумаг видно до «Показать ещё»
  let data = null; let filter = 'all'; let sort = ['stab', 1]; let more = false; let timer = null;

  /* Стабильность и надёжность — прозрачно, по данным строки:
     волатильность — стандартное отклонение дневных доходностей по closes за 3 месяца (в %),
     ранг стабильности = место по весу в индексе (больше — лучше) + место по волатильности (меньше — лучше).
     Меньше ранг — крупнее и спокойнее бумага. */
  function vol(cs) {
    if (!cs || cs.length < 10) return null;
    const r = [];
    for (let i = 1; i < cs.length; i++) if (cs[i - 1] > 0 && cs[i] > 0) r.push(Math.log(cs[i] / cs[i - 1]));
    if (r.length < 8) return null;
    const m = r.reduce((a, b) => a + b, 0) / r.length;
    return Math.sqrt(r.reduce((a, b) => a + (b - m) * (b - m), 0) / (r.length - 1)) * 100;
  }
  function rankStability(items) {
    items.forEach((x) => { x._vol = vol(x.closes); });
    const place = (arr, key, dir) => {
      const xs = arr.filter((x) => x[key] != null).sort((a, b) => (a[key] - b[key]) * dir);
      const m = new Map(xs.map((x, i) => [x, i + 1]));
      return (x) => m.get(x) || arr.length;            // нет данных — последнее место
    };
    const pw = place(items, 'weight', -1); const pv = place(items, '_vol', 1);
    items.forEach((x) => { x.stab = pw(x) + pv(x) + (pw(x) / 100); });   // при равенстве выше — бумага с большим весом
  }

  function spark(cs) {
    if (!cs || cs.length < 2) return '';
    const lo = Math.min(...cs); const hi = Math.max(...cs) || 1;
    const pts = cs.map((y, i) => `${(i / (cs.length - 1) * 118 + 1).toFixed(1)},${(30 - (hi === lo ? 14 : (y - lo) / (hi - lo) * 28)).toFixed(1)}`).join(' ');
    return `<svg class="scr__spark ${tone((cs[cs.length - 1] / cs[0] - 1) * 100)}" viewBox="0 0 120 32" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }
  // 4 условия тренда: закрашенные точки — сколько выполнено вверх (лайм) или вниз (коралл)
  function dots(tr, label) {
    const [u, d] = tr || [];
    if (u == null) return `<span class="dots" title="${esc(label)}: ${tx('мало данных')}">····</span>`;
    const n = u >= d ? u : d; const cls = u === d ? 'neu' : u > d ? 'pos' : 'neg';
    return `<span class="dots ${cls}" title="${esc(tx('{l}: вверх {u} из 4, вниз {d} из 4', { l: label, u, d }))}">${[0, 1, 2, 3].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;
  }
  function rsiBar(r) {
    if (r == null) return '—';
    const z = r >= 70 ? 'hot' : r <= 30 ? 'cold' : '';
    return `<span class="rsi ${z}" title="${esc(r >= 70 ? tx('RSI выше 70 — зона перекупленности') : r <= 30 ? tx('RSI ниже 30 — зона перепроданности') : tx('RSI в нейтральной зоне'))}"><b class="num">${Math.round(r)}</b><i><em style="left:${Math.max(0, Math.min(100, r))}%"></em></i></span>`;
  }

  function rows() {
    let xs = (data.items || []).slice();
    if (filter !== 'all') xs = xs.filter((x) => x.state === filter);
    const [k, dir] = sort;
    xs.sort((a, b) => {
      const va = a[k]; const vb = b[k];
      if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
      return (va > vb ? 1 : va < vb ? -1 : 0) * dir;
    });
    return xs;
  }

  function render() {
    const items = data.items || [];
    const cnt = (s) => items.filter((x) => x.state === s).length;
    const up = cnt('up'); const down = cnt('down');
    const breadth = items.length ? Math.round((up / items.length) * 100) : 0;
    const all = rows();
    const xs = more ? all : all.slice(0, TOP);
    const hiddenN = all.length - xs.length;
    const tw0 = $('.scr__tw', scr); const left = tw0 ? tw0.scrollLeft : 0;
    const volTxt = (v) => (v == null ? '' : tx('волатильность {v}% в день', { v: v.toLocaleString(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }));
    scr.innerHTML = `
      <div class="scr__top">
        <div class="scr__sum">
          <div><small>${tx('Восходящий тренд')}</small><b class="num pos">${up}</b></div>
          <div><small>${tx('Нисходящий')}</small><b class="num neg">${down}</b></div>
          <div><small>${tx('Боковик и смешанный')}</small><b class="num">${items.length - up - down}</b></div>
          <div class="scr__breadth"><small>${tx('Доля бумаг в восходящем тренде')}</small><i><em style="width:${breadth}%"></em></i><b class="num">${breadth}%</b></div>
        </div>
        <div class="scr__flt" role="radiogroup" aria-label="${tx('Фильтр по тренду')}">${FILTERS.map(([k, l]) => `<button type="button" role="radio" aria-checked="${k === filter}" data-f="${k}">${l}${k === 'all' ? '' : ` <small>${cnt(k)}</small>`}</button>`).join('')}</div>
      </div>
      <p class="scr__cap">${sort[0] === 'stab'
        ? tx('Сначала — 5 самых крупных и стабильных бумаг индекса: ранг по весу в индексе плюс ранг по волатильности дневных доходностей за 3 месяца.')
        : tx('Сначала — 5 первых по выбранной сортировке.')}
        ${sort[0] === 'stab' ? '' : `<button type="button" class="scr__reset" data-sort="stab">${tx('Сортировать по стабильности')}</button>`}
        <span class="scr__swipe" aria-hidden="true">${tx('Таблицу можно листать вбок →')}</span></p>
      <div class="scr__tw"><table class="scr__t">
        <thead><tr>${COLS.map(([k, l]) => `<th scope="col" class="c-${k}"><button type="button" data-sort="${k}" aria-sort="${sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : 'none'}">${l}${sort[0] === k ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}<th scope="col" class="c-spark">${tx('3 месяца')}</th></tr></thead>
        <tbody>${xs.length ? xs.map((x) => {
          const st = STATE[x.state] || STATE.flat;
          return `<tr data-t="${esc(x.ticker)}" tabindex="0" aria-label="${esc(tx('{t}: открыть терминал', { t: x.ticker }))}">
            <td class="c-ticker"${x._vol != null ? ` title="${esc(volTxt(x._vol))}"` : ''}><b>${esc(x.ticker)}</b><small>${esc(x.name)}${x.weight ? ` · ${x.weight.toLocaleString(LOC, { maximumFractionDigits: 1 })}%` : ''}</small></td>
            <td class="c-last num">${money(x.last)}</td>
            <td class="c-change num ${tone(x.change)}">${pct(x.change, 2)}</td>
            <td class="c-score"><span class="st ${st[1]}"><i aria-hidden="true">${st[2]}</i>${st[0]}${x.strength ? `<small>${STRENGTH[x.strength] || ''}</small>` : ''}</span>
              <span class="tf">${tx('Д')} ${dots(x.trend_d, tx('Дневной тренд'))} ${tx('Ч')} ${dots(x.trend_h, tx('Часовой тренд'))}</span></td>
            <td class="c-rsi">${rsiBar(x.rsi)}</td>
            <td class="c-vs_sma200_pct num ${tone(x.vs_sma200_pct)}">${pct(x.vs_sma200_pct)}</td>
            <td class="c-change_1m num ${tone(x.change_1m)}">${pct(x.change_1m)}</td>
            <td class="c-change_1y num ${tone(x.change_1y)}">${pct(x.change_1y)}</td>
            <td class="c-spark">${spark(x.closes)}</td>
          </tr>`;
        }).join('') : `<tr><td colspan="9" class="scr__none">${tx('Нет бумаг с таким трендом.')}</td></tr>`}</tbody>
      </table></div>
      ${all.length > TOP ? `<div class="scr__more"><button type="button" data-more aria-expanded="${more}">${more ? tx('Свернуть') : tx('Показать ещё {n}', { n: hiddenN })}</button></div>` : ''}
      <p class="scr__foot">${tx('Тренд — 4 условия: цена выше EMA20, EMA20 выше EMA50, EMA20 растёт, Supertrend вверх (зеркально — вниз). Сила — ADX. Обновлено {at} · {src}.', {
        at: new Date(data.updated_at).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }), src: data.source === 'T-Invest' ? 'T-Invest' : tx('Мосбиржа, задержка до 15 минут') })}
        ${tx('Не является индивидуальной инвестиционной рекомендацией.')}</p>`;
    const tw = $('.scr__tw', scr);
    if (tw) { tw.scrollLeft = left; shade(tw); tw.addEventListener('scroll', () => shade(tw), { passive: true }); }
  }
  // тени прокрутки: слева — у закреплённого столбца, справа — «есть ещё столбцы»
  function shade(tw) {
    const max = tw.scrollWidth - tw.clientWidth;
    tw.classList.toggle('is-l', tw.scrollLeft > 2);
    tw.classList.toggle('is-r', max > 2 && tw.scrollLeft < max - 2);
  }
  addEventListener('resize', () => { const tw = $('.scr__tw', scr); if (tw) shade(tw); });

  scr.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]'); if (f) { filter = f.dataset.f; more = false; render(); return; }
    const s = e.target.closest('[data-sort]');
    if (s) {
      const k = s.dataset.sort;
      sort = k === 'stab' ? ['stab', 1] : sort[0] === k ? [k, -sort[1]] : [k, k === 'ticker' ? 1 : -1];
      render(); const b = $(`[data-sort="${k}"]`, scr) || $(`th [data-sort]`, scr); if (b) b.focus(); return;
    }
    if (e.target.closest('[data-more]')) {
      more = !more; render();
      const b = $('[data-more]', scr); if (b) b.focus({ preventScroll: true });
      // свернули длинный список — возвращаем таблицу в поле зрения
      if (!more) { const t = $('.scr__tw', scr); if (t && t.getBoundingClientRect().top < 0) t.scrollIntoView({ block: 'start' }); }
      return;
    }
    const r = e.target.closest('tr[data-t]'); if (r && window.HMWatch) window.HMWatch.view(r.dataset.t);
  });
  scr.addEventListener('keydown', (e) => {
    const r = e.target.closest('tr[data-t]');
    if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); if (window.HMWatch) window.HMWatch.view(r.dataset.t); }
  });

  async function load(first) {
    try {
      const b = await fetch(API('/api/blue'), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
      if (b.ok && b.items && b.items.length) {
        data = b; rankStability(b.items); box.hidden = false; render();
      } else if (b.status === 'warming' && first) {
        box.hidden = false; scr.innerHTML = `<div class="scr__wait" aria-busy="true">${tx('Считаю тренды по голубым фишкам…')}</div>`;
        clearTimeout(timer); timer = setTimeout(() => load(true), 8000); return;
      }
    } catch (e) { if (!data) { box.hidden = true; return; } }   // нет сервера — режим отчёта, блок не нужен
    clearTimeout(timer); timer = setTimeout(load, 5 * 60000);
  }
  if (location.protocol !== 'file:') load(true);
})();
