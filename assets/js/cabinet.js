/* ============================================================
   Honey Money · терминал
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
  // период графика: [ключ, дней, таймфрейм по умолчанию, подпись]; час — до 120 дней, день — до 3 лет
  const PERIODS = [['1d', 1, '1h', tx('1Д')], ['1w', 7, '1h', tx('1Н')], ['1m', 30, '1h', tx('1М')], ['3m', 90, '1d', tx('3М')],
    ['6m', 182, '1d', tx('6М')], ['1y', 365, '1d', tx('1Г')], ['3y', 1095, '1d', tx('3Г')]];
  const TFS = [['1h', tx('Час')], ['1d', tx('День')]];
  const H_MAX = 120;
  const HOUR = 3600; const DAY = 86400;

  /* ---------- состояние: что закреплено — переживает перезагрузку ---------- */
  let list = (store.get('watch', []) || []).filter((x) => x && TICK.test(x.t));
  let sel = store.get('watch.sel', null);
  let per = PERIODS.find((p) => p[0] === store.get('watch.per', '1m')) || PERIODS[2];
  let tf = store.get('watch.tf', per[2]) === '1d' ? '1d' : '1h';
  if (tf === '1h' && per[1] > H_MAX) tf = '1d';
  const days = () => Math.min(31, per[1]);          // новости, оценки и мини-графики списка — /api/watch, до 31 дня
  let preview = null;                 // бумага, открытая из скринера без добавления в терминал
  let charts = {};                    // `${t}|${tf}|${дней}` → { candles, source }
  let techs = {};                     // тикер → ответ /api/tech
  let seg = null;                     // выделенный на графике отрезок
  let chart = null; let chartHost = null; let chartKey = '';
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
    if (!quiet) toast(tx('Следим за {t}: график и новости — в терминале.', { t }));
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
          <div><h2 id="cabTitle">${tx('Терминал')}</h2><p>${tx('График, технический анализ, новости и оценки Мани по бумагам, за которыми вы следите. Список сохраняется в этом браузере.')}</p></div>
          <button type="button" class="x" id="cabClose" aria-label="${tx('Закрыть')}">×</button>
        </header>
        <div class="cab__bar">
          <button type="button" class="cab__add" id="cabAdd" aria-expanded="false"><i>+</i>${tx('Добавить бумагу')}</button>
          <div class="cab__ctl">
            <div class="cab__per cab__tf" role="radiogroup" aria-label="${tx('Таймфрейм')}">${TFS.map(([k, l]) => `<button type="button" role="radio" data-tf="${k}">${l}</button>`).join('')}</div>
            <div class="cab__per" role="radiogroup" aria-label="${tx('Период графика')}">${PERIODS.map(([k, , , l]) => `<button type="button" role="radio" data-per="${k}">${l}</button>`).join('')}</div>
          </div>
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
    $('.cab__ctl').addEventListener('click', (e) => {
      const b = e.target.closest('[data-per]'); const f = e.target.closest('[data-tf]');
      if (b) { per = PERIODS.find((p) => p[0] === b.dataset.per) || per; tf = per[2]; }
      else if (f) { tf = f.dataset.tf; if (tf === '1h' && per[1] > H_MAX) per = PERIODS.find((p) => p[0] === '3m'); }
      else return;
      store.set('watch.per', per[0]); store.set('watch.tf', tf); seg = null; refresh();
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
    $$('.cab__ctl [data-per]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.per === per[0])));
    $$('.cab__ctl [data-tf]').forEach((b) => { b.setAttribute('aria-checked', String(b.dataset.tf === tf)); b.disabled = b.dataset.tf === '1h' && per[1] > H_MAX; });
    const rowsT = (preview && !has(preview) ? [preview] : []).concat(list.map((x) => x.t));
    $('#cab').classList.toggle('is-empty', !rowsT.length);
    if (!rowsT.length) {
      body.innerHTML = `<div class="cab__empty">
        <img src="${BASE}assets/img/mani/book.webp" alt="" width="900" height="780">
        <h3>${tx('Соберите свои бумаги')}</h3>
        <p>${tx('Найдите любую акцию Мосбиржи или нажмите на бумагу ниже, чтобы закрепить её. Мани покажет новости по ней и как менялась цена до и после каждой новости.')}</p>
      </div>`;
      picker(true, true);
      return;
    }
    if (!sel || !rowsT.includes(sel)) sel = rowsT[0];
    if (has(sel)) store.set('watch.sel', sel);
    const keep = $('#cabBody .cab__detail'); const st = keep ? keep.scrollTop : 0;
    body.innerHTML = `<div class="cab__grid">
      <ul class="cab__list" aria-label="${tx('Ваши бумаги')}">${rowsT.map((t) => rowHTML(t)).join('')}</ul>
      <div class="cab__detail" id="cabDetail">${detailHTML(sel)}</div>
    </div>`;
    mountChart();
    if (keep) $('#cabDetail').scrollTop = st;
  }

  function rowHTML(t) {
    const d = data[t]; const p = prices[t];
    const big = charts[ckey(t)]; const c = big && big.candles.length ? big.candles : d && d.candles;   // «за период» — по периоду графика
    const last = p ? p.last : c && c.length ? c[c.length - 1][2] : null;
    const per = c && c.length ? (c[c.length - 1][2] / c[0][1] - 1) * 100 : null;
    const n = d ? d.events.filter((e) => e.ts >= Date.now() / 1000 - DAY).length : 0;
    const tt = techs[t] && techs[t].ok ? techs[t].summary : null;
    const arrow = tt ? { up: '↗', down: '↘', flat: '→', mixed: '⇅' }[tt.state] || '' : '';
    return `<li><button type="button" class="crow ${t === sel ? 'sel' : ''} ${has(t) ? '' : 'crow--pv'}" data-sel="${esc(t)}" aria-current="${t === sel}">
      <span class="crow__n"><b>${esc(t)}${arrow ? ` <i class="crow__tr ${tt.state}" title="${esc(tx('Тренд по теханализу'))}">${arrow}</i>` : ''}${has(t) ? '' : ` <em>${tx('просмотр')}</em>`}</b><small>${esc(nameOf(t))}</small></span>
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
        ${has(t) ? `<button type="button" class="cbtn ghost" data-rm="${esc(t)}">${tx('Перестать следить')}</button>`
          : `<button type="button" class="cbtn cbtn--lime" data-add="${esc(t)}">★ ${tx('Следить')}</button>`}
      </div>
      ${apiDown ? `<p class="cab__none">${tx('Графики временно недоступны — попробуйте чуть позже.')}</p>` : `<div id="cabChartSlot" class="cd__slot"></div>`}
      ${apiDown ? '' : techHTML(t)}
      ${apiDown ? '' : segHTML(t)}
      ${d ? alignHTML(t, vs, agent) : ''}
      ${d ? beforeAfter(t, pk, c) : ''}
      ${d ? divsHTML(d.dividends) : ''}
      ${d ? `<h4 class="cd__h">${tx('Новости и оценка Мани')} <small>${ev.length ? tx('{n} за период · нажмите, чтобы увидеть на графике', { n: ev.length }) : ''}</small></h4>
      <ol class="cd__news">${ev.length ? ev.map((e) => newsHTML(e, c, pk)).join('') : `<li class="cab__none">${tx('За этот период новостей по бумаге не было. Попробуйте период длиннее.')}</li>`}</ol>` : ''}`;
  }
  // с какого момента пользователь следит и что стало с ценой с тех пор
  function sinceHTML(t, c, last) {
    const at = since(t); if (!at) return '';
    const day = new Date(at * 1000).toLocaleString(LOC, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    let k = null; if (c && c.length && at >= c[0][0]) { for (const x of c) { if (x[0] <= at) k = x; else break; } if (!k) k = c[0]; }
    const per = k && last != null ? (last / k[2] - 1) * 100 : null;
    return `<span class="cd__since" title="${tx('Когда вы добавили бумагу в терминал. Отмечено на графике.')}">★ ${tx('Следите с {at}', { at: day })}${per != null ? ` · <b class="${tone(per)}">${chg(per)}</b> ${tx('с тех пор')}` : ''}</span>`;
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

  /* ---------- терминал: профессиональный график (assets/js/chart.js) ---------- */
  // Один экземпляр графика на терминал: узел переносится между перерисовками карточки,
  // поэтому зум, сдвиг и выделенный отрезок не сбрасываются при обновлении данных раз в минуту.
  const ckey = (t) => `${t}|${tf}|${tf === '1h' ? Math.min(H_MAX, per[1]) : per[1]}`;
  function mountChart() {
    const slot = $('#cabChartSlot');
    if (!slot && !(chartHost && chartHost.isConnected)) return;   // слота нет и график не на странице — рисовать некуда
    if (!window.HMChart) { slot.innerHTML = `<p class="cab__none">${tx('График не загрузился — обновите страницу.')}</p>`; return; }
    if (!chartHost) {
      chartHost = document.createElement('div'); chartHost.className = 'cd__term';
      chart = window.HMChart.create(chartHost, { t: tx, locale: LOC, height: 460 });
      const ind = store.get('chart.ind', null); if (ind) chart.setIndicators(ind);
      const ty = store.get('chart.type', null); if (ty) chart.setType(ty);
      chart.on('select', (r) => { seg = r ? { t: sel, from: r.from, to: r.to, i0: r.i0, i1: r.i1, candles: r.candles } : null; paintSeg(); });
      chart.on('pick', (id) => pick(id, true));
      chart.on('view', () => { const s0 = chart.getState && chart.getState(); if (s0) { store.set('chart.ind', s0.indicators); store.set('chart.type', s0.type); } });
    }
    if (slot) slot.replaceWith(chartHost);
    const k = ckey(sel); const got = charts[k]; const d = data[sel];
    if (!got) { chartHost.classList.add('is-loading'); loadChart(sel); return; }
    chartHost.classList.remove('is-loading');
    const sameView = chartKey === k;
    chart.setData({ candles: got.candles, tf, events: d ? d.events : [], verdicts: d ? d.verdicts : [], since: since(sel), keepView: sameView });
    if (!sameView) { chartKey = k; seg = null; paintSeg(); }
    const pk = picked && picked.t === sel ? picked.id : null; chart.highlight(pk);
    chart.resize();
  }
  async function loadChart(t) {
    const k = ckey(t); const dd = tf === '1h' ? Math.min(H_MAX, per[1]) : per[1];
    try {
      const r = await fetch(API(`/api/candles?t=${encodeURIComponent(t)}&tf=${tf}&days=${dd}`), { cache: 'no-store' }).then((x) => (x.ok ? x.json() : Promise.reject(new Error(x.status))));
      charts[k] = { candles: r.ok ? r.candles : [], source: r.source, at: Date.now() };
    } catch (e) {
      // старый сервер без /api/candles — показываем часовые свечи из /api/watch
      charts[k] = { candles: (data[t] && data[t].candles) || [], at: Date.now() };
    }
    if (isOpen() && sel === t && ckey(sel) === k) { mountChart(); paintRow(t); }
  }
  async function loadTech(t) {
    if (techs[t] && Date.now() - techs[t].at < 5 * 60000) return;
    techs[t] = Object.assign({}, techs[t], { at: Date.now() });
    try {
      const r = await fetch(API(`/api/tech?t=${encodeURIComponent(t)}`), { cache: 'no-store' }).then((x) => (x.ok ? x.json() : Promise.reject(new Error(x.status))));
      techs[t] = Object.assign(r, { at: Date.now() });
    } catch (e) { techs[t] = { ok: false, at: Date.now() }; }
    if (isOpen()) paintTech(t);
  }
  function paintTech(t) {
    const el = $('#cabTech'); if (el && sel === t) el.outerHTML = techHTML(t);
    const al = $('#cabAlign'); if (al && sel === t) { const d = data[t]; const card = liveCard(t); const v = d && d.verdicts.length ? d.verdicts[d.verdicts.length - 1] : null; al.outerHTML = alignHTML(t, card && card.score != null ? card.score : v ? v.s : null, d ? d.agent : isAgent(t)); }
    paintRow(t);
  }
  function paintRow(t) { $$('.crow[data-sel]').forEach((b) => { if (b.dataset.sel === t) b.outerHTML = rowHTML(t).replace(/^<li>|<\/li>$/g, ''); }); }
  function paintSeg() { const el = $('#cabSeg'); if (el) el.outerHTML = segHTML(sel); }

  const TONE = { up: 'pos', down: 'neg', flat: 'neu', mixed: 'mix' };
  function techHTML(t) {
    const r = techs[t];
    if (!r || (r.ok == null && !r.summary)) return `<section class="ta is-loading" id="cabTech" aria-busy="true"><h4 class="cd__h">${tx('Технический анализ')}</h4><p class="cab__none">${tx('Считаю индикаторы…')}</p></section>`;
    if (!r.ok || !window.HMTech) return `<section class="ta" id="cabTech"><h4 class="cd__h">${tx('Технический анализ')}</h4><p class="cab__none">${tx('Технический анализ сейчас недоступен.')}</p></section>`;
    const v = window.HMTech.describe(r.summary, tx, plural, LOC);
    return `<section class="ta" id="cabTech">
      <h4 class="cd__h">${tx('Технический анализ')} <small>${tx('день и час · методика модели Honey Money')}</small></h4>
      <div class="ta__head ${TONE[v.state] || 'neu'}"><b>${esc(v.title)}</b></div>
      ${v.chips && v.chips.length ? `<div class="ta__chips">${v.chips.map((c) => `<span class="ta__chip ${c.tone || ''}"><small>${esc(c.label)}</small><b class="num">${esc(c.value)}</b></span>`).join('')}</div>` : ''}
      ${v.lines && v.lines.length ? `<ul class="ta__lines">${v.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    </section>`;
  }
  function segHTML(t) {
    if (!seg || seg.t !== t || !window.HMTech) {
      return `<div class="ba ba--hint" id="cabSeg"><b>${tx('Анализ отрезка')}</b><span>${tx('Выделите участок графика инструментом «Отрезок» или протяните с Shift — посчитаю изменение, просадку, наклон тренда и новости за этот период.')}</span></div>`;
    }
    const s0 = window.HMTech.segment(seg.candles);
    const v = window.HMTech.describeSegment(s0, tx, plural, LOC);
    const d = data[t];
    const evs = d ? d.events.filter((e) => e.ts >= seg.from && e.ts <= seg.to + (tf === '1d' ? DAY : HOUR)) : [];
    const vds = d ? d.verdicts.filter((x) => x.at >= seg.from && x.at <= seg.to + (tf === '1d' ? DAY : HOUR)) : [];
    return `<section class="ta ta--seg" id="cabSeg">
      <h4 class="cd__h">${tx('Анализ отрезка')} <small>${esc(when(seg.from))} — ${esc(when(seg.to))}</small><button type="button" class="link" data-segx>${tx('Сбросить')}</button></h4>
      ${v.title ? `<div class="ta__head ${TONE[v.state] || (s0.change_pct > 0 ? 'pos' : s0.change_pct < 0 ? 'neg' : 'neu')}"><b>${esc(v.title)}</b></div>` : ''}
      ${v.chips && v.chips.length ? `<div class="ta__chips">${v.chips.map((c) => `<span class="ta__chip ${c.tone || ''}"><small>${esc(c.label)}</small><b class="num">${esc(c.value)}</b></span>`).join('')}</div>` : ''}
      ${v.lines && v.lines.length ? `<ul class="ta__lines">${v.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      <p class="ta__news">${evs.length ? tx('Новостей за отрезок: {n}', { n: evs.length }) + (vds.length ? ' · ' + tx('оценок Мани: {n}', { n: vds.length }) : '') : tx('Новостей за этот отрезок в журнале нет (журнал хранит последние недели).')}</p>
      ${evs.length ? `<ol class="cd__news cd__news--seg">${evs.slice(0, 6).map((e) => newsHTML(e, d.candles, null)).join('')}</ol>` : ''}
    </section>`;
  }
  // сверка: совпадает ли новостной фон (оценка Мани) с технической картиной
  function alignHTML(t, vs, agent) {
    const r = techs[t]; const st = r && r.ok ? r.summary.state : null;
    if (!st || vs == null || !agent) return '<div id="cabAlign" hidden></div>';
    const news = vs >= 0.05 ? 'pos' : vs <= -0.05 ? 'neg' : 'neu'; const tech = TONE[st];
    let txt; let cls;
    if (news === 'neu') { txt = tx('Новостной фон нейтральный — картину определяет технический тренд.'); cls = 'neu'; }
    else if (tech === 'mix' || tech === 'neu') { txt = news === 'pos' ? tx('Новости позитивные, а явного тренда нет — рынок может ещё не отыграть новость.') : tx('Новости негативные, а явного тренда нет — рынок может ещё не отыграть новость.'); cls = 'mix'; }
    else if (news === tech) { txt = news === 'pos' ? tx('Новости и технический тренд совпадают: оба указывают вверх.') : tx('Новости и технический тренд совпадают: оба указывают вниз.'); cls = news; }
    else { txt = news === 'pos' ? tx('Расхождение: новости позитивные, а тренд нисходящий.') : tx('Расхождение: новости негативные, а тренд восходящий.'); cls = 'mix'; }
    return `<div class="align ${cls}" id="cabAlign"><b>${tx('Сверка')}</b><span>${txt}</span></div>`;
  }

  function pick(id, fromChart) {
    picked = { t: sel, id };
    const ba = $('#cabDetail .ba:not(#cabSeg)'); const d = data[sel];
    if (ba && d) { const pk = d.events.find((e) => e.id === id); ba.outerHTML = beforeAfter(sel, pk, d.candles); }
    $$('#cabDetail .cnews[data-ev]').forEach((b) => b.classList.toggle('sel', b.dataset.ev === id));
    if (chart && !fromChart) chart.highlight(id);
    const li = $(`#cabDetail .cnews[data-ev="${CSS.escape(id)}"]`);
    if (li) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function onClick(e) {
    const chip = e.target.closest('.cchip[data-t]');
    if (chip) {
      const t = chip.dataset.t;
      if (has(t)) remove(t);
      else { add(t, true); sel = t; picked = null; $('#cabQ').value = ''; picker(false); toast(tx('{t} — в терминале', { t })); }
      renderChips(); refresh(); return;
    }
    const row = e.target.closest('[data-sel]');
    if (row) { sel = row.dataset.sel; picked = null; seg = null; if (has(sel)) store.set('watch.sel', sel); renderBody(); loadTech(sel); return; }
    const rm = e.target.closest('[data-rm]'); if (rm) { remove(rm.dataset.rm); refresh(); return; }
    const ad = e.target.closest('[data-add]'); if (ad) { add(ad.dataset.add); sel = ad.dataset.add; preview = null; refresh(); return; }
    if (e.target.closest('[data-segx]')) { seg = null; if (chart) chart.clearSelection(); paintSeg(); return; }
    const ev = e.target.closest('[data-ev]'); if (ev && !e.target.closest('a')) { pick(ev.dataset.ev); return; }
    const op = e.target.closest('[data-open]');
    if (op) { close(); window.dispatchEvent(new CustomEvent('hm:open', { detail: { id: op.dataset.open } })); }
  }

  /* ---------- данные ---------- */
  async function refresh() {
    if (!isOpen()) return;
    renderBody(); renderChips();
    const ts = (preview && !has(preview) ? [preview] : []).concat(list.map((x) => x.t));
    const my = ++seq;                 // ответ на устаревший запрос (список уже поменялся) не рисуем
    try {
      const [w, p] = await Promise.all([
        fetch(API(`/api/watch?t=${encodeURIComponent(ts.join(','))}&days=${days()}${catalog.length ? '' : '&catalog=1'}`), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))),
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
    if (sel) { const k = ckey(sel); if (charts[k] && Date.now() - charts[k].at > 60000) delete charts[k]; }
    renderBody(); renderChips();
    if (sel && !apiDown) loadTech(sel);
    ts.filter((t) => t !== sel).forEach((t) => loadTech(t));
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
    if (t && TICK.test(t)) { add(t, true); sel = t; preview = null; }
    lastFocus = document.activeElement;
    $('#cab').hidden = false; document.documentElement.classList.add('cab-open');
    if (location.hash !== '#cabinet') history.replaceState(null, '', location.pathname + location.search + '#cabinet');
    picker(false);
    refresh();
    $('#cabClose').focus();
  }
  // открыть бумагу из скринера: без добавления в терминал, со звёздочкой «Следить»
  function view(t) {
    if (!t || !TICK.test(t)) return;
    if (!has(t)) preview = t;
    sel = t; picked = null; seg = null;
    lastFocus = document.activeElement;
    $('#cab').hidden = false; document.documentElement.classList.add('cab-open');
    picker(false); refresh(); $('#cabClose').focus();
  }
  function close() {
    $('#cab').hidden = true; document.documentElement.classList.remove('cab-open'); preview = null;
    clearTimeout(timer); picked = null;
    if (/^#cabinet/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function renderCount() { const b = $('#cabCount'); if (b) b.textContent = list.length; }

  mount();
  renderCount();
  const btn = $('#cabBtn'); if (btn) btn.addEventListener('click', () => open());
  // график сам следит за размером (ResizeObserver)

  // #cabinet — открыть терминал; #cabinet=SBER,GAZP — перенести список с другого устройства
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

  /* уведомление о cookie и согласие на аналитику — assets/js/analytics.js */
  try { localStorage.removeItem('hm.notice'); } catch (e) { /* старое уведомление без выбора */ }

  window.HMWatch = { has, toggle, open, view, list: () => list.map((x) => x.t), since: (t) => { const s0 = since(t); return s0 ? s0 * 1000 : null; } };
})();
