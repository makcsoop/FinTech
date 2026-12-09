/* ============================================================
   Honey Money · живой Мани и эффекты
   Заставка, Мани-компаньон, бег по «дорожке», частицы,
   магнитные кнопки, наклон карточек, счётчики.
   Логика демо — в app.js; сюда приходят события mani:* и hm:report.
   ============================================================ */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const body = document.body;
  const { t: tx, plural, base: BASE } = window.HMI18N;
  const IMG = (n) => `${BASE}assets/img/mani/${n}.webp`;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  // позы грузим заранее, чтобы смена не мигала
  ['zen', 'run', 'laptop', 'point', 'arms', 'coffee', 'tablet', 'book', 'coins', 'ruble', 'lying', 'stand', 'walk']
    .forEach((n) => { const i = new Image(); i.src = IMG(n); });

  const report = () => window.HMState && window.HMState.report;

  /* ============================================================
     ЗАСТАВКА: Мани бежит через экран, счётчик до 100%
     ============================================================ */
  const loader = $('#loader');
  let started = false;
  function heroStart() {
    if (started) return; started = true;
    body.classList.add('ready');
    setTimeout(() => { body.classList.add('revealed'); wave(); }, reduced ? 0 : 1300);
  }
  (function runLoader() {
    if (!loader) { heroStart(); return; }
    if (reduced) { loader.remove(); heroStart(); return; }
    body.classList.add('loading');
    const n = $('#loaderN'); const runner = $('.loader__runner');
    const t0 = performance.now(); const DUR = 1500;
    function frame(now) {
      const t = now - t0;
      const ready = !!report() || t > 4000; // отчёт так и не пришёл — не держим заставку
      const p = Math.min(ease(Math.min(1, t / DUR)), ready ? 1 : 0.9);
      n.textContent = Math.round(p * 100);
      const W = loader.clientWidth; const w = runner.offsetWidth;
      runner.style.translate = `${p * (W + w) - w}px 0`;
      if (ready && report()) $('#loaderHint').textContent = tx('{n} новостей прочитано', { n: report().items.length }) + (report().live ? ' · ' + tx('живая лента') : '');
      if (p >= 1) {
        loader.classList.add('out'); body.classList.remove('loading');
        setTimeout(heroStart, 350);
        setTimeout(() => loader.remove(), 1300);
      } else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  })();

  /* ============================================================
     ПЕРВЫЙ ЭКРАН: буквы, волна, медоед следит за курсором, луч света
     ============================================================ */
  const title = $('.hero__title');
  let ci = 0;
  $$('.ln > span', title).forEach((span) => {
    [...span.childNodes].forEach((node) => {
      if (node.nodeType !== 3) return;
      const frag = document.createDocumentFragment();
      node.textContent.split(/(\s+)/).forEach((word) => {
        if (!word) return;
        if (/^\s+$/.test(word)) { frag.append(word); return; }
        const wd = document.createElement('span'); wd.className = 'wd';
        [...word].forEach((ch) => { const c = document.createElement('span'); c.className = 'ch'; c.textContent = ch; c.style.setProperty('--ci', ci++); wd.append(c); });
        frag.append(wd);
      });
      node.replaceWith(frag);
    });
  });
  function wave() {
    if (reduced) return;
    title.classList.remove('wave'); void title.offsetWidth; title.classList.add('wave');
    setTimeout(() => title.classList.remove('wave'), 2200);
  }

  const hero = $('.hero'); const peek = $('.hero__peek');
  const spot = document.createElement('div'); spot.className = 'hero__spot'; hero.prepend(spot);
  if (fine && !reduced) {
    hero.addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      hero.style.setProperty('--my', (e.clientY - r.top) + 'px');
      const p = peek.getBoundingClientRect();
      const dx = e.clientX - (p.left + p.width / 2); const dy = e.clientY - (p.top + p.height / 2);
      peek.style.rotate = clamp(dx / 40, -14, 14) + 'deg';
      peek.style.translate = `${clamp(dx / 60, -8, 8)}px ${clamp(dy / 60, -6, 4)}px`;
    });
    hero.addEventListener('pointerleave', () => { peek.style.rotate = ''; peek.style.translate = ''; });
  }
  peek.addEventListener('click', () => {
    peek.classList.remove('hop'); void peek.offsetWidth; peek.classList.add('hop');
    const r = peek.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height * 0.3, { n: 10, char: '₽' });
    wave();
  });

  /* ============================================================
     МАНИ-КОМПАНЬОН
     ============================================================ */
  const buddy = $('#buddy'); const bImg = $('#buddyImg'); const say = $('#buddySay'); const bBtn = $('#buddyBtn');
  let base = 'zen'; let holdT = 0; let holding = false; let typeT = 0; let sayT = 0;
  let hint = '';                       // подсказка текущего раздела — показывается и в панели Мани
  // на телефоне пузырь закрыл бы текст раздела: реплики разделов только в панели, реакции — коротко
  const narrowMQ = matchMedia('(max-width: 760px)');
  const narrow = () => narrowMQ.matches;

  function pose(name, ms) {
    if (bImg.dataset.p !== name) {
      bImg.src = IMG(name); bImg.dataset.p = name;
      buddy.classList.remove('swap'); void buddy.offsetWidth; buddy.classList.add('swap');
    }
    clearTimeout(holdT);
    if (ms === Infinity) { holding = true; return; }
    if (ms) { holding = true; holdT = setTimeout(() => { holding = false; pose(base); }, ms); } else holding = false;
  }
  function talk(text, ms) {
    clearTimeout(sayT); clearInterval(typeT);
    if (!pan.hidden) return;             // открыта панель — пузырь не нужен
    say.textContent = ''; say.classList.add('on');
    let i = 0;
    if (reduced) say.textContent = text;
    else typeT = setInterval(() => { say.textContent = text.slice(0, ++i); if (i >= text.length) clearInterval(typeT); }, 18);
    sayT = setTimeout(() => say.classList.remove('on'), (ms || 4200) + text.length * 18);
  }
  function hop() { buddy.classList.remove('hop'); void buddy.offsetWidth; buddy.classList.add('hop'); }

  // что Мани говорит в каждом разделе
  const SCENES = {
    demo: { pose: 'stand', line: tx('Выберите новость слева — я разберу её за пару секунд.') },
    trust: { pose: 'book', line: tx('Я не всегда прав. Вот честная статистика слепого теста.') },
    how: { pose: 'laptop', line: tx('Итог считает формула, а не моя фантазия.') },
    foot: { pose: 'ruble', line: tx('Решение — всегда за вами!') },
  };
  const said = {};
  let scene = '';
  function currentScene() {
    const mid = innerHeight * 0.5;
    for (const [key, sel] of [['hero', '.hero'], ['demo', '#demo'], ['runway', '#runway'], ['trust', '#trust'], ['how', '#how'], ['foot', '.foot']]) {
      const el = $(sel); if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.top <= mid && r.bottom > mid) return key;
    }
    return scene;
  }
  function onScene(key) {
    if (key === scene) return; scene = key;
    // на первом экране и на дорожке Мани уже есть — компаньон прячется
    buddy.classList.toggle('on', started && key !== 'hero' && key !== 'runway');
    if (!buddy.classList.contains('on')) closePan(true);
    const s = SCENES[key]; hint = s ? s.line : ''; if (!s) return;
    base = s.pose;
    if (narrow()) { if (!holding) pose(base); buddy.classList.toggle('nudge', !said[key]); said[key] = said[key] || Date.now(); return; }
    if (!holding) pose(base);
    // реплика раздела не перебивает реакцию на действие пользователя
    if (!holding && (!said[key] || Date.now() - said[key] > 30000)) { said[key] = Date.now(); setTimeout(() => { if (scene === key && !holding) talk(s.line); }, 500); }
  }

  // факт из отчёта — подсказка в панели, когда раздел без своей реплики
  let factI = 0;
  function facts() {
    const R = report(); if (!R) return [tx('Я ещё читаю отчёт…')];
    const sig = R.items.filter((it) => it.strength === 'signal').length;
    return [
      R.live
        ? tx('Агент новостей разобрал {n} {papers} из {all}.', { n: R.items.length, papers: plural(R.items.length, ['бумагу', 'бумаги', 'бумаг'], ['stock', 'stocks']), all: R.live.universe.length })
        : tx('Я разобрал {n} новостей из отчёта. Сильных сигналов — {sig}, остальное в основном шум.', { n: R.items.length, sig }),
      ...(R.live ? [R.live.llm.enabled ? tx('Оценку даёт агент новостей Honey Money.') : tx('Ключа LLM нет — агент новостей не запускался, у бумаг «нет данных».'),
        ...(R.live.market && R.live.market.narrative ? [R.live.market.narrative] : [])] : []),
      ...R.brief.map((b) => `${b.value} — ${b.text.split(/[:.]/)[0]}.`),
      tx('Каждое число в объяснении — из текста сообщения или помечено как вычисленное.'),
      tx('Я не совершаю сделок. Рекомендация отделена от исполнения.'),
    ];
  }
  bBtn.addEventListener('click', () => { if (panOpen()) closePan(); else openPan(); });

  /* ---------- панель Мани: быстрые действия трейдера ----------
     Поповер у Мани на десктопе, нижний лист (bottom sheet) на телефоне.
     Найти бумагу → терминал (HMWatch.view) или, без сервера, разбор из отчёта (hm:open);
     «Мой терминал»; «Свежий сигнал» → разбор; справка «Как читать оценку». */
  const pan = document.createElement('div');
  pan.className = 'bpan'; pan.id = 'buddyPan'; pan.hidden = true;
  pan.setAttribute('role', 'dialog'); pan.setAttribute('aria-labelledby', 'buddyPanT');
  pan.innerHTML = `
    <div class="bpan__head"><b id="buddyPanT">${tx('Мани · быстрые действия')}</b>
      <button type="button" class="bpan__x" data-b="close" aria-label="${tx('Закрыть')}">×</button></div>
    <p class="bpan__hint" id="buddyHint"></p>
    <div class="bpan__find">
      <label class="bpan__lbl" for="buddyQ">${tx('Найти бумагу')}</label>
      <input id="buddyQ" type="search" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go"
        placeholder="${tx('Тикер или компания, например SBER')}" role="combobox" aria-autocomplete="list" aria-controls="buddyList" aria-expanded="false">
      <ul class="bpan__list" id="buddyList" role="listbox" aria-label="${tx('Найденные бумаги')}" hidden></ul>
    </div>
    <button type="button" class="bpan__act" data-b="cab" hidden><i aria-hidden="true">★</i><span>${tx('Мой терминал')}</span><b class="num" id="buddyCnt">0</b></button>
    <button type="button" class="bpan__act bpan__sig" data-b="sig" hidden></button>
    <button type="button" class="bpan__act" data-b="hits" hidden><i aria-hidden="true">✓</i><span>${tx('Как сработали оценки Мани')}</span><b class="num" id="buddyHits"></b></button>
    <details class="bpan__help"><summary>${tx('Как читать оценку Мани')}</summary>
      <ul>
        <li>${tx('Оценка — от −1 до +1: знак — куда новость, скорее всего, толкнёт цену, модуль — насколько сильно. Около нуля — шум.')}</li>
        <li>${tx('Уверенность — от 0 до 1: насколько Мани уверен в выводе. Ниже 0,45 — повод перепроверить.')}</li>
        <li>${tx('Каждое число в разборе взято из текста сообщения или помечено как вычисленное.')}</li>
        <li>${tx('Это не инвестиционная рекомендация: Мани не торгует, решение — за вами.')}</li>
      </ul></details>`;
  const scrim = document.createElement('div'); scrim.className = 'bpan-scrim'; scrim.hidden = true;
  buddy.after(scrim, pan);
  bBtn.setAttribute('aria-haspopup', 'dialog'); bBtn.setAttribute('aria-expanded', 'false'); bBtn.setAttribute('aria-controls', 'buddyPan');
  const bq = $('#buddyQ'); const blist = $('#buddyList');
  const panOpen = () => !pan.hidden;

  // каталог для поиска: все акции Мосбиржи с сервера (как в терминале) или бумаги отчёта
  const API = (p) => {
    const m = /[?&]api=([^&]+)/.exec(location.search);
    const root = m ? decodeURIComponent(m[1]).replace(/\/$/, '') : '';
    return root + p + (window.HMI18N.lang === 'en' ? (p.includes('?') ? '&' : '?') + 'lang=en' : '');
  };
  let catalog = null; let catTried = false;
  function loadCatalog() {
    if (catTried || location.protocol === 'file:') return; catTried = true;
    fetch(API('/api/watch?days=1&catalog=1'), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
      .then((w) => { if (w && w.catalog && w.catalog.length) { catalog = w.catalog; if (panOpen() && bq.value.trim()) suggest(); } })
      .catch(() => { /* нет сервера — ищем по отчёту */ });
  }
  const tickOf = (it) => {
    if (it.ticker) return it.ticker;
    const m = /акции\s+([A-Z]{3,6})/.exec(it.target || '') || /([A-Z]{3,6})\s+shares|shares\s+([A-Z]{3,6})/.exec(it.target || '');
    return m ? m[1] || m[2] : null;
  };
  const shortName = (s) => { const p = String(s || '').split(/["“”«»]/).map((x) => x.trim()).filter(Boolean); return p.length > 1 ? p[p.length - 1] : String(s || ''); };
  const live = () => { const R = report(); return !!(R && R.live); };
  // с сервером бумага открывается в терминале; без него — разбор новости из отчёта
  function pool() {
    if (catalog && window.HMWatch) return catalog.map((u) => ({ t: u.ticker, name: u.name }));
    const R = report(); if (!R) return [];
    const seen = new Set();
    return R.items.filter((it) => { const k = tickOf(it) || it.issuer; if (seen.has(k)) return false; seen.add(k); return true; })
      .map((it) => ({ t: tickOf(it), name: shortName(it.issuer), id: it.id }));
  }
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
  let hits = []; let act = -1;
  function suggest() {
    const q = norm(bq.value.trim());
    if (!q) { hits = []; act = -1; blist.hidden = true; bq.setAttribute('aria-expanded', 'false'); bq.removeAttribute('aria-activedescendant'); return; }
    const rank = (u) => { const t = norm(u.t); const n = norm(u.name);
      return t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.split(/[\s«»"-]+/).some((w) => w.startsWith(q)) ? 3 : t.includes(q) || n.includes(q) ? 4 : 9; };
    hits = pool().map((u) => [rank(u), u]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || String(a[1].t || a[1].name).localeCompare(String(b[1].t || b[1].name))).slice(0, 7).map(([, u]) => u);
    act = hits.length ? 0 : -1;
    blist.innerHTML = hits.length
      ? hits.map((u, i) => `<li role="option" id="buddyOpt${i}" data-i="${i}" aria-selected="${i === act}"><b>${esc(u.t || '—')}</b><span>${esc(u.name)}</span></li>`).join('')
      : `<li class="bpan__none" role="presentation">${tx('Ничего не нашёл. Попробуйте тикер, например GAZP.')}</li>`;
    blist.hidden = false; bq.setAttribute('aria-expanded', 'true');
    paintAct();
  }
  function paintAct() {
    [...blist.querySelectorAll('[role="option"]')].forEach((li, i) => li.setAttribute('aria-selected', String(i === act)));
    if (act >= 0) { bq.setAttribute('aria-activedescendant', 'buddyOpt' + act); const li = $('#buddyOpt' + act); if (li) li.scrollIntoView({ block: 'nearest' }); }
    else bq.removeAttribute('aria-activedescendant');
  }
  function choose(u) {
    if (!u) return;
    closePan(true);
    if (u.id) window.dispatchEvent(new CustomEvent('hm:open', { detail: { id: u.id } }));
    else if (u.t && window.HMWatch) window.HMWatch.view(u.t);
  }
  bq.addEventListener('input', suggest);
  bq.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); act = (act + 1) % hits.length; paintAct(); }
    else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); act = (act - 1 + hits.length) % hits.length; paintAct(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const q = bq.value.trim().toUpperCase();
      // точный тикер, которого нет в подсказках, — всё равно пробуем открыть в терминале
      if (act >= 0) choose(hits[act]);
      else if (catalog && window.HMWatch && /^[A-Z0-9]{1,8}$/.test(q)) choose({ t: q });
    } else if (e.key === 'Escape' && bq.value) { e.preventDefault(); e.stopPropagation(); bq.value = ''; suggest(); }
  });
  blist.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) choose(hits[+li.dataset.i]); });

  // самый свежий сильный сигнал: в живой ленте — последний разбор с направлением, в отчёте — самый сильный
  function freshSignal() {
    const R = report(); if (!R) return null;
    const xs = R.items.filter((it) => it.score != null && it.strength && it.strength !== 'none');
    if (!xs.length) return null;
    const power = (it) => Math.abs(it.score) * (it.confidence || 0.5);
    xs.sort((a, b) => (R.live ? (b.analyzed_ts || 0) - (a.analyzed_ts || 0) : 0) || (b.strength === 'signal') - (a.strength === 'signal') || power(b) - power(a));
    return xs[0];
  }
  const num = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toLocaleString(window.HMI18N.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  function paintPan() {
    const R = report();
    const facts0 = facts();
    $('#buddyHint').textContent = hint || facts0[factI % facts0.length];
    const cab = pan.querySelector('[data-b="cab"]');
    cab.hidden = !window.HMWatch;
    if (window.HMWatch) $('#buddyCnt').textContent = window.HMWatch.list().length;
    const sig = pan.querySelector('[data-b="sig"]'); const it = freshSignal();
    sig.hidden = !it;
    if (it) {
      const tone = it.verdict && it.verdict.tone === 'neg' ? 'neg' : it.verdict && it.verdict.tone === 'pos' ? 'pos' : 'neu';
      sig.dataset.id = it.id;
      sig.innerHTML = `<i aria-hidden="true">⚡</i><span><small>${R && R.live ? tx('Свежий сигнал') : tx('Самый сильный сигнал отчёта')}</small>`
        + `<em>${esc(tickOf(it) || shortName(it.issuer))} · ${esc(String(it.title || it.kind || '').slice(0, 70))}</em></span><b class="num ${tone}">${num(it.score)}</b>`;
      sig.setAttribute('aria-label', tx('Открыть разбор: {x}, оценка {s}', { x: tickOf(it) || shortName(it.issuer), s: num(it.score) }));
    }
    // разборы акций (#homeHits) — когда блок на главной загрузился; справа — лучший процент угаданных
    const hb = pan.querySelector('[data-b="hits"]'); const hh = $('#homeHits');
    hb.hidden = !hh || hh.hidden;
    if (!hb.hidden) {
      const best = [...hh.querySelectorAll('.hits-home__tab')].map((t) => ({ t: t.dataset.t, p: parseInt(t.querySelector('span').textContent, 10) || 0 })).sort((a, b) => b.p - a.p)[0];
      $('#buddyHits').textContent = best ? `${best.t} ${best.p}%` : '';
    }
    // без сервера и без отчёта искать негде
    pan.querySelector('.bpan__find').hidden = !(catalog || (R && R.items.length) || (window.HMWatch && location.protocol !== 'file:'));
  }
  let lastFocus = null;
  function openPan() {
    loadCatalog(); paintPan();
    lastFocus = document.activeElement;
    pan.hidden = false; scrim.hidden = false; bBtn.setAttribute('aria-expanded', 'true');
    buddy.classList.add('open'); say.classList.remove('on'); buddy.classList.remove('nudge');
    hop(); pose('point', Infinity);
    // на телефоне не вызываем клавиатуру сразу — фокус на заголовок панели
    requestAnimationFrame(() => (narrow() ? pan.querySelector('.bpan__x') : bq).focus({ preventScroll: true }));
  }
  function closePan(silent) {
    if (!panOpen()) return;
    pan.hidden = true; scrim.hidden = true; bBtn.setAttribute('aria-expanded', 'false');
    buddy.classList.remove('open'); bq.value = ''; suggest(); factI++;
    pose(base);
    if (!silent && lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }
  pan.addEventListener('click', (e) => {
    const b = e.target.closest('[data-b]'); if (!b) return;
    if (b.dataset.b === 'close') closePan();
    else if (b.dataset.b === 'cab') { closePan(true); window.HMWatch.open(); }
    else if (b.dataset.b === 'hits') { closePan(true); const h = $('#homeHits'); if (h) { h.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); const t0 = h.querySelector('[aria-selected="true"]'); if (t0) t0.focus({ preventScroll: true }); } }
    else if (b.dataset.b === 'sig') { const id = b.dataset.id; closePan(true); window.dispatchEvent(new CustomEvent('hm:open', { detail: { id } })); }
  });
  scrim.addEventListener('click', () => closePan());
  document.addEventListener('pointerdown', (e) => { if (panOpen() && !pan.contains(e.target) && !bBtn.contains(e.target) && e.target !== scrim) closePan(true); }, true);
  document.addEventListener('keydown', (e) => {
    if (!panOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); closePan(); return; }
    if (e.key !== 'Tab') return;
    // фокус остаётся внутри панели
    const f = [...pan.querySelectorAll('button, input, summary, [tabindex="0"]')].filter((x) => !x.closest('[hidden]') && x.getClientRects().length);
    if (!f.length) return;
    const first = f[0]; const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  addEventListener('hm:watch', () => { if (panOpen() && window.HMWatch) $('#buddyCnt').textContent = window.HMWatch.list().length; });
  addEventListener('hm:report', () => { if (panOpen()) paintPan(); });

  // реакции на демо
  const demoVisible = () => { const r = $('#demo').getBoundingClientRect(); return r.top < innerHeight * 0.7 && r.bottom > innerHeight * 0.3; };
  addEventListener('mani:thinking', (e) => {
    bits();
    if (e.detail.silent || !demoVisible()) return;
    pose('laptop', Infinity); if (narrow()) return;
    talk(tx('Читаю: {x}…', { x: e.detail.issuer }), 1200);
  });
  addEventListener('mani:answer', (e) => {
    const d = e.detail;
    countIn($$('.meter b'), 1100);
    reactVerdict(d);
    if (d.silent || !demoVisible()) { if (holding && bImg.dataset.p === 'laptop') pose(base); return; }
    pose(d.img, 5000); hop();
    if (narrow()) { talk(`${d.word}!`, 1200); return; }
    const line = d.line.split(/(?<=\.)\s/).slice(0, 2).join(' ');
    talk(`${d.word}! ${line}`, 3800);
  });
  addEventListener('mani:news', (e) => {
    const R = report(); const it = R && R.byId[e.detail.id];
    if (!it || holding) return;
    pose('peek', 4000); hop();
    if (narrow()) return;                // на телефоне об обновлении скажет тост
    talk(e.detail.n > 1 ? tx('Обновил оценки: {n} бумаги. Первая — {x}.', { n: e.detail.n, x: it.issuer }) : tx('Новое по {x}!', { x: it.issuer }), 3200);
  });
  addEventListener('mani:decide', (e) => {
    const d = e.detail.d;
    if (d === 'watch') {
      const btn = $('#cabBtn') || $('.decide');
      pose('coins', 3500); hop(); if (!narrow()) talk(tx('Слежу вместе с вами. График и новости по {t} — в терминале.', { t: e.detail.t }), 2800);
      if (btn) { const r = btn.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, { n: 18, char: '★' }); }
    } else if (d === 'unwatch') { pose('lying', 3500); if (!narrow()) talk(tx('Больше не следим. Вернуть можно в любой момент.'), 2400); }
  });

  /* ============================================================
     ПРОКРУТКА: прогресс, дорожка с бегущим Мани, бег компаньона
     ============================================================ */
  const prog = $('#progress');
  const runway = $('#runway'); const runner = $('#runner');
  const rowA = $('.runway__row--a span'); const rowB = $('.runway__row--b span');
  let lastY = scrollY; let dir = 1; let moveT = 0; let runT = 0; let ticking = false;

  function onScroll() {
    ticking = false;
    const y = scrollY; const dy = y - lastY; lastY = y;
    const max = document.documentElement.scrollHeight - innerHeight;
    prog.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
    if (dy) dir = dy > 0 ? 1 : -1;

    const r = runway.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight) {
      const p = (innerHeight - r.top) / (innerHeight + r.height);
      rowA.style.transform = `translateX(${-p * 30}%)`;
      rowB.style.transform = `translateX(${p * 30 - 30}%)`;
      const W = runway.clientWidth; const w = runner.offsetWidth;
      const x = p * (W + w * 1.6) - w * 1.3;
      const bob = -Math.abs(Math.sin(y / 34)) * 18;
      const lean = clamp(Math.abs(dy) * 0.25, 0, 9);
      runner.style.transform = `translate(${x}px, ${bob}px) scaleX(${dir}) rotate(${lean}deg)`;
      runner.classList.add('moving'); clearTimeout(moveT);
      moveT = setTimeout(() => runner.classList.remove('moving'), 180);
    }

    onScene(currentScene());
    // быстро листают — компаньон бежит следом
    if (!holding && Math.abs(dy) > 30 && buddy.classList.contains('on')) {
      if (bImg.dataset.p !== 'run') pose('run');
      buddy.style.setProperty('--dir', dir);
      clearTimeout(runT); runT = setTimeout(() => { buddy.style.setProperty('--dir', 1); if (!holding) pose(base); }, 400);
    }
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  addEventListener('resize', onScroll);
  const sceneWatch = setInterval(() => { if (started) { clearInterval(sceneWatch); scene = ''; onScroll(); } }, 200);

  /* ============================================================
     ЧАСТИЦЫ
     ============================================================ */
  const layer = $('#fxLayer');
  function burst(x, y, o) {
    if (reduced) return;
    const n = o.n || 14;
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i');
      s.className = 'coin' + (o.cls ? ' ' + o.cls : '');
      s.textContent = o.char || '₽';
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3;
      const d = 70 + Math.random() * 150;
      s.style.left = x + 'px'; s.style.top = y + 'px';
      s.style.setProperty('--dx', (Math.cos(a) * d).toFixed(0) + 'px');
      s.style.setProperty('--dy', (Math.sin(a) * d).toFixed(0) + 'px');
      s.style.setProperty('--r', (Math.random() * 720 - 360).toFixed(0) + 'deg');
      s.style.setProperty('--s', (0.7 + Math.random() * 0.6).toFixed(2));
      s.style.animationDelay = (Math.random() * 90).toFixed(0) + 'ms';
      layer.append(s);
      setTimeout(() => s.remove(), 1600);
    }
  }
  function reactVerdict(d) {
    const v = $('.verdict'); const m = $('.verdict__mani'); if (!v || !m || reduced) return;
    setTimeout(() => {
      const r = m.getBoundingClientRect(); const x = r.left + r.width * 0.55; const y = r.top + r.height * 0.25;
      if (r.bottom < 0 || r.top > innerHeight) return;
      if (d.key === 'pos') burst(x, y, { n: 16, char: '₽' });
      else if (d.key === 'pos weak') burst(x, y, { n: 7, char: '+' });
      else if (d.key.startsWith('neg')) {
        v.classList.remove('shake'); void v.offsetWidth; v.classList.add('shake');
        burst(x, y, { n: d.key === 'neg' ? 10 : 5, char: '!', cls: 'neg' });
      } else zzz(r);
    }, 450);
  }
  function zzz(r) {
    for (let i = 0; i < 3; i++) {
      const z = document.createElement('i'); z.className = 'zz'; z.textContent = 'z';
      z.style.left = (r.left + r.width * 0.7) + 'px'; z.style.top = (r.top + r.height * 0.2) + 'px';
      z.style.animationDelay = (i * 280) + 'ms'; z.style.fontSize = (16 + i * 6) + 'px';
      layer.append(z); setTimeout(() => z.remove(), 2200);
    }
  }
  // пока Мани думает — над ноутбуком летят цифры
  function bits() {
    const scan = $('.scan'); if (!scan || reduced) return;
    const CH = '₽%+−0123456789';
    for (let i = 0; i < 12; i++) {
      const b = document.createElement('i'); b.className = 'bit';
      b.textContent = CH[Math.floor(Math.random() * CH.length)];
      b.style.left = (38 + Math.random() * 24) + '%';
      b.style.setProperty('--dx', ((Math.random() - 0.5) * 160).toFixed(0) + 'px');
      b.style.animationDelay = (i * 90) + 'ms';
      scan.append(b); setTimeout(() => b.remove(), 2000);
    }
  }

  /* ============================================================
     СЧЁТЧИКИ: числа «набегают» от нуля
     ============================================================ */
  function countIn(els, dur) {
    els.forEach((el) => {
      const src = el.dataset.v || el.textContent; el.dataset.v = src;
      if (reduced) { el.textContent = src; return; }
      const parts = src.split(/(\d+(?:,\d+)?)/);
      const t0 = performance.now();
      (function f(now) {
        const p = Math.min(1, (now - t0) / dur); const e = 1 - Math.pow(1 - p, 4);
        el.textContent = parts.map((s, i) => {
          if (i % 2 === 0) return s;
          const dec = (s.split(',')[1] || '').length;
          return (parseFloat(s.replace(',', '.')) * e).toFixed(dec).replace('.', ',');
        }).join('');
        if (p < 1) requestAnimationFrame(f);
      })(t0);
    });
  }
  const cio = new IntersectionObserver((en) => en.forEach((e) => {
    if (!e.isIntersecting) return; cio.unobserve(e.target);
    if (e.target.classList.contains('chart')) setTimeout(() => countIn($$('.vb__v', e.target), 900), 1000);
    else countIn([e.target], 1400);
  }), { threshold: 0.4 });
  function watchCounters() { $$('.tile b').forEach((b) => cio.observe(b)); const c = $('.chart'); if (c) cio.observe(c); }
  addEventListener('hm:report', () => requestAnimationFrame(watchCounters));
  if (report()) watchCounters();

  /* ============================================================
     КУРСОР С ПОДПИСЬЮ, МАГНИТНЫЕ КНОПКИ, НАКЛОН КАРТОЧЕК
     ============================================================ */
  if (fine && !reduced) {
    const cur = $('.cursor'); const label = document.createElement('span'); cur.append(label);
    const LABELS = [['.ticket, .case, .tk-i, .chip', tx('открыть')], ['.hero__peek, .buddy__btn', tx('привет')], ['.tabs button', tx('смотреть')], ['[data-tip]', tx('данные')]];
    const MAG = '.cta, .nav__journal, .decide__btns button, .buddy__btn';
    const TILT = '.tile, .case, .verdict, .chart, .op, .meter, .cmp__c';
    let magEl = null; let tiltEl = null;

    document.addEventListener('pointermove', (e) => {
      const t = e.target instanceof Element ? e.target : null; if (!t) return;
      const l = LABELS.find(([sel]) => t.closest(sel));
      cur.classList.toggle('label', !!l); if (l) label.textContent = l[1];

      const m = t.closest(MAG);
      if (magEl && magEl !== m) { magEl.style.translate = ''; magEl = null; }
      if (m) {
        magEl = m; const r = m.getBoundingClientRect();
        m.style.translate = `${((e.clientX - r.left) / r.width - 0.5) * r.width * 0.22}px ${((e.clientY - r.top) / r.height - 0.5) * r.height * 0.35}px`;
      }

      const k = t.closest(TILT);
      if (tiltEl && tiltEl !== k) { tiltEl.style.rotate = ''; tiltEl = null; }
      if (k) {
        tiltEl = k; const r = k.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5; const y = (e.clientY - r.top) / r.height - 0.5;
        const maxA = k.matches('.verdict, .chart') ? 5 : 10;
        const a = Math.hypot(x, y) * maxA;
        k.style.rotate = a > 0.2 ? `${(-y).toFixed(3)} ${x.toFixed(3)} 0 ${a.toFixed(2)}deg` : '';
        k.style.setProperty('--gx', ((x + 0.5) * 100).toFixed(1) + '%');
        k.style.setProperty('--gy', ((y + 0.5) * 100).toFixed(1) + '%');
      }
    }, { passive: true });
    document.addEventListener('pointerleave', () => { if (tiltEl) tiltEl.style.rotate = ''; if (magEl) magEl.style.translate = ''; });

    // клик — лаймовая «волна» из точки нажатия
    document.addEventListener('pointerdown', (e) => {
      const s = document.createElement('i'); s.className = 'ripple';
      s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px';
      layer.append(s); setTimeout(() => s.remove(), 700);
    });
  }
})();
