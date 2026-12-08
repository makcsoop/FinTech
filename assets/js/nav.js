/* ============================================================
   Honey Money · навигация по разделам главной
   — клик по «Рынок / Сигналы / Точность / Как устроен» всегда доводит раздел
     до места под шапкой (с поправкой, если раздел вырос по ходу прокрутки);
   — подсвечивает пункт текущего раздела;
   — «Рынок» скрыт, пока блок голубых фишек не показан (режим отчёта без сервера).
   ============================================================ */
(function () {
  'use strict';
  const nav = document.querySelector('.nav__links');
  if (!nav) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const links = Array.from(nav.querySelectorAll('a[href^="#"]'));
  const target = (a) => document.getElementById(a.getAttribute('href').slice(1));
  const head = () => { const n = document.querySelector('.nav'); return n ? n.getBoundingClientRect().bottom + 14 : 90; };
  const visible = (el) => el && !el.closest('[hidden]') && el.getClientRects().length > 0;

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

  links.forEach((a) => a.addEventListener('click', (e) => {
    const el = target(a);
    if (!visible(el)) return;
    e.preventDefault();
    history.replaceState(null, '', a.getAttribute('href'));
    go(el);
    set(a);
  }));

  // «Рынок» — только когда блок рынка на странице
  const mk = links.find((a) => a.getAttribute('href') === '#market');
  const mkBox = document.getElementById('market');
  const syncMarket = () => { if (mk) mk.hidden = !mkBox || mkBox.hidden; };
  syncMarket();
  if (mkBox) new MutationObserver(syncMarket).observe(mkBox, { attributes: true, attributeFilter: ['hidden'] });

  // подсветка текущего раздела: последний, чей верх прошёл линию под шапкой
  let cur = null;
  function set(a) { if (a === cur) return; cur = a; links.forEach((l) => l.classList.toggle('on', l === a)); }
  let tick = 0;
  function spy() {
    tick = 0;
    const line = head() + innerHeight * 0.18;
    let hit = null;
    for (const a of links) {
      const el = target(a);
      if (!visible(el)) continue;
      // у «Сигналов» и «Рынка» общий раздел — смотрим именно на свой блок
      const top = el.getBoundingClientRect().top;
      const sec = el.closest('section') || el;
      if (top <= line && sec.getBoundingClientRect().bottom > head()) hit = a;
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
})();
