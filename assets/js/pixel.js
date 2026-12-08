/* ============================================================
   Honey Money · полутоновый Мани (приём из макета дизайнера)
   <canvas class="px-copy" data-src="../assets/img/mani/laptop.webp"
           data-cell="9" data-color="#DFF867" data-flip></canvas>
   Картинка → сетка → круглые точки: чем темнее место (тело медоеда), тем крупнее точка,
   светлая полоса — мелкие точки. Точки живые:
   — при появлении слетаются из россыпи в силуэт;
   — по силуэту бежит медленная «волна дыхания»;
   — курсор расталкивает точки, они пружинят обратно.
   data-echo — «эхо» за чётким рисунком: слой сдвигается от курсора (параллакс).
   prefers-reduced-motion — сразу статичный кадр. Без библиотек.
   ============================================================ */
(function () {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  const TAU = Math.PI * 2;

  function load(src) {
    return new Promise((ok, no) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = no; i.src = src; });
  }

  async function mount(cv) {
    if (cv.__px) return; cv.__px = true;
    let img;
    try { img = await load(cv.dataset.src); } catch (e) { return; }
    const cell = +cv.dataset.cell || 9;
    const color = cv.dataset.color || '#DFF867';
    const flip = cv.hasAttribute('data-flip');
    const echo = cv.hasAttribute('data-echo');
    const ctx = cv.getContext('2d');
    let dots = []; let W = 0; let H = 0; let dpr = 1; let t0 = 0; let raf = 0; let shown = false; let last = 0;
    const mouse = { x: -1e9, y: -1e9, on: false };
    const par = { x: 0, y: 0, tx: 0, ty: 0 };

    function sample() {
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      const cols = Math.max(6, Math.floor(W / cell)); const rows = Math.max(6, Math.floor(H / cell));
      const k = Math.min(cols / img.naturalWidth, rows / img.naturalHeight);
      const iw = Math.max(1, Math.round(img.naturalWidth * k)); const ih = Math.max(1, Math.round(img.naturalHeight * k));
      const off = document.createElement('canvas'); off.width = cols; off.height = rows;
      const o = off.getContext('2d', { willReadFrequently: true });
      o.save();
      if (flip) { o.translate(cols, 0); o.scale(-1, 1); }
      o.drawImage(img, Math.round((cols - iw) / 2), rows - ih, iw, ih);
      o.restore();
      const d = o.getImageData(0, 0, cols, rows).data;
      const sx = W / cols; const sy = H / rows; const s = Math.min(sx, sy);
      dots = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = (y * cols + x) * 4; const a = d[i + 3] / 255;
          if (a < 0.12) continue;
          const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          // тёмное — крупная точка, светлое — мелкая (как в макете)
          const v = a * (0.2 + 0.8 * (1 - lum));
          const hx = (x + 0.5) * sx; const hy = (y + 0.5) * sy;
          const ang = Math.random() * TAU; const far = (0.25 + Math.random() * 0.6) * Math.max(W, H);
          dots.push({
            hx, hy, r: Math.max(0.9, s * 0.5 * Math.sqrt(v) * 1.02),
            x: hx + Math.cos(ang) * far, y: hy + Math.sin(ang) * far, vx: 0, vy: 0,
            d: Math.random() * 0.45 + (1 - y / rows) * 0.35, ph: (x * 0.35 + y * 0.22),
          });
        }
      }
      return true;
    }

    function draw(now) {
      raf = 0;
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      const p = reduce ? 1 : Math.min(1, (now - t0) / 1400);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (echo) {
        par.x += (par.tx - par.x) * 0.08; par.y += (par.ty - par.y) * 0.08;
        ctx.translate(par.x, par.y);
      }
      ctx.fillStyle = color;
      const R = Math.max(70, Math.min(W, H) * 0.22); const R2 = R * R;
      const tt = now / 1000;
      ctx.beginPath();
      for (const c of dots) {
        if (reduce) { ctx.moveTo(c.hx + c.r, c.hy); ctx.arc(c.hx, c.hy, c.r, 0, TAU); continue; }
        const q = Math.max(0, Math.min(1, p * 1.7 - c.d));
        let tx = c.hx; let ty = c.hy;
        if (mouse.on) {
          const dx = c.hx - mouse.x; const dy = c.hy - mouse.y; const r2 = dx * dx + dy * dy;
          if (r2 < R2) { const f = (1 - r2 / R2); const l = Math.sqrt(r2) || 1; tx += dx / l * f * R * 0.45; ty += dy / l * f * R * 0.45; }
        }
        // пружина к цели
        const k = q < 1 ? 26 * q + 4 : 60;
        c.vx += (tx - c.x) * k * dt; c.vy += (ty - c.y) * k * dt;
        c.vx *= Math.pow(0.0009, dt); c.vy *= Math.pow(0.0009, dt);
        c.x += c.vx * dt * 10; c.y += c.vy * dt * 10;
        const breathe = 0.86 + 0.14 * Math.sin(tt * 1.6 - c.ph * 0.5);
        const rr = c.r * breathe * (0.35 + 0.65 * q);
        if (rr < 0.4) continue;
        ctx.moveTo(c.x + rr, c.y); ctx.arc(c.x, c.y, rr, 0, TAU);
      }
      ctx.fill();
      if (shown && !reduce) raf = requestAnimationFrame(draw);
    }
    const kick = () => { if (!raf && shown) { last = 0; raf = requestAnimationFrame(draw); } };

    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (e.isIntersecting && !shown) { shown = true; if (!dots.length) { if (sample()) t0 = performance.now(); } kick(); }
        else if (!e.isIntersecting) { shown = false; }
      }
    }, { rootMargin: '80px' });
    io.observe(cv);
    let rt = 0;
    new ResizeObserver(() => {
      clearTimeout(rt);
      rt = setTimeout(() => { if (sample()) { for (const c of dots) { c.x = c.hx; c.y = c.hy; } t0 = performance.now() - 5000; if (shown) kick(); else draw(performance.now()); } }, 140);
    }).observe(cv);
    if (fine && !reduce) {
      const host = cv.closest('[data-px-host]') || cv.parentElement || cv;
      host.addEventListener('pointermove', (e) => {
        const r = cv.getBoundingClientRect();
        mouse.x = e.clientX - r.left - par.x; mouse.y = e.clientY - r.top - par.y; mouse.on = true;
        if (echo) { par.tx = -((e.clientX - r.left) / r.width - 0.5) * 26; par.ty = -((e.clientY - r.top) / r.height - 0.5) * 18; }
      });
      host.addEventListener('pointerleave', () => { mouse.on = false; par.tx = par.ty = 0; });
    }
  }

  function init() { document.querySelectorAll('canvas.px-copy').forEach(mount); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.HMPixel = { mount };
})();
