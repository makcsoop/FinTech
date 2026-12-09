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
  let opened = null;                  // раскрытая в ленте новость: { t, id } — одна за раз
  let card = null;                    // карточка новости поверх графика: { t, id, ids — новости той же отметки, stale }
  let moreNews = null;                // тикер, для которого лента раскрыта целиком (иначе — первые NEWS_N)
  let techOpen = false;               // свёрнут ли теханализ (переживает перерисовку раз в минуту)
  let scope = store.get('watch.scope', 'core') === 'all' ? 'all' : 'core';   // «Главное» — без простых упоминаний
  const briefs = {};                  // `${t}|${id}` → выжимка /api/brief: { st: 'load'|'ok'|'fail', … }
  const NEWS_N = 6;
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
  // «Главное»: без событий, где компания лишь упомянута (нет поля rel — считаем новостью про компанию)
  const isMention = (e) => e && e.rel === 'mention';
  const visEv = (evs) => (scope === 'all' ? evs || [] : (evs || []).filter((e) => !isMention(e)));
  const domId = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_');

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
          <button type="button" class="cab__add" id="cabAdd" aria-expanded="false"><i>+</i><span>${tx('Добавить бумагу')}</span></button>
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
    // Esc сначала закрывает карточку новости на графике (до терминала и полноэкранного графика)
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !card || !isOpen()) return;
      e.stopPropagation(); e.preventDefault(); closeCard(true);
    }, true);
    // нажатие мимо графика закрывает карточку; внутри графика (сдвиг, зум, тулбар) — нет, там решает сам график
    document.addEventListener('pointerdown', (e) => { if (card && !(chartHost && chartHost.contains(e.target))) closeCard(); }, true);
    $('#cabAdd').addEventListener('click', () => picker(!$('#cabPick').hidden ? false : true));
    $('#cabQ').addEventListener('input', renderChips);
    $('#cabQ').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const b = $('#cabChips [data-t]:not(.on)'); if (b) { add(b.dataset.t); sel = b.dataset.t; picked = null; $('#cabQ').value = ''; picker(false); refresh(); }
    });
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);
    el.addEventListener('toggle', (e) => { if (e.target.id === 'cabTech') techOpen = e.target.open; }, true);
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
    if (opened && opened.t === sel) loadBrief(sel, opened.id);
  }

  function rowHTML(t) {
    const d = data[t]; const p = prices[t];
    const big = charts[ckey(t)]; const c = big && big.candles.length ? big.candles : d && d.candles;   // «за период» — по периоду графика
    const last = p ? p.last : c && c.length ? c[c.length - 1][2] : null;
    const per = c && c.length ? (c[c.length - 1][2] / c[0][1] - 1) * 100 : null;
    const n = d ? visEv(d.events).filter((e) => e.ts >= Date.now() / 1000 - DAY).length : 0;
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
    const lc = liveCard(t);
    const v = d && d.verdicts.length ? d.verdicts[d.verdicts.length - 1] : null;
    const vs = lc && lc.score != null ? lc.score : v ? v.s : null;
    const vt = vs == null ? 'neu' : vs >= 0.05 ? 'pos' : vs <= -0.05 ? 'neg' : 'neu';
    const agent = d ? d.agent : isAgent(t);
    const vword = !agent ? tx('ещё не разбирал') : vs == null ? tx('нет оценки') : vt === 'pos' ? tx('позитив') : vt === 'neg' ? tx('негатив') : tx('нейтрально');
    return `
      <div class="cd__head">
        <div><p class="caps">${esc(t)}</p><h3>${esc(nameOf(t))}</h3></div>
        <div class="cd__price"><b class="num">${money(last)}</b>${p && p.change != null ? `<small class="${tone(p.change)}">${chg(p.change)} ${tx('за день')}</small>` : ''}</div>
      </div>
      <div class="cd__acts">
        <span class="cd__mani ${agent ? vt : 'off'}" title="${agent ? '' : tx('Агент новостей сам следит за 18 крупнейшими бумагами, остальные Мани разбирает по запросу — нажмите «Разобрать».')}"><i class="dot ${vt}"></i>${tx('Мани')}: <b>${vword}</b>${vs != null ? ` <span class="num">${vs > 0 ? '+' : ''}${vs.toFixed(2).replace('.', lang === 'en' ? '.' : ',')}</span>` : ''}</span>
        ${lc ? `<button type="button" class="cbtn" data-open="${esc(t)}">${tx('Открыть разбор')} →</button>`
          : apiDown ? '' : `<button type="button" class="cbtn" data-open="${esc(t)}" title="${tx('Мани прочитает новости по бумаге и даст оценку')}">${tx('Разобрать')} →</button>`}
        ${sinceHTML(t, c, last)}
        ${has(t) ? `<button type="button" class="cbtn ghost" data-rm="${esc(t)}">${tx('Перестать следить')}</button>`
          : `<button type="button" class="cbtn cbtn--lime" data-add="${esc(t)}">★ ${tx('Следить')}</button>`}
      </div>
      ${apiDown ? `<p class="cab__none">${tx('Графики временно недоступны — попробуйте чуть позже.')}</p>` : `<div id="cabChartSlot" class="cd__slot"></div>`}
      ${apiDown ? '' : segHTML(t)}
      ${d ? newsListHTML(t) : ''}
      ${d && window.HMHits.isPublic(t) ? hitsHTML(d, agent) : ''}
      ${apiDown ? '' : techHTML(t)}
      ${d ? alignHTML(t, vs, agent) : ''}
      ${d ? divsHTML(d.dividends) : ''}`;
  }
  // с какого момента пользователь следит и что стало с ценой с тех пор
  function sinceHTML(t, c, last) {
    const at = since(t); if (!at) return '';
    const day = new Date(at * 1000).toLocaleString(LOC, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    let k = null; if (c && c.length && at >= c[0][0]) { for (const x of c) { if (x[0] <= at) k = x; else break; } if (!k) k = c[0]; }
    const per = k && last != null ? (last / k[2] - 1) * 100 : null;
    return `<span class="cd__since" title="${tx('Когда вы добавили бумагу в терминал. Отмечено на графике.')}">★ ${tx('Следите с {at}', { at: day })}${per != null ? ` · <b class="${tone(per)}">${chg(per)}</b> ${tx('с тех пор')}` : ''}</span>`;
  }
  // реакция цены на новость: до / первый час / через сутки / сейчас — внутри раскрытой новости
  function reactionHTML(e, c) {
    const r = reaction(c, e.ts);
    const cell = (label, price, ch) => `<div><small>${label}</small><b class="num">${money(price)}</b>${ch === undefined ? '' : `<span class="${tone(ch)}">${chg(ch)}</span>`}</div>`;
    return `<div class="cx__rx">
        ${cell(tx('До новости'), r && r.before)}
        ${cell(tx('Первый час после'), r && r.h1, r ? r.ch1 : null)}
        ${cell(tx('Через сутки'), r && r.cd1 != null ? r.d1 : null, r ? r.cd1 : null)}
        ${cell(tx('Сейчас'), r && r.now, r ? r.cnow : null)}
      </div>
      <small class="cx__n">${tx('Изменение — к цене до новости. Ночью и в выходные торгов нет: «первый час» — ближайший час торгов.')}</small>`;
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

  /* ---------- лента новостей: «Главное / Все», раскрытие новости на месте ---------- */
  function newsListHTML(t) {
    const d = data[t]; if (!d) return '<section id="cabNews" hidden></section>';
    const all = d.events || []; const ev = visEv(all); const c = d.candles;
    const hid = scope === 'all' ? 0 : all.length - ev.length;
    const pk = picked && picked.t === t ? picked.id : null;
    const op = opened && opened.t === t ? opened.id : null;
    const oi = op ? ev.findIndex((e) => e.id === op) : -1;
    const lim = moreNews === t || oi >= NEWS_N ? ev.length : NEWS_N;
    const rest = ev.length - lim;
    return `<section class="cnl" id="cabNews">
      <div class="cnl__h">
        <h4 class="cd__h">${tx('Новости и оценка Мани')} <small>${ev.length ? tx('{n} за период · нажмите, чтобы раскрыть', { n: ev.length }) : ''}</small></h4>
        <div class="cnl__ctl">
          ${hid ? `<small class="cnl__hid" title="${tx('Новости, где компания лишь упомянута: данные сервиса, продукт, «по данным…». Переключите на «Все», чтобы их увидеть.')}">${tx('+{n} {p} скрыто', { n: hid, p: plural(hid, ['упоминание', 'упоминания', 'упоминаний'], ['mention', 'mentions']) })}</small>` : ''}
          <div class="cab__per cnl__sc" role="radiogroup" aria-label="${tx('Какие новости показывать')}">
            <button type="button" role="radio" data-scope="core" aria-checked="${scope === 'core'}" title="${tx('Только новости про саму компанию')}">${tx('Главное')}</button>
            <button type="button" role="radio" data-scope="all" aria-checked="${scope === 'all'}" title="${tx('Вместе с упоминаниями компании')}">${tx('Все')}</button>
          </div>
        </div>
      </div>
      <ol class="cd__news">${ev.length ? ev.slice(0, lim).map((e) => newsHTML(e, c, pk, op)).join('')
        : `<li class="cab__none">${hid ? tx('Новостей про саму компанию за этот период нет — только упоминания. Переключите на «Все».') : tx('За этот период новостей по бумаге не было. Попробуйте период длиннее.')}</li>`}</ol>
      ${rest > 0 ? `<button type="button" class="cnl__more" data-more>${tx('Показать ещё {n}', { n: rest })}</button>` : ''}
    </section>`;
  }
  // строка ленты; в отрезке (flat) — без раскрытия: нажатие раскрывает новость в основной ленте
  function newsHTML(e, c, pk, op, flat) {
    const r = reaction(c, e.ts);
    const move = r ? (r.cd1 != null ? r.cd1 : r.ch1) : null;
    const isExp = !flat && op === e.id; const pid = 'cx-' + domId(e.id);
    return `<li class="${isExp ? 'open' : ''}"><button type="button" class="cnews ${pk === e.id ? 'sel' : ''}" data-ev="${esc(e.id)}"${flat ? '' : ` aria-expanded="${isExp}"${isExp ? ` aria-controls="${pid}"` : ''}`}>
      <time>${esc(when(e.ts))}</time><span>${esc(firstLine(e.title))}<small>${esc(e.source)}${isMention(e) ? ` · <i class="cnews__m">${tx('упоминание')}</i>` : ''}${e.match === 'name' ? ` · <i title="${tx('Найдено по названию компании из каталога Мосбиржи — возможны случайные совпадения')}">${tx('по упоминанию названия')}</i>` : ''}</small></span>
      <b class="num ${tone(move)}" title="${tx('Цена через сутки после новости (или через час, если сутки ещё не прошли)')}">${chg(move)}</b>${flat ? '' : '<i class="cnews__ch" aria-hidden="true"></i>'}
    </button>${isExp ? `<div class="cx" id="${pid}" role="region" aria-label="${esc(firstLine(e.title))}">${expandHTML(e, c)}</div>` : ''}</li>`;
  }
  function expandHTML(e, c) {
    const u = safeUrl(e.url);
    return `${tagsHTML(e)}
      ${whyHTML(e)}
      <div class="cx__sec"><b class="cx__h">${tx('Реакция цены')}</b>${reactionHTML(e, c)}</div>
      ${u ? `<a class="cx__src" href="${u}" target="_blank" rel="noopener">${tx('Читать в источнике')} ↗</a>` : ''}`;
  }
  function tagsHTML(e) {
    const b = briefs[sel + '|' + e.id];
    const imp = b && b.st === 'ok' && b.impact ? b.impact : e.tone > 0 ? 'pos' : e.tone < 0 ? 'neg' : 'neu';
    const word = imp === 'pos' ? tx('позитив') : imp === 'neg' ? tx('негатив') : tx('нейтрально');
    const n = +e.confirmed || 0;
    return `<p class="cx__tags" data-tags="${esc(e.id)}">
      <span class="cx__tag ${imp}"><i class="dot ${imp}"></i>${b && b.st === 'ok' && b.impact ? tx('Влияние') : tx('Тон')}: <b>${word}</b></span>
      ${e.kind === 'official' ? `<span class="cx__tag">${tx('Официальное раскрытие')}</span>` : ''}
      ${isMention(e) ? `<span class="cx__tag warn">${tx('Упоминание — не про компанию напрямую')}</span>` : ''}
      ${n ? `<span class="cx__tag">✓ ${tx('Подтверждают ещё {n} {p}', { n, p: plural(n, ['источник', 'источника', 'источников'], ['source', 'sources']) })}</span>` : ''}
    </p>`;
  }
  function whyHTML(e) {
    const b = briefs[sel + '|' + e.id];
    const head = `<b class="cx__h">${tx('Коротко, почему важно')}</b>`;
    if (!b || b.st === 'load') {
      return `<div class="cx__sec cx__why" data-why="${esc(e.id)}" aria-busy="true">${head}<span class="cx__sk" aria-hidden="true"><i></i><i></i><i></i></span><span class="sr-only">${tx('Готовлю выжимку…')}</span></div>`;
    }
    if (b.st === 'ok') {
      return `<div class="cx__sec cx__why" data-why="${esc(e.id)}">${head}<ul class="cx__pts">${b.points.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <small class="cx__n">${b.basis === 'headline' ? tx('Выжимка Мани по заголовку — текст статьи недоступен.') : tx('Выжимка Мани по тексту статьи.')}</small></div>`;
    }
    const n = +e.confirmed || 0;
    return `<div class="cx__sec cx__why" data-why="${esc(e.id)}">${head}<p class="cx__fail">${tx('Краткую выжимку сейчас не получить — вот что известно.')}</p>
      <ul class="cx__pts">
        <li>${tx('Вышла {at}, источник — {src}.', { at: esc(when(e.ts)), src: esc(e.source || '—') })}</li>
        <li>${n ? tx('Подтверждают ещё {n} {p}.', { n, p: plural(n, ['источник', 'источника', 'источников'], ['source', 'sources']) }) : tx('Других источников с этой новостью пока нет.')}</li>
        ${isMention(e) ? `<li>${tx('Компания здесь лишь упомянута — на цену такие новости обычно не влияют.')}</li>` : ''}
        <li>${tx('Как отреагировала цена — ниже.')}</li>
      </ul></div>`;
  }
  async function loadBrief(t, id) {
    const k = t + '|' + id; const b = briefs[k];
    if (b && (b.st !== 'fail' || ['nokey', 'notfound'].includes(b.reason) || Date.now() - b.at < 60000)) return;
    briefs[k] = { st: 'load' };
    try {
      const r = await fetch(API(`/api/brief?t=${encodeURIComponent(t)}&id=${encodeURIComponent(id)}`), { cache: 'no-store' }).then((x) => (x.ok ? x.json() : Promise.reject(new Error(x.status))));
      const pts = r && r.ok && Array.isArray(r.points) ? r.points.filter((x) => typeof x === 'string' && x.trim()).slice(0, 4) : [];
      briefs[k] = pts.length ? { st: 'ok', points: pts, impact: ['pos', 'neg', 'neu'].includes(r.impact) ? r.impact : null, basis: r.basis }
        : { st: 'fail', reason: (r && r.reason) || 'error', at: Date.now() };
    } catch (err) { briefs[k] = { st: 'fail', reason: 'error', at: Date.now() }; }
    paintWhy(t, id);
  }
  // выжимка пришла — обновить её везде, где новость раскрыта: в ленте и в карточке на графике
  function paintWhy(t, id) {
    if (!isOpen() || sel !== t) return;
    const d = data[t]; const e = d && d.events.find((x) => x.id === id); if (!e) return;
    $$('#cab [data-why]').forEach((w) => { if (w.dataset.why === id) w.outerHTML = whyHTML(e); });
    $$('#cab [data-tags]').forEach((g) => { if (g.dataset.tags === id) g.outerHTML = tagsHTML(e); });
    if (card && card.id === id) placeCard();
  }
  // перерисовать только ленту; фокус остаётся на той же строке
  function paintNews() {
    const el = $('#cabNews'); if (!el) return;
    const f = document.activeElement; const fid = f && el.contains(f) && f.dataset ? f.dataset.ev : null;
    const wasMore = f && el.contains(f) && f.hasAttribute('data-more');
    el.outerHTML = newsListHTML(sel);
    if (fid) { const b = $(`#cabNews .cnews[data-ev="${CSS.escape(fid)}"]`); if (b) b.focus(); }
    else if (wasMore) { const bs = $$('#cabNews .cnews'); if (bs[NEWS_N]) bs[NEWS_N].focus(); }
  }

  /* ---------- как сработали оценки Мани на истории (часовые свечи /api/watch) ---------- */
  const backtest = (vds, c) => window.HMHits.backtest(vds, c);   // assets/js/hits.js
  function hitsHTML(d, agent, title) {
    const head = `<h4 class="cd__h">${title || tx('Как сработали оценки Мани')} <small>${tx('на истории, как если бы открыли позицию')}</small></h4>`;
    const note = `<small class="hits__n">${tx('История — до 31 дня по часовым свечам, без комиссий и проскальзывания. Не является индивидуальной инвестиционной рекомендацией.')}</small>`;
    const rows = backtest(d.verdicts, d.candles);
    const done = rows.filter((r) => !r.early && r.ch != null);
    if (done.length < 2) {
      const why = !agent && !(d.verdicts || []).length ? tx('Мани не оценивает эту бумагу постоянно — проверять оценки на истории пока не на чем.')
        : tx('Пока мало сигналов, чтобы судить: нужно хотя бы две оценки Мани с явным знаком, которым больше суток.');
      return `<section class="hits hits--empty" id="cabHits">${head}<p class="cab__none">${why}</p></section>`;
    }
    const x = done.filter((r) => r.hit).length; const y = done.length; const z = Math.round(x / y * 100);
    const strat = done.reduce((a, r) => a + (r.s > 0 ? r.ch : -r.ch), 0);
    const c = d.candles; const lastExit = Math.max(...done.map((r) => r.exit));
    const kEnd = c.filter((k) => k[0] <= lastExit).pop(); const p0 = done[0].p0;
    const hold = kEnd && p0 ? (kEnd[2] / p0 - 1) * 100 : null;
    const sc = (s) => `${s > 0 ? '+' : '−'}${Math.abs(s).toFixed(2).replace('.', lang === 'en' ? '.' : ',')}`;
    const last = rows.slice(-5).reverse();
    return `<section class="hits" id="cabHits">${head}
      <div class="hits__sum">
        <div class="${z >= 50 ? 'pos' : 'neg'}"><small>${tx('Направление угадано')}</small><b class="num">${tx('{x} из {y}', { x, y })}</b><span>${z}%</span></div>
        <div class="${tone(strat)}"><small>${tx('По сигналам Мани на сутки')}</small><b class="num">${chg(strat)}</b><span>${tx('лонг на позитив, шорт на негатив')}</span></div>
        <div class="${tone(hold)}"><small>${tx('Купить и держать')}</small><b class="num">${chg(hold)}</b><span>${tx('за тот же период')}</span></div>
      </div>
      <ol class="hits__l" aria-label="${tx('Последние сигналы')}">${last.map((r) => `<li>
        <time>${esc(when(r.at))}</time>
        <span class="${r.s > 0 ? 'pos' : 'neg'}">${r.s > 0 ? tx('позитив') : tx('негатив')} <b class="num">${sc(r.s)}</b></span>
        <b class="num ${tone(r.ch)}">${chg(r.ch)} <small>${r.early ? tx('за час') : tx('за сутки')}</small></b>
        ${r.early || r.hit == null ? `<em class="hits__m wait">${tx('рано судить')}</em>` : r.hit ? `<em class="hits__m ok" aria-label="${tx('угадано')}">✓</em>` : `<em class="hits__m no" aria-label="${tx('не угадано')}">✗</em>`}
      </li>`).join('')}</ol>
      ${note}
    </section>`;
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
      // на ноутбуке (высота окна < 1000) график ниже — чтобы лента новостей начиналась на первом экране;
      // на телефоне — около половины экрана (вместе с панелью графика ~55–60% высоты)
      chart = window.HMChart.create(chartHost, { t: tx, locale: LOC, height: chartH });
      const ind = store.get('chart.ind', null); if (ind) chart.setIndicators(ind);
      const ty = store.get('chart.type', null); if (ty) chart.setType(ty);
      chart.on('select', (r) => { seg = r ? { t: sel, from: r.from, to: r.to, i0: r.i0, i1: r.i1, candles: r.candles } : null; paintSeg(); });
      chart.on('pick', (id, at) => openCard(id, at));
      chart.on('miss', () => closeCard());
      chart.on('draw', placeCard);
      chart.on('view', () => { const s0 = chart.getState && chart.getState(); if (s0) { store.set('chart.ind', s0.indicators); store.set('chart.type', s0.type); } });
    }
    if (slot) slot.replaceWith(chartHost);
    const k = ckey(sel); const got = charts[k]; const d = data[sel];
    if (!got) { chartHost.classList.add('is-loading'); loadChart(sel); return; }
    chartHost.classList.remove('is-loading');
    const sameView = chartKey === k;
    chart.setData({ candles: got.candles, tf, events: d ? visEv(d.events) : [], verdicts: d ? d.verdicts : [], since: since(sel), keepView: sameView });
    if (!sameView) { chartKey = k; seg = null; paintSeg(); }
    const pk = picked && picked.t === sel ? picked.id : null; chart.highlight(pk);
    chart.resize();
    if (card) { if (card.t !== sel || !d || !visEv(d.events).some((x) => x.id === card.id)) closeCard(); else { paintCard(); loadBrief(sel, card.id); } }
  }
  function chartH() {
    if (innerWidth <= 760) return Math.round(Math.max(260, Math.min(620, innerHeight * 0.5)));
    return innerHeight < 1000 ? 380 : 460;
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
    const al = $('#cabAlign'); if (al && sel === t) { const d = data[t]; const lc = liveCard(t); const v = d && d.verdicts.length ? d.verdicts[d.verdicts.length - 1] : null; al.outerHTML = alignHTML(t, lc && lc.score != null ? lc.score : v ? v.s : null, d ? d.agent : isAgent(t)); }
    paintRow(t);
  }
  function paintRow(t) { $$('.crow[data-sel]').forEach((b) => { if (b.dataset.sel === t) b.outerHTML = rowHTML(t).replace(/^<li>|<\/li>$/g, ''); }); }
  function paintSeg() { const el = $('#cabSeg'); if (el) el.outerHTML = segHTML(sel); }

  /* ---------- карточка новости прямо на графике ----------
     Отметка на дорожке «Новости» → поповер над отметкой (на узком графике — лист снизу сцены).
     Выжимка — тот же кэш briefs и тот же loadBrief, что у раскрытия в ленте: повторных запросов нет. */
  const cardList = () => { const d = data[sel]; return d ? visEv(d.events).slice().sort((a, b) => a.ts - b.ts) : []; };
  function selectNews(id) {
    // подсветка на графике и в ленте — без прокрутки страницы
    picked = { t: sel, id };
    if (chart) chart.highlight(id);
    $$('#cabNews .cnews').forEach((b) => b.classList.toggle('sel', b.dataset.ev === id));
  }
  function openCard(id, at) {
    const d = data[sel]; const e = d && visEv(d.events).find((x) => x.id === id);
    if (!e || !chart || !chart.overlay) { pick(id, true); return; }
    const a = chart.anchor(id);
    const ids = at && Array.isArray(at.ids) && at.ids.includes(id) ? at.ids : a ? a.ids : [id];
    card = { t: sel, id, ids, stale: false };
    selectNews(id); paintCard(); loadBrief(sel, id);
  }
  function closeCard(focusChart) {
    if (!card) return;
    card = null;
    const ov = chart && chart.overlay && chart.overlay(); if (!ov) return;
    const hadFocus = ov.contains(document.activeElement);
    ov.innerHTML = '';
    if ((focusChart || hadFocus) && chartHost) { const cv = chartHost.querySelector('canvas'); if (cv) cv.focus({ preventScroll: true }); }
  }
  function cardNav(dir) {
    if (!card) return;
    const all = cardList(); const i = all.findIndex((x) => x.id === card.id); const nx = all[i + dir];
    if (i < 0 || !nx) return;
    card.id = nx.id; if (!card.ids.includes(nx.id)) card.stale = true;   // другая отметка — список возьмём после отрисовки
    selectNews(nx.id); paintCard(); loadBrief(sel, nx.id);
  }
  function cardHTML(e) {
    const d = data[sel]; const c = d ? d.candles : null;
    const all = cardList(); const i = all.findIndex((x) => x.id === e.id);
    const u = safeUrl(e.url);
    const r = reaction(c, e.ts);
    const cell = (label, price, ch) => `<div><small>${label}</small><b class="num">${money(price)}</b>${ch === undefined ? '' : `<span class="${tone(ch)}">${chg(ch)}</span>`}</div>`;
    const day1 = r && r.cd1 != null ? cell(tx('Через сутки'), r.d1, r.cd1) : cell(tx('Первый час после'), r && r.h1, r ? r.ch1 : null);
    const many = card.ids.length > 1 ? `<ol class="ncard__ls" aria-label="${tx('Новости в этой точке графика')}">${card.ids.map((id) => {
      const x = d && d.events.find((y) => y.id === id); if (!x) return '';
      return `<li><button type="button" data-cev="${esc(id)}" aria-current="${id === e.id}"><time>${esc(when(x.ts))}</time><span>${esc(firstLine(x.title))}</span></button></li>`;
    }).join('')}</ol>` : '';
    return `<div class="ncard__top">
        <p><time>${esc(when(e.ts))}</time>${e.source ? ` · <span>${esc(e.source)}</span>` : ''}</p>
        <button type="button" class="ncard__x" data-cx aria-label="${tx('Закрыть')}">×</button>
      </div>
      ${many}
      <h5 class="ncard__t">${esc(String(e.title || '').trim().slice(0, 600))}</h5>
      ${tagsHTML(e)}
      ${whyHTML(e)}
      <div class="ncard__rx" aria-label="${tx('Реакция цены')}">${cell(tx('До новости'), r && r.before)}${day1}${cell(tx('Сейчас'), r && r.now, r ? r.cnow : null)}</div>
      <div class="ncard__ft">
        ${u ? `<a class="ncard__src" href="${u}" target="_blank" rel="noopener">${tx('Читать в источнике')} ↗</a>` : '<span></span>'}
        <span class="ncard__nav">
          <button type="button" data-cnav="-1" aria-label="${tx('Предыдущая новость')}"${i > 0 ? '' : ' disabled'}>‹</button>
          <small class="num">${tx('{x} из {y}', { x: i + 1, y: all.length })}</small>
          <button type="button" data-cnav="1" aria-label="${tx('Следующая новость')}"${i >= 0 && i < all.length - 1 ? '' : ' disabled'}>›</button>
        </span>
      </div>`;
  }
  function paintCard() {
    const ov = chart && chart.overlay && chart.overlay(); if (!ov || !card) return;
    const d = data[card.t]; const e = d && d.events.find((x) => x.id === card.id); if (!e) { closeCard(); return; }
    let el = ov.querySelector('.ncard');
    const f = document.activeElement; const keep = el && el.contains(f) ? (f.dataset.cnav ? `[data-cnav="${f.dataset.cnav}"]` : f.dataset.cev ? 'cev' : f.hasAttribute('data-cx') ? '[data-cx]' : '') : '';
    if (!el) {
      el = document.createElement('div'); el.className = 'ncard'; el.setAttribute('role', 'dialog');
      el.innerHTML = '<div class="ncard__in"></div><i class="ncard__ar" aria-hidden="true"></i>';
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); cardNav(ev.key === 'ArrowLeft' ? -1 : 1); }
      });
      ov.appendChild(el);
    }
    el.setAttribute('aria-label', tx('Новость на графике'));
    const box = el.querySelector('.ncard__in');
    const top = el.dataset.id === card.id ? box.scrollTop : 0;   // обновление данных раз в минуту не сбрасывает прокрутку
    box.innerHTML = cardHTML(e); el.dataset.id = card.id;
    box.scrollTop = top;
    // фокус остаётся на той же кнопке (листание стрелками с клавиатуры)
    if (keep) { const b = keep === 'cev' ? el.querySelector('[data-cev][aria-current="true"]') : el.querySelector(keep); if (b && !b.disabled) b.focus({ preventScroll: true }); else el.querySelector('[data-cx]').focus({ preventScroll: true }); }
    placeCard();
  }
  // привязка к отметке: над дорожкой «Новости», стрелка — на отметку; узкий график — лист снизу сцены
  function placeCard() {
    if (!card || !chart || !chart.overlay) return;
    const ov = chart.overlay(); const el = ov.querySelector('.ncard'); if (!el) return;
    if (card.t !== sel) { closeCard(); return; }
    const a = chart.anchor(card.id); if (!a) { closeCard(); return; }
    if (card.stale && a.inView) { card.stale = false; card.ids = a.ids; paintCard(); return; }
    const W = ov.clientWidth; const sheet = W < 560;
    el.classList.toggle('ncard--sheet', sheet);
    const ar = el.querySelector('.ncard__ar');
    if (sheet) { el.style.left = ''; el.style.top = ''; el.style.maxHeight = ''; if (ar) ar.hidden = true; return; }
    const maxH = Math.max(140, a.y - a.r - 22);
    el.style.maxHeight = maxH + 'px';
    const w = el.offsetWidth; const h = el.offsetHeight;
    const x = Math.max(8, Math.min(W - w - 8, a.x - w / 2));
    el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(Math.max(8, a.y - a.r - 12 - h)) + 'px';
    if (ar) { ar.hidden = !a.inView; ar.style.left = Math.round(Math.max(14, Math.min(w - 14, a.x - x))) + 'px'; }
  }

  const TONE = { up: 'pos', down: 'neg', flat: 'neu', mixed: 'mix' };
  // теханализ свёрнут: в заголовке — однострочная сводка, подробности по нажатию
  function techHTML(t) {
    const r = techs[t];
    const fold = (cls, sum, body, busy) => `<details class="ta ta--fold ${cls}" id="cabTech"${techOpen ? ' open' : ''}${busy ? ' aria-busy="true"' : ''}>
      <summary><h4 class="cd__h">${tx('Технический анализ')}</h4>${sum}</summary>${body}</details>`;
    if (!r || (r.ok == null && !r.summary)) return fold('is-loading', `<span class="ta__sum neu">${tx('Считаю индикаторы…')}</span>`, '', true);
    if (!r.ok || !window.HMTech) return fold('', `<span class="ta__sum neu">${tx('Технический анализ сейчас недоступен.')}</span>`, '');
    const v = window.HMTech.describe(r.summary, tx, plural, LOC);
    return fold('', `<span class="ta__sum ${TONE[v.state] || 'neu'}">${esc(v.title)}</span>`, `
      <small class="ta__src">${tx('день и час · методика модели Honey Money')}</small>
      ${v.chips && v.chips.length ? `<div class="ta__chips">${v.chips.map((c) => `<span class="ta__chip ${c.tone || ''}"><small>${esc(c.label)}</small><b class="num">${esc(c.value)}</b></span>`).join('')}</div>` : ''}
      ${v.lines && v.lines.length ? `<ul class="ta__lines">${v.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}`);
  }
  function segHTML(t) {
    if (!seg || seg.t !== t || !window.HMTech) {
      return `<p class="cd__tip" id="cabSeg">${tx('Анализ отрезка: выделите участок графика инструментом «Отрезок» или протяните с Shift.')}</p>`;
    }
    const s0 = window.HMTech.segment(seg.candles);
    const v = window.HMTech.describeSegment(s0, tx, plural, LOC);
    const d = data[t];
    const evs = d ? visEv(d.events).filter((e) => e.ts >= seg.from && e.ts <= seg.to + (tf === '1d' ? DAY : HOUR)) : [];
    const vds = d ? d.verdicts.filter((x) => x.at >= seg.from && x.at <= seg.to + (tf === '1d' ? DAY : HOUR)) : [];
    return `<section class="ta ta--seg" id="cabSeg">
      <h4 class="cd__h">${tx('Анализ отрезка')} <small>${esc(when(seg.from))} — ${esc(when(seg.to))}</small><button type="button" class="link" data-segx>${tx('Сбросить')}</button></h4>
      ${v.title ? `<div class="ta__head ${TONE[v.state] || (s0.change_pct > 0 ? 'pos' : s0.change_pct < 0 ? 'neg' : 'neu')}"><b>${esc(v.title)}</b></div>` : ''}
      ${v.chips && v.chips.length ? `<div class="ta__chips">${v.chips.map((c) => `<span class="ta__chip ${c.tone || ''}"><small>${esc(c.label)}</small><b class="num">${esc(c.value)}</b></span>`).join('')}</div>` : ''}
      ${v.lines && v.lines.length ? `<ul class="ta__lines">${v.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      <p class="ta__news">${evs.length ? tx('Новостей за отрезок: {n}', { n: evs.length }) + (vds.length ? ' · ' + tx('оценок Мани: {n}', { n: vds.length }) : '') : tx('Новостей за этот отрезок в журнале нет (журнал хранит последние недели).')}</p>
      ${evs.length ? `<ol class="cd__news cd__news--seg">${evs.slice(0, 6).map((e) => newsHTML(e, d.candles, null, null, true)).join('')}</ol>` : ''}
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

  // выбрать новость: подсветить на графике и раскрыть в ленте; повторное нажатие по раскрытой — свернуть
  function pick(id, fromChart) {
    const was = opened && opened.t === sel && opened.id === id;
    picked = { t: sel, id };
    opened = was && !fromChart ? null : { t: sel, id };
    paintNews();
    if (chart && !fromChart) chart.highlight(id);
    if (opened) loadBrief(sel, id);
    // из графика — без прокрутки страницы вниз; из ленты — строка уже на экране
    const li = $(`#cabNews .cnews[data-ev="${CSS.escape(id)}"]`);
    if (li && !fromChart) { li.parentNode.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); if (document.activeElement !== li) li.focus({ preventScroll: true }); }
  }
  // стрелки, Home и End — между строками ленты
  function onKey(e) {
    const b = e.target.closest && e.target.closest('#cabNews .cnews');
    if (!b || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const all = $$('#cabNews .cnews'); const i = all.indexOf(b);
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    if (all[j]) { e.preventDefault(); all[j].focus(); }
  }

  function onClick(e) {
    if (e.target.closest('.ncard')) {
      if (e.target.closest('[data-cx]')) { closeCard(true); return; }
      const nv = e.target.closest('[data-cnav]'); if (nv) { cardNav(+nv.dataset.cnav); return; }
      const ce = e.target.closest('[data-cev]');
      if (ce && card && ce.dataset.cev !== card.id) { card.id = ce.dataset.cev; selectNews(card.id); paintCard(); loadBrief(sel, card.id); }
      return;
    }
    const chip = e.target.closest('.cchip[data-t]');
    if (chip) {
      const t = chip.dataset.t;
      if (has(t)) remove(t);
      else { add(t, true); sel = t; picked = null; $('#cabQ').value = ''; picker(false); toast(tx('{t} — в терминале', { t })); }
      renderChips(); refresh(); return;
    }
    const row = e.target.closest('[data-sel]');
    if (row) { closeCard(); sel = row.dataset.sel; picked = null; seg = null; if (has(sel)) store.set('watch.sel', sel); renderBody(); loadTech(sel); return; }
    const rm = e.target.closest('[data-rm]'); if (rm) { remove(rm.dataset.rm); refresh(); return; }
    const ad = e.target.closest('[data-add]'); if (ad) { add(ad.dataset.add); sel = ad.dataset.add; preview = null; refresh(); return; }
    if (e.target.closest('[data-segx]')) { seg = null; if (chart) chart.clearSelection(); paintSeg(); return; }
    const sc = e.target.closest('[data-scope]');
    if (sc) {
      scope = sc.dataset.scope === 'all' ? 'all' : 'core'; store.set('watch.scope', scope);
      const d = data[sel]; if (opened && d && !visEv(d.events).some((x) => x.id === opened.id)) opened = null;
      renderBody(); const b = $(`#cabNews [data-scope="${scope}"]`); if (b) b.focus(); return;
    }
    if (e.target.closest('[data-more]')) { moreNews = sel; paintNews(); return; }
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
    closeCard();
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

  /* ---------- главная: разборы акций — как сработали оценки Мани (#homeHits, LKOH · ROSN · GAZP) ---------- */
  (function homeHits() {
    const el = $('#homeHits'); if (!el) return;
    const want = (el.dataset.t || 'GAZP').split(',').filter((t) => window.HMHits.isPublic(t));
    let got = []; let cur = null;
    const paint = () => {
      const d = got.find((x) => x.ticker === cur) || got[0];
      $('#homeHitsTabs').innerHTML = got.map((x) => {
        const s = window.HMHits.summary(x.verdicts, x.candles);
        return `<button type="button" role="tab" class="hits-home__tab" aria-selected="${x === d}" data-t="${esc(x.ticker)}">
          <b>${esc(x.ticker)}</b><small>${esc(x.name)}</small><span class="num ${s.pct >= 50 ? 'pos' : 'neg'}">${s.pct}%</span></button>`;
      }).join('');
      $('#homeHitsBody').innerHTML = hitsHTML(d, true, esc(d.name || d.ticker)).replace('id="cabHits"', '')
        + `<button type="button" class="cbtn" data-home-open="${esc(d.ticker)}">${tx('Открыть {t} в терминале', { t: esc(d.ticker) })} →</button>`;
    };
    el.addEventListener('click', (e) => {
      const tab = e.target.closest('[role=tab]'); if (tab) { cur = tab.dataset.t; paint(); return; }
      const o = e.target.closest('[data-home-open]'); if (o) view(o.dataset.homeOpen);
    });
    fetch(API(`/api/watch?t=${encodeURIComponent(want.join(','))}&days=31`), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((w) => {
        // в том порядке, что в data-t; бумаги, где меньше двух завершённых сигналов, не показываем
        got = want.map((t) => (w.items || []).find((x) => x.ticker === t)).filter((d) => d && window.HMHits.summary(d.verdicts, d.candles).y >= 2);
        if (!got.length) return;
        cur = got[0].ticker; paint(); el.hidden = false;
      })
      .catch(() => { /* режим отчёта без сервера — блок остаётся скрытым */ });
  })();

  window.HMWatch = { has, toggle, open, view, list: () => list.map((x) => x.t), since: (t) => { const s0 = since(t); return s0 ? s0 * 1000 : null; } };
})();
