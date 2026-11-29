/* ============================================================
   Honey Money · личный кабинет
   Человек закрепляет бумаги и следит за ними: цена, новости по бумаге,
   оценки Мани и как цена вела себя до и после каждой новости.
   Список хранится только в браузере (localStorage), на сервер уходят лишь тикеры
   для GET /api/watch — без имени, почты и других личных данных.
   ============================================================ */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const { t: tx, plural, locale: LOC, base: BASE, lang } = window.HMI18N;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '').trim()) ? esc(String(u).trim()) : null);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('hm.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('hm.' + k, JSON.stringify(v)); } catch (e) { /* приватный режим */ } },
  };
  const API = (p) => {
    const m = /[?&]api=([^&]+)/.exec(location.search);
    const root = m ? decodeURIComponent(m[1]).replace(/\/$/, '') : '';
    return root + p + (lang === 'en' ? (p.includes('?') ? '&' : '?') + 'lang=en' : '');
  };
  const TICK = /^[A-Z0-9]{1,8}$/;
  const PERIODS = [[1, tx('1 день')], [3, tx('3 дня')], [7, tx('неделя')], [14, tx('2 недели')], [30, tx('месяц')]];
  const HOUR = 3600; const DAY = 86400;

  /* ---------- состояние: что закреплено — переживает перезагрузку ---------- */
  let list = (store.get('watch', []) || []).filter((x) => x && TICK.test(x.t));
  let sel = store.get('watch.sel', null);
  let days = store.get('watch.days', 7);
  let picked = null;                  // выбранная новость: { t, id }
  let data = {};                      // тикер → ответ /api/watch
  let universe = [];                  // бумаги, которые читает Мани: [{ ticker, name }]
  let catalog = [];                   // все акции Мосбиржи (TQBR)
  let meta = { source: null, delayed: true };
  let prices = {};
  let apiDown = false;
  let timer = null;
  let seq = 0;

  const has = (t) => list.some((x) => x.t === t);
  const since = (t) => { const x = list.find((y) => y.t === t); return x && x.at ? x.at / 1000 : null; };
  try { localStorage.removeItem('hm.journal'); } catch (e) { /* журнала решений больше нет */ }
  const save = () => { store.set('watch', list); window.dispatchEvent(new CustomEvent('hm:watch')); renderCount(); };
  function add(t, quiet) {
    if (!TICK.test(t) || has(t)) return false;
    list.push({ t, at: Date.now() }); save();
    if (!quiet) toast(tx('Следим за {t}: график и новости — в кабинете.', { t }));
    return true;
  }
  function remove(t) {
    list = list.filter((x) => x.t !== t); save();
    if (sel === t) sel = list[0] ? list[0].t : null;
    toast(tx('Больше не следим за {t}', { t }));
  }
  function toggle(t) { if (has(t)) remove(t); else add(t); if (isOpen()) { if (has(t)) sel = t; refresh(); } }
  function toast(msg) {
    const el = $('#toast'); if (!el) return;
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  /* ---------- числа ---------- */
  const dec = (x) => (x < 1 ? 4 : x < 10000 ? 2 : 0);
  const money = (x) => (x == null ? '—' : x.toLocaleString(LOC, { minimumFractionDigits: dec(x), maximumFractionDigits: dec(x) }) + ' ₽');
  const chg = (c) => (c == null || !isFinite(c) ? '—' : `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c).toLocaleString(LOC, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
  const tone = (c) => (c == null ? 'neu' : c > 0.05 ? 'pos' : c < -0.05 ? 'neg' : 'neu');
  const when = (ts) => {
    const d = new Date(ts * 1000); const today = new Date();
    const same = d.toDateString() === today.toDateString();
    return same ? tx('сегодня, {hm}', { hm: d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }) })
      : d.toLocaleString(LOC, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };
  const firstLine = (s) => { const l = String(s || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || ''; return l.length > 160 ? l.slice(0, 158) + '…' : l; };
  const nameOf = (t) => (data[t] && data[t].name) || (catalog.find((u) => u.ticker === t) || universe.find((u) => u.ticker === t) || {}).name || t;
  const isAgent = (t) => universe.some((u) => u.ticker === t);

  /** Цена до новости и после: свеча — час торгов, [начало, начало + 1 ч) */
  function reaction(c, ts) {
    if (!c || !c.length) return null;
    let before = null; let h1 = null; let d1 = null;
    for (const k of c) {
      if (k[0] + HOUR <= ts) before = k[2];
      else if (k[0] >= ts && h1 == null) h1 = k[2];
      if (k[0] >= ts && k[0] <= ts + DAY) d1 = k[2];
    }
    if (before == null) before = c[0][1];
    const now = c[c.length - 1][2];
    const p = (x) => (x == null || !before ? null : (x / before - 1) * 100);
    return { before, h1, d1, now, ch1: p(h1), cd1: ts + DAY <= Date.now() / 1000 ? p(d1) : null, cnow: p(now) };
  }

  /* ---------- разметка ---------- */
  function mount() {
    const el = document.createElement('section');
    el.className = 'cab'; el.id = 'cab'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'cabTitle');
    el.innerHTML = `
      <div class="cab__box">
        <header class="cab__head">
          <div><h2 id="cabTitle">${tx('Мой кабинет')}</h2><p>${tx('Бумаги, за которыми вы следите: цена, новости и оценки Мани. Список сохраняется в этом браузере.')}</p></div>
          <button type="button" class="x" id="cabClose" aria-label="${tx('Закрыть')}">×</button>
        </header>
        <div class="cab__bar">
          <button type="button" class="cab__add" id="cabAdd" aria-expanded="false"><i>+</i>${tx('Добавить бумагу')}</button>
          <div class="cab__per" role="radiogroup" aria-label="${tx('Период графика')}">${PERIODS.map(([d, l]) => `<button type="button" role="radio" data-days="${d}">${l}</button>`).join('')}</div>
        </div>
        <div class="cab__pick" id="cabPick" hidden>
          <input type="search" id="cabQ" placeholder="${tx('Любая акция Мосбиржи: тикер или название')}" aria-label="${tx('Найти бумагу')}" autocomplete="off">
          <div class="cab__chips" id="cabChips"></div>
        </div>
        <div class="cab__body" id="cabBody"></div>
        <footer class="cab__foot">
          <span id="cabSrc">${tx('Не является индивидуальной инвестиционной рекомендацией.')}</span>
          <span><button type="button" class="link" id="cabShare">${tx('Ссылка на мой список')}</button> · <a href="${BASE}${lang === 'en' ? 'en/' : ''}privacy/#cookies">${tx('Как хранятся данные')}</a></span>
        </footer>
      </div>`;
    document.body.appendChild(el);

    $('#cabClose').addEventListener('click', close);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen()) close(); });
    $('#cabAdd').addEventListener('click', () => picker(!$('#cabPick').hidden ? false : true));
    $('#cabQ').addEventListener('input', renderChips);
    $('#cabQ').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const b = $('#cabChips [data-t]:not(.on)'); if (b) { add(b.dataset.t); sel = b.dataset.t; picked = null; $('#cabQ').value = ''; picker(false); refresh(); }
    });
    el.addEventListener('click', onClick);
    $('.cab__per').addEventListener('click', (e) => {
      const b = e.target.closest('[data-days]'); if (!b) return;
      days = +b.dataset.days; store.set('watch.days', days); refresh();
    });
    $('#cabShare').addEventListener('click', () => {
      if (!list.length) { toast(tx('Сначала добавьте бумаги')); return; }
      const url = location.href.split('#')[0] + '#cabinet=' + list.map((x) => x.t).join(',');
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(
        () => toast(tx('Ссылка скопирована: откройте её на другом устройстве, и список перенесётся')), () => toast(url));
    });
  }

  function picker(open, quiet) {
    $('#cabPick').hidden = !open; $('#cabAdd').setAttribute('aria-expanded', String(open));
    if (open) { renderChips(); if (!quiet) $('#cabQ').focus(); }
  }
  function renderChips() {
    $('#cabChips').innerHTML = chipsHTML(($('#cabQ').value || '').trim());
  }
  /** Без запроса — бумаги, которые читает Мани; с запросом — поиск по всем акциям Мосбиржи */
  function chipsHTML(q) {
    const low = q.toLowerCase().replace(/ё/g, 'е');
    const norm = (x) => x.toLowerCase().replace(/ё/g, 'е');
    const all = catalog.length ? catalog : universe;
    let rows;
    if (!low) rows = universe;
    else {
      const rank = (u) => { const t = u.ticker.toLowerCase(); const n = norm(u.name);
        return t === low ? 0 : t.startsWith(low) ? 1 : n.startsWith(low) ? 2 : n.split(/[\s«»"-]+/).some((w) => w.startsWith(low)) ? 3 : t.includes(low) || n.includes(low) ? 4 : 9; };
      rows = all.map((u) => [rank(u), u]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1].ticker.localeCompare(b[1].ticker)).slice(0, 40).map(([, u]) => u);
    }
    const chips = rows.map((u) => {
      const p = prices[u.ticker];
      return `<button type="button" class="cchip ${has(u.ticker) ? 'on' : ''}" data-t="${esc(u.ticker)}" aria-pressed="${has(u.ticker)}">
        <i>${has(u.ticker) ? '★' : '☆'}</i><b>${esc(u.ticker)}</b><span>${esc(u.name)}</span>${isAgent(u.ticker) && low ? `<em class="cchip__m" title="${tx('Эту бумагу оценивает Мани')}">${tx('Мани')}</em>` : ''}${p && p.change != null ? `<small class="${tone(p.change)}">${chg(p.change)}</small>` : ''}</button>`;
    }).join('');
    if (!rows.length) return `<p class="cab__none">${tx('Не нашёл такую акцию на Мосбирже. Попробуйте тикер, например SMLT.')}</p>`;
    const more = !low && catalog.length > universe.length
      ? `<p class="cab__more">${tx('Это бумаги, которые читает Мани. Ещё {n} акций Мосбиржи — найдите через поиск выше.', { n: catalog.length - universe.length })}</p>` : '';
    return chips + more;
  }

  function renderBody() {
    const body = $('#cabBody');
    $$('.cab__per [data-days]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.days === days)));
    $('#cab').classList.toggle('is-empty', !list.length);
    if (!list.length) {
      body.innerHTML = `<div class="cab__empty">
        <img src="${BASE}assets/img/mani/book.webp" alt="" width="900" height="780">
        <h3>${tx('Соберите свои бумаги')}</h3>
        <p>${tx('Найдите любую акцию Мосбиржи или нажмите на бумагу ниже, чтобы закрепить её. Мани покажет новости по ней и как менялась цена до и после каждой новости.')}</p>
      </div>`;
      picker(true, true);
      return;
    }
    if (!sel || !has(sel)) sel = list[0].t;
    store.set('watch.sel', sel);
    body.innerHTML = `<div class="cab__grid">
      <ul class="cab__list" aria-label="${tx('Ваши бумаги')}">${list.map(({ t }) => rowHTML(t)).join('')}</ul>
      <div class="cab__detail" id="cabDetail">${detailHTML(sel)}</div>
    </div>`;
    drawChart();
  }

  function rowHTML(t) {
    const d = data[t]; const c = d && d.candles; const p = prices[t];
    const last = p ? p.last : c && c.length ? c[c.length - 1][2] : null;
    const per = c && c.length ? (c[c.length - 1][2] / c[0][1] - 1) * 100 : null;
    const n = d ? d.events.filter((e) => e.ts >= Date.now() / 1000 - DAY).length : 0;
    return `<li><button type="button" class="crow ${t === sel ? 'sel' : ''}" data-sel="${esc(t)}" aria-current="${t === sel}">
      <span class="crow__n"><b>${esc(t)}</b><small>${esc(nameOf(t))}</small></span>
      ${spark(c)}
      <span class="crow__p"><b class="num">${money(last)}</b><small class="${tone(per)}">${chg(per)} ${tx('за период')}</small></span>
      ${n ? `<em class="crow__new" title="${tx('Новостей за сутки')}">${n}</em>` : ''}
    </button></li>`;
  }
  function spark(c) {
    if (!c || c.length < 2) return '<svg class="spark" viewBox="0 0 80 28" aria-hidden="true"></svg>';
    const ys = c.map((k) => k[2]); const lo = Math.min(...ys); const hi = Math.max(...ys) || 1;
    const pts = ys.map((y, i) => `${(i / (ys.length - 1) * 78 + 1).toFixed(1)},${(26 - (hi === lo ? 12 : (y - lo) / (hi - lo) * 24)).toFixed(1)}`).join(' ');
    return `<svg class="spark ${tone((ys[ys.length - 1] / ys[0] - 1) * 100)}" viewBox="0 0 80 28" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }

  function liveCard(t) {
    const R = window.HMState && window.HMState.report;
    return R && R.live && R.byId && R.byId[t] ? R.byId[t] : null;
  }
  function detailHTML(t) {
    const d = data[t]; const c = d ? d.candles : null; const p = prices[t];
    const last = p ? p.last : c && c.length ? c[c.length - 1][2] : null;
    const card = liveCard(t);
    const v = d && d.verdicts.length ? d.verdicts[d.verdicts.length - 1] : null;
    const vs = card && card.score != null ? card.score : v ? v.s : null;
    const vt = vs == null ? 'neu' : vs >= 0.05 ? 'pos' : vs <= -0.05 ? 'neg' : 'neu';
    const agent = d ? d.agent : isAgent(t);
    const vword = !agent ? tx('ещё не разбирал') : vs == null ? tx('нет оценки') : vt === 'pos' ? tx('позитив') : vt === 'neg' ? tx('негатив') : tx('нейтрально');
    const ev = d ? d.events : [];
    const pk = picked && picked.t === t ? ev.find((e) => e.id === picked.id) : null;
    return `
      <div class="cd__head">
        <div><p class="caps">${esc(t)}</p><h3>${esc(nameOf(t))}</h3></div>
        <div class="cd__price"><b class="num">${money(last)}</b>${p && p.change != null ? `<small class="${tone(p.change)}">${chg(p.change)} ${tx('за день')}</small>` : ''}</div>
      </div>
      <div class="cd__acts">
        <span class="cd__mani ${agent ? vt : 'off'}" title="${agent ? '' : tx('Агент новостей сам следит за 18 крупнейшими бумагами, остальные Мани разбирает по запросу — нажмите «Разобрать».')}"><i class="dot ${vt}"></i>${tx('Мани')}: <b>${vword}</b>${vs != null ? ` <span class="num">${vs > 0 ? '+' : ''}${vs.toFixed(2).replace('.', lang === 'en' ? '.' : ',')}</span>` : ''}</span>
        ${card ? `<button type="button" class="cbtn" data-open="${esc(t)}">${tx('Открыть разбор')} →</button>`
          : apiDown ? '' : `<button type="button" class="cbtn" data-open="${esc(t)}" title="${tx('Мани прочитает новости по бумаге и даст оценку')}">${tx('Разобрать')} →</button>`}
        ${sinceHTML(t, c, last)}
        <button type="button" class="cbtn ghost" data-rm="${esc(t)}">${tx('Перестать следить')}</button>
      </div>
      ${apiDown ? `<p class="cab__none">${tx('Графики временно недоступны — попробуйте чуть позже.')}</p>` : !d ? `<div class="cd__chart is-loading" aria-busy="true"></div>` : `
      <figure class="cd__chart" id="cabChart" aria-label="${tx('График цены {t} с отметками новостей', { t })}"></figure>
      <p class="cd__legend"><span><i class="lg-line"></i>${tx('цена, час')}</span><span><i class="lg-news"></i>${tx('новость')}</span>${since(t) ? `<span><i class="lg-since"></i>${tx('вы начали следить')}</span>` : ''}${agent ? `<span><i class="lg-mani"></i>${tx('оценка Мани')}</span>` : ''}</p>`}
      ${d ? beforeAfter(t, pk, c) : ''}
      ${d ? divsHTML(d.dividends) : ''}
      ${d ? `<h4 class="cd__h">${tx('Новости по бумаге')} <small>${ev.length ? tx('{n} за период · нажмите, чтобы увидеть на графике', { n: ev.length }) : ''}</small></h4>
      <ol class="cd__news">${ev.length ? ev.map((e) => newsHTML(e, c, pk)).join('') : `<li class="cab__none">${tx('За этот период новостей по бумаге не было. Попробуйте период длиннее.')}</li>`}</ol>` : ''}`;
  }
  // с какого момента пользователь следит и что стало с ценой с тех пор
  function sinceHTML(t, c, last) {
    const at = since(t); if (!at) return '';
    const day = new Date(at * 1000).toLocaleString(LOC, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    let k = null; if (c && c.length && at >= c[0][0]) { for (const x of c) { if (x[0] <= at) k = x; else break; } if (!k) k = c[0]; }
    const per = k && last != null ? (last / k[2] - 1) * 100 : null;
    return `<span class="cd__since" title="${tx('Когда вы добавили бумагу в кабинет. Отмечено на графике.')}">★ ${tx('Следите с {at}', { at: day })}${per != null ? ` · <b class="${tone(per)}">${chg(per)}</b> ${tx('с тех пор')}` : ''}</span>`;
  }
  function beforeAfter(t, e, c) {
    if (!e) return `<div class="ba ba--hint"><b>${tx('До и после новости')}</b><span>${tx('Выберите новость на графике или в списке ниже — покажу, как менялась цена.')}</span></div>`;
    const r = reaction(c, e.ts);
    const cell = (label, price, ch) => `<div><small>${label}</small><b class="num">${money(price)}</b>${ch === undefined ? '' : `<span class="${tone(ch)}">${chg(ch)}</span>`}</div>`;
    return `<div class="ba">
      <p class="ba__t"><b>${esc(firstLine(e.title))}</b><small>${esc(when(e.ts))} · ${esc(e.source)}</small></p>
      <div class="ba__row">
        ${cell(tx('До новости'), r && r.before)}
        ${cell(tx('Первый час после'), r && r.h1, r ? r.ch1 : null)}
        ${cell(tx('Через сутки'), r && r.cd1 != null ? r.d1 : null, r ? r.cd1 : null)}
        ${cell(tx('Сейчас'), r && r.now, r ? r.cnow : null)}
      </div>
      <small class="ba__n">${tx('Изменение — к цене до новости. Ночью и в выходные торгов нет: «первый час» — ближайший час торгов.')}</small>
    </div>`;
  }
  const day = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString(LOC, { day: 'numeric', month: 'long', year: 'numeric' });
  function divsHTML(divs) {
    if (!divs || !divs.length) return '';
    const today = new Date().toISOString().slice(0, 10);
    const next = divs.filter((x) => x.last_buy >= today);
    const past = divs.filter((x) => x.last_buy < today).slice(-2).reverse();
    const amt = (x) => `${x.amount.toLocaleString(LOC, { maximumFractionDigits: 2 })} ${x.currency === 'rub' ? '₽' : esc((x.currency || '').toUpperCase())}${x.yield ? ` · ${x.yield.toLocaleString(LOC, { maximumFractionDigits: 1 })}%` : ''}`;
    return `<div class="dv">
      <b>${tx('Дивиденды')}</b>
      ${next.map((x) => `<p class="dv__next"><span>${tx('Ближайшие')}</span><b class="num">${amt(x)}</b><small>${tx('купить до {d} включительно', { d: day(x.last_buy) })}</small></p>`).join('')}
      ${past.map((x) => `<p><span>${tx('Были')}</span><b class="num">${amt(x)}</b><small>${tx('отсечка {d}', { d: day(x.record || x.last_buy) })}</small></p>`).join('')}
    </div>`;
  }
  function newsHTML(e, c, pk) {
    const r = reaction(c, e.ts); const u = safeUrl(e.url);
    const move = r ? (r.cd1 != null ? r.cd1 : r.ch1) : null;
    return `<li><button type="button" class="cnews ${pk && pk.id === e.id ? 'sel' : ''}" data-ev="${esc(e.id)}">
      <time>${esc(when(e.ts))}</time><span>${esc(firstLine(e.title))}<small>${esc(e.source)}${e.match === 'name' ? ` · <i title="${tx('Найдено по названию компании из каталога Мосбиржи — возможны случайные совпадения')}">${tx('по упоминанию названия')}</i>` : ''}</small></span>
      <b class="num ${tone(move)}" title="${tx('Цена через сутки после новости (или через час, если сутки ещё не прошли)')}">${chg(move)}</b>
    </button>${u ? `<a class="cnews__src" href="${u}" target="_blank" rel="noopener" aria-label="${tx('Источник')}">↗</a>` : ''}</li>`;
  }

  /* ---------- график: цена по часам торгов, снизу отметки новостей, сверху — оценки Мани ---------- */
  function drawChart() {
    const fig = $('#cabChart'); const d = data[sel]; if (!fig || !d) return;
    const c = d.candles;
    if (!c.length) { fig.innerHTML = `<p class="cab__none">${tx('Нет торгов за период.')}</p>`; return; }
    const W = Math.max(280, fig.clientWidth); const H = W < 520 ? 220 : 280;
    const P = { l: 8, r: 58, t: 22, b: 46 };
    const iw = W - P.l - P.r; const ih = H - P.t - P.b;
    const ys = c.flatMap((k) => [k[3], k[4]]).filter((x) => x != null);
    let lo = Math.min(...ys); let hi = Math.max(...ys); const pad = (hi - lo) * 0.08 || hi * 0.01; lo -= pad; hi += pad;
    const n = c.length;
    const X = (i) => P.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const Y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * ih;
    const idx = (ts) => { let i = c.findIndex((k) => k[0] + HOUR > ts); return i < 0 ? n - 1 : i; };
    const line = c.map((k, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(k[2]).toFixed(1)}`).join('');
    const area = `${line}L${X(n - 1).toFixed(1)},${P.t + ih}L${X(0).toFixed(1)},${P.t + ih}Z`;
    // деления: начало каждого торгового дня
    const ticks = []; let prevDay = null;
    c.forEach((k, i) => { const dd = new Date(k[0] * 1000).toDateString(); if (dd !== prevDay) { ticks.push(i); prevDay = dd; } });
    const step = Math.ceil(ticks.length / Math.max(2, Math.floor(iw / 70)));
    const grid = [0, 0.5, 1].map((f) => lo + (hi - lo) * (1 - f));
    // новости — кучками по свече
    // отметки ближе 18 px друг к другу сливаются в одну с числом новостей
    const groups = new Map();
    const gap = Math.max(1, Math.round((18 / iw) * (n - 1)));
    d.events.map((e) => [idx(e.ts), e]).sort((a, b) => a[0] - b[0]).forEach(([i, e]) => {
      const lastKey = [...groups.keys()].pop();
      const key = lastKey != null && i - lastKey < gap ? lastKey : i;
      if (!groups.has(key)) groups.set(key, []); groups.get(key).push(e);
    });
    const pk = picked && picked.t === sel ? d.events.find((e) => e.id === picked.id) : null;
    const pi = pk ? idx(pk.ts) : null;
    const after = pk ? Math.min(n - 1, idx(pk.ts + DAY)) : null;
    const railY = P.t + ih + 16;
    // отметка «вы начали следить»: на свече, внутри которой добавили бумагу; позже последней свечи — у правого края
    const sAt = since(sel); let sx = null; let sy = null; let sTag = '';
    if (sAt && sAt >= c[0][0]) {
      const si = c.findIndex((k) => k[0] + HOUR > sAt);
      sx = si < 0 ? P.l + iw : X(si); sy = si < 0 ? Y(c[n - 1][2]) : Y(c[si][2]);
      const lbl = tx('вы следите'); const tw = lbl.length * 6.4 + 14; const right = sx + tw + 6 > P.l + iw;
      const tx0 = right ? sx - tw - 4 : sx + 4;
      sTag = `<line class="since" x1="${sx.toFixed(1)}" x2="${sx.toFixed(1)}" y1="${P.t}" y2="${P.t + ih}"/><circle class="since-dot" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="4.5"/>
        <g class="since-tag"><rect x="${tx0.toFixed(1)}" y="${P.t + 4}" width="${tw.toFixed(1)}" height="18" rx="9"/><text x="${(tx0 + tw / 2).toFixed(1)}" y="${P.t + 16.5}" text-anchor="middle">${esc(lbl)}</text>
        <title>${esc(tx('Вы начали следить: {at}', { at: when(sAt) }))}</title></g>`;
    }
    fig.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${tx('Цена {t} за период', { t: sel })}">
      <defs><linearGradient id="cabFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#DFF867" stop-opacity=".55"/><stop offset="1" stop-color="#DFF867" stop-opacity="0"/></linearGradient></defs>
      ${grid.map((v) => `<line class="g" x1="${P.l}" x2="${P.l + iw}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text class="ax" x="${P.l + iw + 8}" y="${(Y(v) + 4).toFixed(1)}">${v.toLocaleString(LOC, { maximumFractionDigits: dec(v) })}</text>`).join('')}
      ${ticks.filter((_, j) => j % step === 0).map((i) => `<line class="g g--d" x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${P.t}" y2="${P.t + ih}"/><text class="ax" x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="start">${new Date(c[i][0] * 1000).toLocaleDateString(LOC, { day: 'numeric', month: 'short' })}</text>`).join('')}
      ${pk ? `<rect class="after" x="${X(pi).toFixed(1)}" y="${P.t}" width="${Math.max(2, X(after) - X(pi)).toFixed(1)}" height="${ih}"/>` : ''}
      <path class="area" d="${area}"/>
      <path class="ln" d="${line}"/>
      ${sTag}
      ${pk ? `<line class="pk" x1="${X(pi).toFixed(1)}" x2="${X(pi).toFixed(1)}" y1="${P.t - 6}" y2="${railY}"/><circle class="pkdot" cx="${X(pi).toFixed(1)}" cy="${Y(c[pi][2]).toFixed(1)}" r="5"/>` : ''}
      <line class="rail" x1="${P.l}" x2="${P.l + iw}" y1="${railY}" y2="${railY}"/>
      ${[...groups].map(([i, es]) => `<g class="nv ${pk && es.includes(pk) ? 'on' : ''}" data-ev="${esc(es[0].id)}" tabindex="-1"><circle cx="${X(i).toFixed(1)}" cy="${railY}" r="${es.length > 1 ? 7 : 5}"/>${es.length > 1 ? `<text x="${X(i).toFixed(1)}" y="${railY + 3.5}" text-anchor="middle">${es.length}</text>` : ''}<circle class="hit" cx="${X(i).toFixed(1)}" cy="${railY}" r="12"/></g>`).join('')}
      ${d.verdicts.filter((v) => v.at >= c[0][0]).map((v) => { const i = idx(v.at); const t = v.s >= 0.05 ? 'pos' : v.s <= -0.05 ? 'neg' : 'neu';
        return `<path class="mv ${t}" d="M${X(i).toFixed(1)},${P.t - 14}l5,5l-5,5l-5,-5z"><title>${esc(tx('Мани: {s} · {at}', { s: (v.s > 0 ? '+' : '') + v.s.toFixed(2), at: when(v.at) }))}</title></path>`; }).join('')}
      <line class="cross" id="cabX" x1="0" x2="0" y1="${P.t}" y2="${P.t + ih}" hidden/>
      <circle class="crossdot" id="cabXd" r="4" hidden/>
      <rect class="hover" x="${P.l}" y="${P.t}" width="${iw}" height="${ih}"/>
    </svg><div class="tip" id="cabTip" hidden></div>`;
    const svg = fig.querySelector('svg'); const tip = $('#cabTip'); const xl = $('#cabX'); const xd = $('#cabXd');
    const move = (ev) => {
      const r = svg.getBoundingClientRect(); const px = (ev.clientX - r.left) * (W / r.width);
      const i = Math.max(0, Math.min(n - 1, Math.round(((px - P.l) / iw) * (n - 1))));
      const k = c[i]; const gk = [...groups.keys()].filter((g) => g <= i && i - g < gap).pop(); const es = gk != null ? groups.get(gk) : [];
      xl.setAttribute('x1', X(i)); xl.setAttribute('x2', X(i)); xl.hidden = false; xl.removeAttribute('hidden');
      xd.setAttribute('cx', X(i)); xd.setAttribute('cy', Y(k[2])); xd.removeAttribute('hidden');
      const sHere = sAt && k[0] <= sAt && sAt < k[0] + HOUR;
      tip.innerHTML = `<b class="num">${money(k[2])}</b><small>${esc(when(k[0]))}</small>${sHere ? `<span>★ ${tx('Здесь вы начали следить')}</span>` : ''}${es.length ? `<span>${esc(firstLine(es[0].title))}${es.length > 1 ? ' ' + tx('и ещё {n}', { n: es.length - 1 }) : ''}</span>` : ''}`;
      tip.hidden = false;
      const left = (X(i) / W) * r.width;
      tip.style.left = Math.min(r.width - 230, Math.max(0, left - 115)) + 'px';
    };
    const leave = () => { tip.hidden = true; xl.setAttribute('hidden', ''); xd.setAttribute('hidden', ''); };
    const hov = svg.querySelector('.hover');
    hov.addEventListener('pointermove', move); hov.addEventListener('pointerleave', leave);
    hov.addEventListener('click', (ev) => {   // клик по графику — ближайшая новость к этому месту
      const r = svg.getBoundingClientRect(); const px = (ev.clientX - r.left) * (W / r.width);
      const i = Math.round(((px - P.l) / iw) * (n - 1)); let best = null;
      groups.forEach((es, gi) => { if (best == null || Math.abs(gi - i) < Math.abs(best - i)) best = gi; });
      if (best != null && Math.abs(best - i) <= Math.max(3, n / 30)) pick(groups.get(best)[0].id);
    });
  }

  function pick(id) {
    picked = { t: sel, id };
    $('#cabDetail').innerHTML = detailHTML(sel); drawChart();
    const li = $(`#cabDetail .cnews[data-ev="${CSS.escape(id)}"]`);
    if (li) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function onClick(e) {
    const chip = e.target.closest('.cchip[data-t]');
    if (chip) {
      const t = chip.dataset.t;
      if (has(t)) remove(t);
      else { add(t, true); sel = t; picked = null; $('#cabQ').value = ''; picker(false); toast(tx('{t} — в кабинете', { t })); }
      renderChips(); refresh(); return;
    }
    const row = e.target.closest('[data-sel]');
    if (row) { sel = row.dataset.sel; picked = null; store.set('watch.sel', sel); renderBody(); return; }
    const rm = e.target.closest('[data-rm]'); if (rm) { remove(rm.dataset.rm); refresh(); return; }
    const ev = e.target.closest('[data-ev]'); if (ev && !e.target.closest('a')) { pick(ev.dataset.ev); return; }
    const op = e.target.closest('[data-open]');
    if (op) { close(); window.dispatchEvent(new CustomEvent('hm:open', { detail: { id: op.dataset.open } })); }
  }

  /* ---------- данные ---------- */
  async function refresh() {
    if (!isOpen()) return;
    renderBody(); renderChips();
    const ts = list.map((x) => x.t);
    const my = ++seq;                 // ответ на устаревший запрос (список уже поменялся) не рисуем
    try {
      const [w, p] = await Promise.all([
        fetch(API(`/api/watch?t=${encodeURIComponent(ts.join(','))}&days=${days}${catalog.length ? '' : '&catalog=1'}`), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))),
        fetch(API('/api/prices'), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (my !== seq) return;
      apiDown = false;
      universe = w.universe || universe;
      if (w.catalog) catalog = w.catalog;
      meta = { source: w.source, delayed: w.delayed };
      data = Object.fromEntries((w.items || []).map((x) => [x.ticker, x]));
      prices = p && p.items ? Object.fromEntries(p.items.map((x) => [x.ticker, x])) : prices;
      (w.items || []).forEach((x) => { if (x.quote) prices[x.ticker] = x.quote; });   // любая акция — цена из /api/watch
      $('#cabSrc').textContent = (meta.delayed ? tx('Цены — Мосбиржа, задержка до 15 минут.') : tx('Цены и графики — T-Invest API, без задержки.'))
        + ' ' + tx('Не является индивидуальной инвестиционной рекомендацией.');
    } catch (err) {
      if (my !== seq) return;
      apiDown = true;
      if (!universe.length) await loadUniverse();
    }
    renderBody(); renderChips();
    clearTimeout(timer); timer = setTimeout(refresh, 60000);
  }
  async function loadUniverse() {
    try {
      const L = await fetch(API('/api/live'), { cache: 'no-store' }).then((r) => r.json());
      const names = Object.fromEntries((L.cards || []).map((c) => [c.ticker, c.issuer]));
      universe = (L.universe || []).map((t) => ({ ticker: t, name: names[t] || t }));
    } catch (e) { /* сервера нет — список пустой */ }
  }

  /* ---------- открыть / закрыть ---------- */
  const isOpen = () => !$('#cab').hidden;
  let lastFocus = null;
  function open(t) {
    if (t && TICK.test(t)) { add(t, true); sel = t; }
    lastFocus = document.activeElement;
    $('#cab').hidden = false; document.documentElement.classList.add('cab-open');
    if (location.hash !== '#cabinet') history.replaceState(null, '', location.pathname + location.search + '#cabinet');
    picker(false);
    refresh();
    $('#cabClose').focus();
  }
  function close() {
    $('#cab').hidden = true; document.documentElement.classList.remove('cab-open');
    clearTimeout(timer); picked = null;
    if (/^#cabinet/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function renderCount() { const b = $('#cabCount'); if (b) b.textContent = list.length; }

  mount();
  renderCount();
  const btn = $('#cabBtn'); if (btn) btn.addEventListener('click', () => open());
  addEventListener('resize', () => { if (isOpen()) drawChart(); });

  // #cabinet — открыть кабинет; #cabinet=SBER,GAZP — перенести список с другого устройства
  function fromHash() {
    const m = /^#cabinet(?:=([A-Za-z0-9,]*))?$/.exec(location.hash);
    if (!m) return;
    const got = (m[1] || '').toUpperCase().split(',').filter((t) => TICK.test(t));
    const n = got.filter((t) => add(t, true)).length;
    open();
    if (n) toast(tx('Добавил из ссылки: {n} {p}', { n, p: plural(n, ['бумагу', 'бумаги', 'бумаг'], ['stock', 'stocks']) }));
  }
  addEventListener('hashchange', fromHash);
  fromHash();

  /* ---------- уведомление о cookie: один раз на версию текста политики ---------- */
  const NOTICE = '2026-11-23';
  const consent = $('#consent');
  if (consent && store.get('notice', null) !== NOTICE) {
    consent.hidden = false;
    $('#consentOk').addEventListener('click', () => { store.set('notice', NOTICE); consent.hidden = true; });
  }

  window.HMWatch = { has, toggle, open, list: () => list.map((x) => x.t), since: (t) => { const s0 = since(t); return s0 ? s0 * 1000 : null; } };
})();
