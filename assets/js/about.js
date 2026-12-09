/* ============================================================
   Honey Money · «О нас» — движение и интерактив
   Страница — один маршрут: глобус закреплён на фоне, главы-остановки идут поверх него.
   Появление при прокрутке, счётчики, магнитные кнопки, 3D-карточки, глобус по главам.
   ============================================================ */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js');

  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FINE = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var LANG = (root.getAttribute('lang') || 'ru').slice(0, 2);
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  /* ---------- шапка ---------- */
  var nav = $('#nav');
  var menuBtn = $('.ab-nav__menu');
  function closeMenu() { if (!nav) return; nav.classList.remove('open'); if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false'); }
  if (menuBtn) {
    menuBtn.addEventListener('click', function () {
      var open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menuBtn.focus(); } });
    $$('.ab-nav__links a').forEach(function (a) { a.addEventListener('click', closeMenu); });
    document.addEventListener('click', function (e) { if (nav.classList.contains('open') && !nav.contains(e.target)) closeMenu(); });
  }

  /* ---------- слова заголовков ---------- */
  $$('[data-split]').forEach(function (el) {
    var i = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var parts = n.textContent.split(/(\s+)/), frag = document.createDocumentFragment();
          parts.forEach(function (p) {
            if (!p) return;
            if (/^\s+$/.test(p)) { frag.appendChild(document.createTextNode(p)); return; }
            var w = document.createElement('span'); w.className = 'w';
            var inner = document.createElement('span'); inner.style.setProperty('--wi', i++); inner.textContent = p;
            w.appendChild(inner); frag.appendChild(w);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) walk(n);
      });
    })(el);
  });

  /* ---------- счётчики ---------- */
  function fmt(v, dec) {
    var s = v.toFixed(dec);
    return LANG === 'ru' ? s.replace('.', ',') : s;
  }
  function runCount(el) {
    var to = parseFloat(el.getAttribute('data-count')), dec = +(el.getAttribute('data-dec') || 0);
    var pre = el.getAttribute('data-prefix') || '', suf = el.getAttribute('data-suffix') || '';
    if (REDUCED) { el.textContent = pre + fmt(to, dec) + suf; return; }
    var t0 = performance.now(), dur = 1700;
    (function tick(now) {
      var k = Math.min(1, (now - t0) / dur), e = k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
      el.textContent = pre + fmt(to * e, dec) + suf;
      if (k < 1) requestAnimationFrame(tick);
    })(t0);
  }

  /* ---------- появление при прокрутке ---------- */
  var revealEls = $$('[data-reveal], [data-split]');
  if ('IntersectionObserver' in window && !REDUCED) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        /* в свайп-ленте соседние карточки «подглядывают» сбоку — показываем их вместе с первой */
        var par = en.target.parentNode;
        var group = par && par.hasAttribute && par.hasAttribute('data-rail')
          ? Array.prototype.filter.call(par.children, function (c) { return c.hasAttribute('data-reveal'); })
          : [en.target];
        group.forEach(function (el) {
          el.classList.add('in');
          $$('[data-count]', el).forEach(function (c) { if (!c.dataset.done) { c.dataset.done = '1'; runCount(c); } });
          io.unobserve(el);
        });
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('in'); });
    $$('[data-count]').forEach(runCount);
  }

  /* ---------- свайп-ленты (телефон): точки-индикатор ----------
     [data-rail] на узком экране — горизонтальная лента со scroll-snap (about.css).
     Точки декоративные: показывают, какая карточка сейчас у левого края. */
  $$('[data-rail]').forEach(function (rail) {
    var items = Array.prototype.slice.call(rail.children);
    if (items.length < 2) return;
    var dots = document.createElement('div');
    dots.className = 'rail-dots'; dots.setAttribute('aria-hidden', 'true');
    items.forEach(function () { dots.appendChild(document.createElement('i')); });
    rail.parentNode.insertBefore(dots, rail.nextSibling);
    var marks = dots.children, raf = 0;
    function upd() {
      raf = 0;
      var idx = 0, max = rail.scrollWidth - rail.clientWidth;
      if (max > 4) {
        if (rail.scrollLeft >= max - 4) idx = items.length - 1;
        else {
          var x0 = rail.getBoundingClientRect().left, best = Infinity;
          items.forEach(function (it, i) { var d = Math.abs(it.getBoundingClientRect().left - x0); if (d < best) { best = d; idx = i; } });
        }
      }
      for (var i = 0; i < marks.length; i++) marks[i].classList.toggle('on', i === idx);
    }
    rail.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(upd); }, { passive: true });
    window.addEventListener('resize', function () { if (!raf) raf = requestAnimationFrame(upd); });
    upd();
  });

  /* ---------- магнитные кнопки ---------- */
  if (FINE && !REDUCED) {
    $$('[data-magnetic]').forEach(function (b) {
      var raf = 0, tx = 0, ty = 0;
      b.addEventListener('pointermove', function (e) {
        var r = b.getBoundingClientRect();
        tx = (e.clientX - r.left - r.width / 2) * 0.28;
        ty = (e.clientY - r.top - r.height / 2) * 0.38;
        if (!raf) raf = requestAnimationFrame(function () { raf = 0; b.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0)'; });
      });
      b.addEventListener('pointerleave', function () {
        b.style.transition = 'transform .5s cubic-bezier(.22,.8,.2,1), background .25s, color .25s, box-shadow .3s';
        b.style.transform = '';
        setTimeout(function () { b.style.transition = ''; }, 500);
      });
    });
  }

  /* ---------- 3D-карточки наград ---------- */
  if (FINE && !REDUCED) {
    $$('[data-tilt]').forEach(function (card) {
      var raf = 0, ev = null;
      card.addEventListener('pointermove', function (e) {
        ev = e;
        if (raf) return;
        raf = requestAnimationFrame(function () {
          raf = 0;
          var r = card.getBoundingClientRect();
          var x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
          card.classList.add('is-tilting');
          card.style.setProperty('--ry', ((x - 0.5) * 14).toFixed(2) + 'deg');
          card.style.setProperty('--rx', ((0.5 - y) * 10).toFixed(2) + 'deg');
          card.style.setProperty('--gx', (x * 100).toFixed(1) + '%');
          card.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
          card.style.setProperty('--go', '1');
        });
      });
      card.addEventListener('pointerleave', function () {
        card.classList.remove('is-tilting');
        card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg'); card.style.setProperty('--go', '0');
      });
    });
  }

  /* ---------- один глобус на всю страницу ----------
     Каждая глава (.ch) говорит глобусу, что показать: data-atlas — где он стоит и насколько ярок,
     data-stage — какой этап маршрута подсветить, data-view — куда повернуться.
     Линия маршрута (.trail) заполняется по мере прокрутки до текущей главы. */
  function parseView(el) {
    var v = (el.getAttribute('data-view') || '').split(',').map(parseFloat);
    return v.length === 2 && !isNaN(v[0]) ? v : null;
  }
  var host = $('[data-globe="atlas"]');
  var globe = null;
  if (host && window.HMGlobe) {
    try {
      globe = window.HMGlobe.create($('canvas', host), {
        view: parseView(host), labels: $('.globe__labels', host), fill: 0.37, sway: 0.18,
        density: window.innerWidth < 760 ? 12000 : 18000
      });
    } catch (err) { globe = null; }
  }

  var chapters = $$('.ch');
  var journey = $('.journey'), trail = $('.trail');
  var cur = null, ticking = false;

  function enter(ch) {
    if (ch === cur) return;
    var prev = cur; cur = ch;
    chapters.forEach(function (c) { c.classList.toggle('is-here', c === ch); });
    document.body.setAttribute('data-atlas', ch.getAttribute('data-atlas') || 'hero');
    if (!globe) return;
    var s = +(ch.getAttribute('data-stage') || -1);
    var ps = prev ? +(prev.getAttribute('data-stage') || -1) : -2;
    if (s !== ps) globe.setStage(s, s >= 0);
    var v = parseView(ch);
    if (v && prev) globe.focus(v);
  }

  function onScroll() {
    ticking = false;
    var vh = window.innerHeight, y = vh * 0.5;
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 24);
    var hit = chapters[0];
    for (var i = 0; i < chapters.length; i++) {
      var r = chapters[i].getBoundingClientRect();
      if (r.top <= y) hit = chapters[i]; else break;
    }
    if (hit) enter(hit);
    if (journey && trail) {
      var jr = journey.getBoundingClientRect();
      var p = Math.max(0, Math.min(1, (y - jr.top) / Math.max(1, jr.height)));
      trail.style.setProperty('--tp', p.toFixed(4));
    }
  }
  function tick() { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }
  window.addEventListener('scroll', tick, { passive: true });
  window.addEventListener('resize', tick);
  onScroll();
})();
