/* ============================================================
   Honey Money · навигация
   — клик по «Рынок / Сигналы / Точность / Как устроен» всегда доводит раздел
     до места под шапкой (с поправкой, если раздел вырос по ходу прокрутки);
   — подсвечивает пункт текущего раздела (в шапке и в меню);
   — «Рынок» скрыт, пока блок голубых фишек не показан (режим отчёта без сервера);
   — боковое меню (бургер справа): на всех страницах с общей шапкой —
     ловушка фокуса, Esc и тап по подложке закрывают, прокрутка страницы заперта,
     фокус возвращается на бургер;
   — высота плашки «Не ИИР» → --iir-h (на телефоне текст переносится по-разному).
   ============================================================ */
(function () {
  'use strict';
  const doc = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $$ = (s, c) => Array.from((c || document).querySelectorAll(s));

  /* ---------- плашка «Не ИИР»: шапка встаёт ровно под ней ---------- */
  const iir = document.querySelector('.iir');
  if (iir && getComputedStyle(iir).position === 'fixed' && 'ResizeObserver' in window) {
    new ResizeObserver(() => doc.style.setProperty('--iir-h', Math.round(iir.getBoundingClientRect().height) + 'px')).observe(iir);
  }

  /* ---------- разделы главной ---------- */
  const head = () => { const n = document.querySelector('.nav'); return n ? n.getBoundingClientRect().bottom + 14 : 90; };
  const visible = (el) => el && !el.closest('[hidden]') && el.getClientRects().length > 0;
  const target = (a) => document.getElementById(a.getAttribute('href').slice(1));
  // ссылки на разделы — и в шапке, и в меню; у одного раздела может быть две ссылки
  const links = $$('.nav__links a[href^="#"], .menu a[href^="#"]').filter((a) => a.getAttribute('href').length > 1);

  function go(el) {
    const y = () => Math.max(0, el.getBoundingClientRect().top + scrollY - head());
    scrollTo({ top: y(), behavior: reduce ? 'auto' : 'smooth' });
    // раздел мог сдвинуться (ленивые картинки, появление блоков) — доводим
    let tries = 0;
    const fix = () => {
      const d = Math.abs(y() - scrollY);
      if (d > 6 && tries++ < 3) scrollTo({ top: y(), behavior: reduce ? 'auto' : 'smooth' });
    };
    if ('onscrollend' in window) addEventListener('scrollend', fix, { once: true });
    else setTimeout(fix, 900);
  }

  let cur = null;
  function set(href) {
    if (href === cur) return;
    cur = href;
    links.forEach((l) => {
      const on = l.getAttribute('href') === href;
      l.classList.toggle('on', on);
      if (on) l.setAttribute('aria-current', 'location'); else l.removeAttribute('aria-current');
    });
  }

  if (links.length) {
    links.forEach((a) => a.addEventListener('click', (e) => {
      const el = target(a);
      if (!visible(el)) return;
      e.preventDefault();
      const href = a.getAttribute('href');
      history.replaceState(null, '', href);
      if (a.closest('.menu')) closeMenu();   // сначала отпираем прокрутку, потом едем
      go(el);
      set(href);
    }));

    // «Рынок» — только когда блок рынка на странице
    const mkBox = document.getElementById('market');
    const syncMarket = () => links.forEach((a) => { if (a.getAttribute('href') === '#market') a.hidden = !mkBox || mkBox.hidden; });
    syncMarket();
    if (mkBox) new MutationObserver(syncMarket).observe(mkBox, { attributes: true, attributeFilter: ['hidden'] });

    // подсветка текущего раздела: последний, чей верх прошёл линию под шапкой
    const uniq = [...new Set(links.map((a) => a.getAttribute('href')))];
    let tick = 0;
    function spy() {
      tick = 0;
      if (doc.classList.contains('menu-open')) return;
      const line = head() + innerHeight * 0.18;
      let hit = null;
      for (const href of uniq) {
        const el = document.getElementById(href.slice(1));
        if (!visible(el)) continue;
        // у «Сигналов» и «Рынка» общий раздел — смотрим именно на свой блок
        const top = el.getBoundingClientRect().top;
        const sec = el.closest('section') || el;
        if (top <= line && sec.getBoundingClientRect().bottom > head()) hit = href;
      }
      set(hit);
    }
    addEventListener('scroll', () => { if (!tick) tick = requestAnimationFrame(spy); }, { passive: true });
    addEventListener('resize', spy);
    spy();

    // прямой заход по ссылке #signals / #how — тоже под шапку
    addEventListener('load', () => {
      const a = links.find((l) => l.getAttribute('href') === location.hash);
      if (a && visible(target(a))) setTimeout(() => go(target(a)), 60);
    });
  }

  /* ---------- боковое меню ---------- */
  const menu = document.getElementById('menu');
  const burger = document.querySelector('[aria-controls="menu"]');
  const panel = menu && menu.querySelector('.menu__panel');
  let hideTimer = 0;

  // фокус всегда возвращается на бургер: шапка закреплена, страница от этого не прокручивается
  function closeMenu() {
    if (!menu || menu.hidden || !menu.classList.contains('open')) return;
    menu.classList.remove('open');
    burger.setAttribute('aria-expanded', 'false');
    doc.classList.remove('menu-open');
    doc.style.removeProperty('--menu-sb');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { menu.hidden = true; }, reduce ? 0 : 320);
    if (burger.getClientRects().length) burger.focus({ preventScroll: true });
  }

  function openMenu() {
    clearTimeout(hideTimer);
    // ширина полосы прокрутки — чтобы страница не прыгала, когда прокрутку запираем
    doc.style.setProperty('--menu-sb', Math.max(0, innerWidth - doc.clientWidth) + 'px');
    menu.hidden = false;
    void menu.offsetWidth;                        // кадр со скрытой панелью — иначе нет выезда
    menu.classList.add('open');
    burger.setAttribute('aria-expanded', 'true');
    doc.classList.add('menu-open');
    syncCount();
    const first = menu.querySelector('.menu__nav a.on:not([hidden])') || menu.querySelector('.menu__x');
    if (first) first.focus({ preventScroll: true });
  }

  const focusables = () => $$('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])', panel)
    .filter((el) => !el.hidden && el.getClientRects().length);

  // счётчик терминала: на главной — копия #cabCount, на остальных страницах — из localStorage
  const cabCount = document.getElementById('cabCount');
  function syncCount() {
    if (!menu) return;
    let n = 0;
    if (cabCount) n = cabCount.textContent.trim();
    else { try { const v = JSON.parse(localStorage.getItem('hm.watch') || '[]'); n = Array.isArray(v) ? v.length : 0; } catch (e) { n = 0; } }
    $$('[data-menu-count]', menu).forEach((b) => { b.textContent = n; });
  }

  if (menu && burger && panel) {
    burger.addEventListener('click', () => (menu.classList.contains('open') ? closeMenu() : openMenu()));
    $$('[data-menu-close]', menu).forEach((el) => el.addEventListener('click', () => closeMenu()));
    // ссылки на другие страницы: закрываем меню (возврат «назад» из bfcache покажет страницу без открытого меню)
    $$('a[href]', menu).forEach((a) => {
      if (a.getAttribute('href').charAt(0) !== '#') a.addEventListener('click', () => closeMenu());
    });
    addEventListener('pageshow', (e) => { if (e.persisted) closeMenu(); });
    // «Мой терминал» на главной — открываем терминал той же кнопкой, что и в шапке
    const cabBtn = document.getElementById('cabBtn');
    $$('[data-menu-cab]', menu).forEach((b) => b.addEventListener('click', () => { closeMenu(); if (cabBtn) cabBtn.click(); }));

    // слушаем весь документ: после тапа по пустому месту панели фокус может уйти на body
    document.addEventListener('keydown', (e) => {
      if (!menu.classList.contains('open')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1], at = document.activeElement;
      if (!panel.contains(at)) { e.preventDefault(); (e.shiftKey ? z : a).focus(); }
      else if (e.shiftKey && at === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && at === z) { e.preventDefault(); a.focus(); }
    });
    // меню открыто, а окно расширили до десктопа (бургер спрятан) — закрываем
    addEventListener('resize', () => {
      if (menu.classList.contains('open') && !burger.getClientRects().length) closeMenu();
    });
    if (cabCount) new MutationObserver(syncCount).observe(cabCount, { childList: true, characterData: true, subtree: true });
    addEventListener('hm:watch', syncCount);
    syncCount();
  }
})();
