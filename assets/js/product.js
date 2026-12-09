/* ============================================================
   Honey Money · страница «О продукте»
   Появление при прокрутке, счётчики, наклон карточек, вкладки,
   шаги «как это работает», карусель презентации и лайтбокс.
   Без библиотек; анимируем только transform и opacity.
   ============================================================ */
(function () {
  'use strict';

  var doc = document.documentElement;
  doc.classList.add('js');

  var LANG = (doc.lang || 'ru').slice(0, 2);
  var T = {
    ru: { slide: 'Слайд', of: 'из', open: 'открыть на весь экран', menuOpen: 'Меню', menuClose: 'Закрыть меню' },
    en: { slide: 'Slide', of: 'of', open: 'open full screen', menuOpen: 'Menu', menuClose: 'Close menu' }
  }[LANG === 'en' ? 'en' : 'ru'];

  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduce = mqReduce.matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var hasIO = 'IntersectionObserver' in window;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    initNav();
    initReveal();
    initCounters();
    initTilt();
    initMagnetic();
    initWays();
    initDeck();
    initScroll();
    initLanes();
  });

  /* ---------- шапка ---------- */
  function initNav() {
    var nav = $('#pnav');
    if (!nav) return;
    var btn = $('.pnav__menu', nav);
    var label = btn ? $('.sr-only', btn) : null;
    function set(open) {
      nav.classList.toggle('open', open);
      if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (label) label.textContent = open ? T.menuClose : T.menuOpen;
    }
    if (btn) btn.addEventListener('click', function () { set(!nav.classList.contains('open')); });
    $$('.pnav__links a', nav).forEach(function (a) { a.addEventListener('click', function () { set(false); }); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { set(false); btn.focus(); } });
    document.addEventListener('click', function (e) { if (nav.classList.contains('open') && !nav.contains(e.target)) set(false); });
  }

  /* ---------- появление ---------- */
  function initReveal() {
    var els = $$('[data-reveal]');
    if (!hasIO || reduce) { els.forEach(function (el) { el.classList.add('in'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- счётчики ---------- */
  function initCounters() {
    var els = $$('[data-count]');
    if (!els.length || reduce || !hasIO) return;
    var loc = LANG === 'en' ? 'en-US' : 'ru-RU';
    function fmt(el, v) {
      var dec = +(el.getAttribute('data-dec') || 0);
      var s = new Intl.NumberFormat(loc, { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v);
      return (el.getAttribute('data-prefix') || '') + s + (el.getAttribute('data-suffix') || '');
    }
    els.forEach(function (el) {
      el.setAttribute('data-final', el.textContent);
      el.textContent = fmt(el, 0);
    });
    function run(el) {
      var to = parseFloat(el.getAttribute('data-count'));
      var dur = 1500 + Math.min(900, to * 2);
      var t0 = performance.now();
      function step(now) {
        var t = clamp((now - t0) / dur, 0, 1);
        var e = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
        if (t < 1) { el.textContent = fmt(el, to * e); requestAnimationFrame(step); }
        else el.textContent = el.getAttribute('data-final');
      }
      requestAnimationFrame(step);
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { io.unobserve(e.target); setTimeout(function () { run(e.target); }, 180); }
      });
    }, { threshold: 0.6 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- наклон карточек (только мышь) ---------- */
  function initTilt() {
    if (!finePointer || reduce) return;
    $$('[data-tilt]').forEach(function (el) {
      var raf = 0, px = 0, py = 0, rect = null;
      function apply() {
        raf = 0;
        if (!rect) return;
        var x = (px - rect.left) / rect.width, y = (py - rect.top) / rect.height;
        var max = rect.width > 520 ? 3.5 : 6;
        el.style.transform = 'perspective(900px) rotateX(' + ((0.5 - y) * max).toFixed(2) + 'deg) rotateY(' + ((x - 0.5) * max).toFixed(2) + 'deg) translateZ(0)';
        el.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        el.style.setProperty('--my', (y * 100).toFixed(1) + '%');
      }
      el.addEventListener('pointerenter', function (e) {
        if (e.pointerType !== 'mouse') return;
        rect = el.getBoundingClientRect();
        el.classList.add('tilting');
      });
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        if (!rect) rect = el.getBoundingClientRect();
        px = e.clientX; py = e.clientY;
        if (!raf) raf = requestAnimationFrame(apply);
      });
      el.addEventListener('pointerleave', function () {
        rect = null;
        el.classList.remove('tilting');
        el.style.transform = '';
      });
    });
    window.addEventListener('scroll', function () {
      $$('.tilting').forEach(function (el) { el.classList.remove('tilting'); el.style.transform = ''; });
    }, { passive: true });
  }

  /* ---------- магнитные кнопки ---------- */
  function initMagnetic() {
    if (!finePointer || reduce) return;
    $$('[data-magnetic]').forEach(function (el) {
      var raf = 0, dx = 0, dy = 0;
      function apply() { raf = 0; el.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)'; }
      el.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse') return;
        var r = el.getBoundingClientRect();
        dx = (e.clientX - (r.left + r.width / 2)) * 0.22;
        dy = (e.clientY - (r.top + r.height / 2)) * 0.35;
        if (!raf) raf = requestAnimationFrame(apply);
      });
      el.addEventListener('pointerleave', function () {
        el.style.transition = 'transform .5s cubic-bezier(.22,.8,.2,1)';
        el.style.transform = '';
        setTimeout(function () { el.style.transition = ''; }, 500);
      });
    });
  }

  /* ---------- «Четыре способа» — вкладки ---------- */
  function initWays() {
    var root = $('[data-ways]');
    if (!root) return;
    var tabs = $$('[role="tab"]', root);
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute('aria-controls')); });
    var cur = 0;
    var auto = !reduce;

    function select(i, focus) {
      cur = (i + tabs.length) % tabs.length;
      tabs.forEach(function (t, k) {
        var on = k === cur;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        if (panels[k]) panels[k].hidden = !on;
      });
      if (focus) tabs[cur].focus();
      keepTabInView(tabs[cur]);
    }
    // на телефоне вкладки — горизонтальная лента: активная должна быть видна (страницу по вертикали не двигаем)
    var strip = $('.ways__tabs', root);
    function keepTabInView(t) {
      if (!strip || strip.scrollWidth <= strip.clientWidth + 2) return;
      var sr = strip.getBoundingClientRect(), tr = t.getBoundingClientRect();
      var left = strip.scrollLeft + (tr.left - sr.left) - (sr.width - tr.width) / 2;
      if (strip.scrollTo) strip.scrollTo({ left: left, behavior: reduce ? 'auto' : 'smooth' });
      else strip.scrollLeft = left;
    }
    function stopAuto() { auto = false; root.classList.remove('auto'); }

    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { stopAuto(); select(i); });
      t.addEventListener('keydown', function (e) {
        var k = e.key, n = null;
        if (k === 'ArrowRight' || k === 'ArrowDown') n = cur + 1;
        else if (k === 'ArrowLeft' || k === 'ArrowUp') n = cur - 1;
        else if (k === 'Home') n = 0;
        else if (k === 'End') n = tabs.length - 1;
        if (n !== null) { e.preventDefault(); stopAuto(); select(n, true); }
      });
      // авто-переключение: по окончании анимации полоски активной вкладки
      var bar = $('.ways__bar', t);
      if (bar) bar.addEventListener('animationend', function () {
        if (auto && i === cur) select(cur + 1);
      });
    });
    root.addEventListener('focusin', function (e) { if (e.target.closest('.way')) stopAuto(); });

    if (!auto || !hasIO) return;
    // полоска идёт только когда блок виден и вкладка браузера активна
    var vis = false;
    function sync() { root.classList.toggle('auto', auto && vis && !document.hidden); }
    new IntersectionObserver(function (es) { vis = es[0].isIntersecting; sync(); }, { threshold: 0.35 }).observe(root);
    document.addEventListener('visibilitychange', sync);
    root.style.setProperty('--dur', '7.5s');
    root.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') root.classList.remove('auto'); });
    root.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') sync(); });
  }

  /* ---------- телефон: свайп-ленты (.stats, .flow__list, .aud) ----------
     CSS превращает их в горизонтальные ленты при ширине ≤760px. Здесь — индикатор
     положения под лентой и доступ с клавиатуры (tabindex только пока лента прокручивается). */
  function initLanes() {
    var mq = window.matchMedia('(max-width: 760px)');
    var lanes = $$('.stats, .flow__list, .aud');
    var items = lanes.map(function (lane) {
      var bar = document.createElement('div');
      bar.className = 'lane-bar';
      bar.setAttribute('aria-hidden', 'true');
      var thumb = document.createElement('i');
      bar.appendChild(thumb);
      lane.parentNode.insertBefore(bar, lane.nextSibling);
      var raf = 0;
      function upd() {
        raf = 0;
        var max = lane.scrollWidth - lane.clientWidth;
        var on = mq.matches && max > 4;
        bar.hidden = !on;
        if (on) {
          lane.tabIndex = 0;
          var vis = lane.clientWidth / lane.scrollWidth;
          thumb.style.width = (vis * 100).toFixed(2) + '%';
          var k = clamp(lane.scrollLeft / max, 0, 1);
          thumb.style.transform = 'translateX(' + (k * (1 - vis) / vis * 100).toFixed(2) + '%)';
        } else if (lane.hasAttribute('tabindex')) lane.removeAttribute('tabindex');
      }
      lane.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(upd); }, { passive: true });
      upd();
      return upd;
    });
    function all() { items.forEach(function (f) { f(); }); }
    window.addEventListener('resize', all);
    window.addEventListener('load', all);
    if (mq.addEventListener) mq.addEventListener('change', all);
    else if (mq.addListener) mq.addListener(all);
  }

    /* ---------- прокрутка: шапка, параллакс, шаги ---------- */
  function initScroll() {
    var nav = $('#pnav');
    var heroIn = $('.hero__in');
    var hero = $('.hero');
    var flow = $('[data-flow]');
    var steps = flow ? $$('.flow__s', flow) : [];
    var para = reduce ? [] : $$('[data-parallax]');
    var flowVis = false;
    if (flow && hasIO) new IntersectionObserver(function (es) { flowVis = es[0].isIntersecting; if (flowVis) tick(); }, { rootMargin: '100px' }).observe(flow);
    else flowVis = true;

    var pending = false;
    function tick() {
      pending = false;
      var y = window.scrollY, vh = window.innerHeight;
      if (nav) nav.classList.toggle('scrolled', y > 40);

      if (!reduce && heroIn && hero) {
        var hh = hero.offsetHeight;
        if (y < hh) {
          var k = y / hh;
          heroIn.style.transform = 'translate3d(0,' + (y * 0.28).toFixed(1) + 'px,0)';
          heroIn.style.opacity = (1 - k * 1.3).toFixed(3);
        }
      }

      para.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) return;
        var f = parseFloat(el.getAttribute('data-parallax')) || 0;
        var c = r.top + r.height / 2 - vh / 2;
        el.style.transform = 'translate3d(0,' + (c * f).toFixed(1) + 'px,0)';
      });

      if (flow && flowVis && !reduce) {
        var fr = flow.getBoundingClientRect();
        var denom = Math.max(vh * 0.45, fr.height - vh * 0.1);
        var p = clamp((vh * 0.82 - fr.top) / denom, 0, 1);
        flow.style.setProperty('--p', p.toFixed(4));
        var n = steps.length - 1;
        steps.forEach(function (s, i) { s.classList.toggle('on', p > 0.001 && p >= i / n - 0.02); });
      }
    }
    if (reduce) steps.forEach(function (s) { s.classList.add('on'); });
    window.addEventListener('scroll', function () { if (!pending) { pending = true; requestAnimationFrame(tick); } }, { passive: true });
    window.addEventListener('resize', function () { if (!pending) { pending = true; requestAnimationFrame(tick); } });
    tick();
  }

  /* ---------- карусель презентации + лайтбокс ---------- */
  function initDeck() {
    var deck = $('[data-deck]');
    if (!deck) return;
    var stage = $('.deck__stage', deck);
    var items = $$('.deck__item', deck);
    var N = items.length;
    if (!N) return;
    var curEl = $('[data-deck-cur]', deck);
    var prog = $('[data-deck-prog]', deck);
    var cur = 0;

    function imgOf(i) { return $('img', items[i]); }
    function srcOf(i) { var im = imgOf(i); return im.getAttribute('data-src') || im.getAttribute('src'); }
    function load(i) {
      if (i < 0 || i >= N) return;
      var im = imgOf(i);
      var ds = im.getAttribute('data-src');
      if (ds && !im.getAttribute('src')) {
        im.addEventListener('load', function () { im.classList.add('ok'); }, { once: true });
        im.src = ds;
      } else if (im.complete && im.naturalWidth) im.classList.add('ok');
    }
    function pad(n) { return (n < 10 ? '0' : '') + n; }

    function layout() {
      var small = window.innerWidth <= 760;
      items.forEach(function (it, i) {
        var o = i - cur, a = Math.abs(o), s = o < 0 ? -1 : 1;
        var btn = $('.deck__btn', it);
        if (a > 4) {
          it.style.opacity = '0';
          it.style.visibility = 'hidden';
          it.style.transform = 'translate3d(' + (s * 160) + '%,0,-900px)';
        } else {
          var x = a === 0 ? 0 : s * (1 - Math.pow(0.62, a)) * (small ? 150 : 165);
          var z = -a * (small ? 160 : 230);
          var ry = a === 0 ? 0 : -s * (28 + a * 4);
          it.style.visibility = '';
          it.style.opacity = String([1, 0.6, 0.32, 0.14, 0.05][a]);
          it.style.transform = 'translate3d(' + x.toFixed(2) + '%,0,' + z + 'px) rotateY(' + ry + 'deg)';
        }
        it.style.zIndex = String(50 - a);
        it.classList.toggle('is-cur', a === 0);
        btn.tabIndex = a === 0 ? 0 : -1;
        if (a <= 2) load(i);
      });
      if (curEl) curEl.textContent = pad(cur + 1);
      if (prog) prog.style.transform = 'scaleX(' + ((cur + 1) / N) + ')';
    }
    function go(i) { cur = clamp(i, 0, N - 1); layout(); }

    $('[data-deck-prev]', deck).addEventListener('click', function () { go(cur - 1); });
    $('[data-deck-next]', deck).addEventListener('click', function () { go(cur + 1); });
    var full = $('[data-deck-open]', deck);
    if (full) full.addEventListener('click', function () { openLb(cur); });

    var moved = false, sx = 0, sy = 0, down = false;
    items.forEach(function (it, i) {
      $('.deck__btn', it).addEventListener('click', function (e) {
        if (moved) { e.preventDefault(); return; }
        if (i === cur) openLb(i); else go(i);
      });
    });
    stage.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); keepFocus(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); keepFocus(); }
      else if ((e.key === 'Enter' || e.key === ' ') && e.target === stage) { e.preventDefault(); openLb(cur); }
    });
    function keepFocus() {
      if (stage.contains(document.activeElement) && document.activeElement !== stage) $('.deck__btn', items[cur]).focus({ preventScroll: true });
    }
    stage.addEventListener('pointerdown', function (e) { down = true; moved = false; sx = e.clientX; sy = e.clientY; });
    stage.addEventListener('pointermove', function (e) {
      if (!down) return;
      if (Math.abs(e.clientX - sx) > 10 && Math.abs(e.clientX - sx) > Math.abs(e.clientY - sy)) moved = true;
    });
    window.addEventListener('pointerup', function (e) {
      if (!down) return;
      down = false;
      var dx = e.clientX - sx;
      if (moved && Math.abs(dx) > 40) go(cur + (dx < 0 ? 1 : -1));
      setTimeout(function () { moved = false; }, 0);
    });
    stage.addEventListener('dragstart', function (e) { e.preventDefault(); });

    // загружаем ближайшие слайды, только когда карусель близко к экрану
    if (hasIO) {
      var started = false;
      new IntersectionObserver(function (es, obs) {
        if (es[0].isIntersecting && !started) { started = true; obs.disconnect(); layout(); }
      }, { rootMargin: '400px' }).observe(stage);
      // раскладка без загрузки картинок
      items.forEach(function (it, i) {
        var o = i - cur, a = Math.abs(o);
        if (a > 4) { it.style.opacity = '0'; it.style.visibility = 'hidden'; }
      });
      layoutNoLoad();
    } else layout();

    function layoutNoLoad() {
      var keep = load;
      load = function () {};
      layout();
      load = keep;
    }
    window.addEventListener('resize', function () { layoutNoLoad(); });

    /* лайтбокс */
    var lb = $('#lb');
    var lbImg = $('#lbImg');
    var lbCount = $('#lbCount');
    var lbi = 0;
    var lastFocus = null;
    function preload(i) { if (i >= 0 && i < N) { var im = new Image(); im.decoding = 'async'; im.src = srcOf(i); } }
    function showLb(i) {
      lbi = clamp(i, 0, N - 1);
      var src = srcOf(lbi);
      var alt = imgOf(lbi).getAttribute('alt') || '';
      if (lbImg.getAttribute('src') !== src) {
        lbImg.classList.add('swap');
        var pre = new Image();
        pre.onload = pre.onerror = function () {
          if (lbi !== i) return;
          lbImg.src = src; lbImg.alt = alt;
          requestAnimationFrame(function () { lbImg.classList.remove('swap'); });
        };
        pre.src = src;
      }
      lbCount.textContent = (lbi + 1) + ' / ' + N;
      preload(lbi + 1); preload(lbi - 1);
      go(lbi);
    }
    function openLb(i) {
      if (!lb || typeof lb.showModal !== 'function') { window.open(srcOf(i), '_blank', 'noopener'); return; }
      lastFocus = document.activeElement;
      lbImg.removeAttribute('src');
      showLb(i);
      lb.showModal();
      document.body.style.overflow = 'hidden';
    }
    if (!lb) return;
    lb.addEventListener('close', function () {
      document.body.style.overflow = '';
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    });
    $('[data-lb-close]', lb).addEventListener('click', function () { lb.close(); });
    $('[data-lb-prev]', lb).addEventListener('click', function () { showLb(lbi - 1); });
    $('[data-lb-next]', lb).addEventListener('click', function () { showLb(lbi + 1); });
    lb.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); showLb(lbi + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); showLb(lbi - 1); }
    });
    var lsx = 0, lsy = 0, ldown = false, swiped = false;
    lb.addEventListener('click', function (e) { if (e.target === lb && !swiped) lb.close(); });
    lb.addEventListener('pointerdown', function (e) { ldown = true; swiped = false; lsx = e.clientX; lsy = e.clientY; });
    lb.addEventListener('pointerup', function (e) {
      if (!ldown) return;
      ldown = false;
      var dx = e.clientX - lsx, dy = e.clientY - lsy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { swiped = true; showLb(lbi + (dx < 0 ? 1 : -1)); }
      setTimeout(function () { swiped = false; }, 0);
    });
  }
})();
