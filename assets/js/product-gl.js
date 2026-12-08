/* ============================================================
   Honey Money · «О продукте» — 3D-сцена первого экрана.
   Чистый WebGL 1 без библиотек: поле светящихся свечей,
   облако частиц, которое собирается в линию цены, туман глубины.
   Свечи реагируют на курсор, при прокрутке ряды сходятся в одну линию.
   Без WebGL остаётся статичная SVG-заглушка (.hero__fallback).
   ============================================================ */
(function () {
  'use strict';

  var canvas = document.getElementById('heroGl');
  if (!canvas) return;
  var root = document.documentElement;
  var hero = canvas.closest('.hero') || canvas.parentNode;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduce = mqReduce.matches;

  var gl = null;
  try {
    var opts = { antialias: true, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false };
    gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  } catch (e) { gl = null; }
  if (!gl) { root.classList.add('gl-off'); return; }

  var small = Math.min(window.innerWidth, 9999) <= 760;
  var NX = small ? 24 : 40;     // свечей в ряду
  var NZ = small ? 7 : 11;      // рядов в глубину
  var NP = small ? 260 : 720;   // частиц
  var SP = 0.42;                // шаг сетки, мировые единицы
  var Z_FRONT = 2.2;
  var BG = [21 / 255, 21 / 255, 18 / 255];

  /* ---------- шейдеры ---------- */
  var COMMON = [
    'uniform float u_time;',
    'uniform float u_grow;',
    'uniform float u_morph;',
    'uniform vec2 u_dim;',
    'uniform float u_sp;',
    'uniform float u_zf;',
    'uniform vec3 u_ptr;',
    'float hash(float n){ return fract(sin(n) * 43758.5453); }',
    'float series(float x, float z, float t){',
    '  return 1.35 + sin(x * 0.21 + t * 0.35 + z * 0.55) * 0.8',
    '       + sin(x * 0.57 - t * 0.27 + z * 1.1) * 0.35',
    '       + sin(x * 1.6 + t * 0.9 + z * 0.37) * 0.16',
    '       + (x - u_dim.x * 0.5) * 0.03;',
    '}',
    'float worldX(float gx){ return (gx - (u_dim.x - 1.0) * 0.5) * u_sp; }',
    'float worldZ(float gz){ return u_zf - gz * u_sp * 1.9; }',
    'float growAt(float gx){',
    '  float g = clamp(u_grow * 1.7 - gx / u_dim.x * 0.7, 0.0, 1.0);',
    '  return 1.0 - pow(1.0 - g, 3.0);',
    '}',
    'float liftAt(vec2 p){',
    '  vec2 d = p - u_ptr.xy;',
    '  return u_ptr.z * exp(-dot(d, d) * 0.55);',
    '}'
  ].join('\n');

  var VS_CANDLE = [
    'attribute vec3 a_pos;',
    'attribute vec3 a_nrm;',
    'attribute vec4 a_inst;',
    'uniform mat4 u_proj;',
    'uniform mat4 u_view;',
    COMMON,
    'varying vec3 v_col;',
    'varying float v_depth;',
    'void main(){',
    '  float gx = a_inst.x; float gz = a_inst.y; float seed = a_inst.z; float kind = a_inst.w;',
    '  float zz = gz * (1.0 - u_morph);',
    '  float mid = series(gx, zz, u_time);',
    '  float slope = series(gx + 0.5, zz, u_time) - series(gx - 0.5, zz, u_time);',
    '  float dir = sign(slope + (hash(seed) - 0.5) * 0.35 * (1.0 - u_morph) + 0.0001);',
    '  float hw = 0.06 + abs(slope) * 0.7 + hash(seed + 5.3) * 0.14;',
    '  float lo = mid - hw; float hi = mid + hw;',
    '  float bull = step(0.0, dir);',
    '  vec2 xz = vec2(worldX(gx), worldZ(zz));',
    '  float lift = liftAt(xz);',
    '  float y0; float y1; float w;',
    '  if (kind < 0.5) { y0 = lo; y1 = max(hi, lo + 0.04); w = 0.62; }',
    '  else { y0 = lo - 0.12 - hash(seed + 1.7) * 0.35; y1 = hi + 0.1 + hash(seed + 3.1) * 0.35; w = 0.09; }',
    '  float g = growAt(gx);',
    '  float y = (mix(y0, y1, a_pos.y) + lift * 0.9) * g;',
    '  vec3 wp = vec3(xz.x + a_pos.x * w * u_sp, y, xz.y + a_pos.z * w * u_sp);',
    '  vec4 vp = u_view * vec4(wp, 1.0);',
    '  gl_Position = u_proj * vp;',
    '  v_depth = -vp.z;',
    '  vec3 lime = vec3(0.875, 0.973, 0.404);',
    '  vec3 coral = vec3(0.7, 0.38, 0.3);',
    '  vec3 base = mix(coral, lime, bull);',
    '  float front = (1.0 - smoothstep(0.0, 1.5, gz)) * (1.0 - u_morph);',
    '  vec3 L = normalize(vec3(-0.35, 0.9, 0.55));',
    '  float diff = max(dot(a_nrm, L), 0.0);',
    '  float top = step(0.5, a_nrm.y);',
    '  float shade = 0.28 + diff * 0.62 + top * 0.25;',
    '  float back = mix(1.0, 0.55, clamp(gz / u_dim.y, 0.0, 1.0));',
    '  v_col = base * shade * back + base * (lift * 0.9 + front * 0.35);',
    '}'
  ].join('\n');

  var FS_CANDLE = [
    'precision mediump float;',
    'uniform vec3 u_bg;',
    'uniform vec2 u_fog;',
    'varying vec3 v_col;',
    'varying float v_depth;',
    'void main(){',
    '  float f = smoothstep(u_fog.x, u_fog.y, v_depth);',
    '  gl_FragColor = vec4(mix(v_col, u_bg, f), 1.0);',
    '}'
  ].join('\n');

  var VS_GRID = [
    'attribute vec3 a_pos;',
    'uniform mat4 u_proj;',
    'uniform mat4 u_view;',
    'varying float v_depth;',
    'void main(){',
    '  vec4 vp = u_view * vec4(a_pos, 1.0);',
    '  gl_Position = u_proj * vp;',
    '  v_depth = -vp.z;',
    '}'
  ].join('\n');

  var FS_GRID = [
    'precision mediump float;',
    'uniform vec2 u_fog;',
    'uniform float u_alpha;',
    'varying float v_depth;',
    'void main(){',
    '  float f = 1.0 - smoothstep(u_fog.x * 0.6, u_fog.y, v_depth);',
    '  gl_FragColor = vec4(0.98, 0.97, 0.95, u_alpha * f);',
    '}'
  ].join('\n');

  var VS_PTS = [
    'attribute vec3 a_cloud;',
    'attribute vec4 a_rnd;',  // x: позиция на линии (в индексах свечей), y: задержка, z: размер, w: фаза
    'uniform mat4 u_proj;',
    'uniform mat4 u_view;',
    'uniform float u_form;',
    'uniform float u_px;',
    COMMON,
    'varying float v_a;',
    'varying float v_line;',
    'void main(){',
    '  float m = clamp((u_form - a_rnd.y) / 0.45, 0.0, 1.0);',
    '  m = m * m * (3.0 - 2.0 * m);',
    '  float ph = a_rnd.w;',
    '  vec3 cloud = a_cloud + vec3(sin(u_time * 0.21 + ph) * 0.35, sin(u_time * 0.17 + ph * 1.3) * 0.3, cos(u_time * 0.19 + ph * 0.7) * 0.35);',
    '  float gx = a_rnd.x;',
    '  float g = growAt(gx);',
    '  float tx = worldX(gx);',
    '  float tz = u_zf + u_sp * 1.4;',
    '  float ty = (series(gx, 0.0, u_time) + liftAt(vec2(tx, u_zf)) * 0.9) * g + 0.9;',
    '  vec3 p = mix(cloud, vec3(tx, ty, tz), m);',
    '  vec4 vp = u_view * vec4(p, 1.0);',
    '  gl_Position = u_proj * vp;',
    '  float d = max(-vp.z, 0.5);',
    '  float tw = 0.75 + 0.25 * sin(u_time * 2.0 + ph * 5.0);',
    '  gl_PointSize = clamp(a_rnd.z * mix(1.0, 0.8, m) * u_px / d, 1.0, 48.0);',
    '  v_a = (0.35 + 0.65 * m) * tw * (1.0 - smoothstep(10.0, 24.0, d));',
    '  v_line = m;',
    '}'
  ].join('\n');

  var FS_PTS = [
    'precision mediump float;',
    'varying float v_a;',
    'varying float v_line;',
    'void main(){',
    '  vec2 c = gl_PointCoord - 0.5;',
    '  float r = length(c);',
    '  float a = smoothstep(0.5, 0.0, r);',
    '  a = a * a;',
    '  vec3 col = mix(vec3(0.93, 0.91, 0.88), vec3(0.875, 0.973, 0.404), 0.35 + 0.65 * v_line);',
    '  gl_FragColor = vec4(col * a * v_a, 1.0);',
    '}'
  ].join('\n');

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('shader: ' + log);
    }
    return s;
  }
  function program(vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    var info = { p: p, a: {}, u: {} };
    var na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (var i = 0; i < na; i++) { var a = gl.getActiveAttrib(p, i); info.a[a.name] = gl.getAttribLocation(p, a.name); }
    var nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var j = 0; j < nu; j++) { var u = gl.getActiveUniform(p, j); info.u[u.name] = gl.getUniformLocation(p, u.name); }
    return info;
  }

  /* ---------- геометрия ---------- */
  // куб: x,z ∈ [-0.5, 0.5], y ∈ [0, 1]; 6 граней × 2 треугольника
  var FACES = [
    // нормаль, 4 угла (против часовой снаружи)
    [[0, 0, 1], [[-.5, 0, .5], [.5, 0, .5], [.5, 1, .5], [-.5, 1, .5]]],
    [[0, 0, -1], [[.5, 0, -.5], [-.5, 0, -.5], [-.5, 1, -.5], [.5, 1, -.5]]],
    [[1, 0, 0], [[.5, 0, .5], [.5, 0, -.5], [.5, 1, -.5], [.5, 1, .5]]],
    [[-1, 0, 0], [[-.5, 0, -.5], [-.5, 0, .5], [-.5, 1, .5], [-.5, 1, -.5]]],
    [[0, 1, 0], [[-.5, 1, .5], [.5, 1, .5], [.5, 1, -.5], [-.5, 1, -.5]]],
    [[0, -1, 0], [[-.5, 0, -.5], [.5, 0, -.5], [.5, 0, .5], [-.5, 0, .5]]]
  ];
  var TRI = [0, 1, 2, 0, 2, 3];

  function buildCandles() {
    var stride = 10;
    var count = NX * NZ * 2 * 36;
    var data = new Float32Array(count * stride);
    var k = 0;
    for (var gz = 0; gz < NZ; gz++) {
      for (var gx = 0; gx < NX; gx++) {
        var seed = gx * 17.13 + gz * 91.7 + 3.0;
        for (var kind = 0; kind < 2; kind++) {
          for (var f = 0; f < 6; f++) {
            var n = FACES[f][0], q = FACES[f][1];
            for (var t = 0; t < 6; t++) {
              var v = q[TRI[t]];
              data[k++] = v[0]; data[k++] = v[1]; data[k++] = v[2];
              data[k++] = n[0]; data[k++] = n[1]; data[k++] = n[2];
              data[k++] = gx; data[k++] = gz; data[k++] = seed; data[k++] = kind;
            }
          }
        }
      }
    }
    return { data: data, count: count };
  }

  function buildGrid() {
    var pts = [];
    var x0 = -(NX - 1) * 0.5 * SP - SP, x1 = -x0;
    var zFar = Z_FRONT - (NZ + 2) * SP * 1.9, zNear = Z_FRONT + SP * 4;
    for (var gz = -2; gz <= NZ + 1; gz++) {
      var z = Z_FRONT - gz * SP * 1.9;
      pts.push(x0, 0, z, x1, 0, z);
    }
    for (var gx = 0; gx <= NX; gx += 2) {
      var x = (gx - (NX - 1) * 0.5 - 0.5) * SP;
      pts.push(x, 0, zNear, x, 0, zFar);
    }
    return { data: new Float32Array(pts), count: pts.length / 3 };
  }

  function rnd(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function buildPoints() {
    var r = rnd(7);
    var cloud = new Float32Array(NP * 3);
    var meta = new Float32Array(NP * 4);
    var halfX = (NX - 1) * 0.5 * SP;
    for (var i = 0; i < NP; i++) {
      cloud[i * 3] = (r() * 2 - 1) * halfX * 1.1;
      cloud[i * 3 + 1] = 0.6 + r() * 4.2;
      cloud[i * 3 + 2] = Z_FRONT + 1.5 - r() * (NZ * SP * 1.9 + 3);
      var onLine = r() < 0.72;
      meta[i * 4] = r() * (NX - 1);
      meta[i * 4 + 1] = onLine ? 0.1 + (meta[i * 4] / NX) * 0.6 + r() * 0.15 : 99.0;
      meta[i * 4 + 2] = onLine ? 0.13 + r() * 0.08 : 0.04 + r() * 0.07;
      meta[i * 4 + 3] = r() * 6.2831;
    }
    return { cloud: cloud, meta: meta };
  }

  /* ---------- матрицы ---------- */
  function perspective(out, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect; out[5] = f;
    out[10] = (far + near) * nf; out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  var cam = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1], eye: [0, 0, 0] };
  function lookAt(out, eye, target) {
    var f = norm(sub(target, eye));
    var r = norm(cross(f, [0, 1, 0]));
    var u = cross(r, f);
    cam.r = r; cam.u = u; cam.f = f; cam.eye = eye;
    out[0] = r[0]; out[1] = u[0]; out[2] = -f[0]; out[3] = 0;
    out[4] = r[1]; out[5] = u[1]; out[6] = -f[1]; out[7] = 0;
    out[8] = r[2]; out[9] = u[2]; out[10] = -f[2]; out[11] = 0;
    out[12] = -dot(r, eye); out[13] = -dot(u, eye); out[14] = dot(f, eye); out[15] = 1;
    return out;
  }

  /* ---------- инициализация GL ---------- */
  var P, G, Q, bufC, bufG, bufPC, bufPM, candles, grid, pts;
  function init() {
    P = program(VS_CANDLE, FS_CANDLE);
    G = program(VS_GRID, FS_GRID);
    Q = program(VS_PTS, FS_PTS);
    candles = buildCandles();
    grid = buildGrid();
    pts = buildPoints();
    bufC = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufC); gl.bufferData(gl.ARRAY_BUFFER, candles.data, gl.STATIC_DRAW);
    bufG = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufG); gl.bufferData(gl.ARRAY_BUFFER, grid.data, gl.STATIC_DRAW);
    bufPC = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufPC); gl.bufferData(gl.ARRAY_BUFFER, pts.cloud, gl.STATIC_DRAW);
    bufPM = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufPM); gl.bufferData(gl.ARRAY_BUFFER, pts.meta, gl.STATIC_DRAW);
    gl.clearColor(BG[0], BG[1], BG[2], 1);
  }

  try { init(); } catch (err) {
    root.classList.add('gl-off');
    if (window.console) console.warn('[product-gl]', err.message);
    return;
  }

  /* ---------- состояние ---------- */
  var proj = new Float32Array(16), view = new Float32Array(16);
  var FOV = 38 * Math.PI / 180;
  var dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
  var W = 1, H = 1;
  var time = 14, grow = reduce ? 1 : 0, form = reduce ? 2 : 0;
  var ptr = { x: 0, y: 0, tx: 0, ty: 0, on: 0, ton: 0, wx: 0, wz: 0 };
  var scrollP = 0;
  var visible = true, running = false, raf = 0, last = 0, lost = false;
  var slowFrames = 0, frames = 0;

  function resize() {
    var w = canvas.clientWidth || hero.clientWidth || window.innerWidth;
    var h = canvas.clientHeight || hero.clientHeight || window.innerHeight;
    W = Math.max(1, Math.round(w * dpr));
    H = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H);
    if (!running) draw();
  }

  function setAttr(info, name, buf, size, stride, offset) {
    var loc = info.a[name];
    if (loc === undefined || loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
  }
  function disableAll() {
    var n = gl.getParameter(gl.MAX_VERTEX_ATTRIBS);
    for (var i = 0; i < Math.min(n, 8); i++) gl.disableVertexAttribArray(i);
  }
  function common(info, morph) {
    var u = info.u;
    gl.uniformMatrix4fv(u.u_proj, false, proj);
    gl.uniformMatrix4fv(u.u_view, false, view);
    if (u.u_time) gl.uniform1f(u.u_time, time);
    if (u.u_grow) gl.uniform1f(u.u_grow, grow);
    if (u.u_morph) gl.uniform1f(u.u_morph, morph);
    if (u.u_dim) gl.uniform2f(u.u_dim, NX, NZ);
    if (u.u_sp) gl.uniform1f(u.u_sp, SP);
    if (u.u_zf) gl.uniform1f(u.u_zf, Z_FRONT);
    if (u.u_ptr) gl.uniform3f(u.u_ptr, ptr.wx, ptr.wz, ptr.on);
    if (u.u_fog) gl.uniform2f(u.u_fog, small ? 9 : 8.5, small ? 20 : 18);
    if (u.u_bg) gl.uniform3f(u.u_bg, BG[0], BG[1], BG[2]);
  }

  function updateCamera() {
    var aspect = W / H;
    perspective(proj, FOV, aspect, 0.1, 60);
    var narrow = aspect < 1;
    var yaw = -0.38 + Math.sin(time * 0.05) * 0.16 + ptr.x * 0.16 - scrollP * 0.25;
    var pitch = (narrow ? 0.34 : 0.25) + ptr.y * 0.05 + scrollP * 0.2;
    var dist = (narrow ? 12.5 : 11) - scrollP * 1.8;
    var target = [narrow ? 0.6 : -2.8, narrow ? -2.6 : 1.5, -1.0];
    var eye = [
      target[0] + Math.sin(yaw) * Math.cos(pitch) * dist,
      target[1] + Math.sin(pitch) * dist,
      target[2] + Math.cos(yaw) * Math.cos(pitch) * dist
    ];
    lookAt(view, eye, target);
    // луч курсора → пересечение с плоскостью y = 1
    var th = Math.tan(FOV / 2);
    var d = norm([
      cam.f[0] + cam.r[0] * ptr.tx * th * aspect + cam.u[0] * ptr.ty * th,
      cam.f[1] + cam.r[1] * ptr.tx * th * aspect + cam.u[1] * ptr.ty * th,
      cam.f[2] + cam.r[2] * ptr.tx * th * aspect + cam.u[2] * ptr.ty * th
    ]);
    if (d[1] < -0.01) {
      var t = (1.4 - eye[1]) / d[1];
      var wx = eye[0] + d[0] * t, wz = eye[2] + d[2] * t;
      ptr.wx += (wx - ptr.wx) * 0.12;
      ptr.wz += (wz - ptr.wz) * 0.12;
    }
  }

  function draw() {
    if (lost) return;
    updateCamera();
    var morph = smooth(0.04, 0.8, scrollP);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // свечи
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    gl.useProgram(P.p); disableAll();
    common(P, morph);
    var st = 40;
    setAttr(P, 'a_pos', bufC, 3, st, 0);
    setAttr(P, 'a_nrm', bufC, 3, st, 12);
    setAttr(P, 'a_inst', bufC, 4, st, 24);
    gl.drawArrays(gl.TRIANGLES, 0, candles.count);
    gl.disable(gl.CULL_FACE);

    // сетка пола
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.useProgram(G.p); disableAll();
    common(G, morph);
    gl.uniform1f(G.u.u_alpha, 0.07);
    setAttr(G, 'a_pos', bufG, 3, 12, 0);
    gl.drawArrays(gl.LINES, 0, grid.count);

    // частицы (аддитивно)
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(Q.p); disableAll();
    common(Q, morph);
    gl.uniform1f(Q.u.u_form, form);
    gl.uniform1f(Q.u.u_px, H / (2 * Math.tan(FOV / 2)));
    setAttr(Q, 'a_cloud', bufPC, 3, 12, 0);
    setAttr(Q, 'a_rnd', bufPM, 4, 16, 0);
    gl.drawArrays(gl.POINTS, 0, NP);
    gl.depthMask(true); gl.disable(gl.BLEND);

    if (!root.classList.contains('gl-on')) root.classList.add('gl-on');
  }

  function smooth(a, b, x) { var t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

  function frame(now) {
    raf = 0;
    if (!running) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    time += dt;
    if (grow < 1) grow = Math.min(1, grow + dt / 2.6);
    if (form < 2) form = Math.min(2, form + dt / 3.2);
    ptr.x += (ptr.tx - ptr.x) * 0.05;
    ptr.y += (ptr.ty - ptr.y) * 0.05;
    ptr.on += (ptr.ton - ptr.on) * 0.06;
    draw();
    // адаптивное качество: если кадры тяжёлые — понижаем DPR
    frames++;
    if (dt > 0.028) slowFrames++;
    if (frames === 90) {
      if (slowFrames > 45 && dpr > 1) { dpr = 1; resize(); }
      frames = 0; slowFrames = 0;
    }
    raf = requestAnimationFrame(frame);
  }

  function update() {
    var should = visible && !document.hidden && !reduce && !lost;
    if (should && !running) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    else if (!should && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  }

  /* ---------- события ---------- */
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; update(); }, { rootMargin: '80px' }).observe(canvas);
  }
  document.addEventListener('visibilitychange', update);
  var mqChange = function (e) { reduce = e.matches; if (reduce) { grow = 1; form = 2; draw(); } update(); };
  if (mqReduce.addEventListener) mqReduce.addEventListener('change', mqChange); else if (mqReduce.addListener) mqReduce.addListener(mqChange);

  var rT = 0;
  window.addEventListener('resize', function () { clearTimeout(rT); rT = setTimeout(resize, 80); });

  hero.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    var r = canvas.getBoundingClientRect();
    ptr.tx = ((e.clientX - r.left) / r.width) * 2 - 1;
    ptr.ty = -(((e.clientY - r.top) / r.height) * 2 - 1);
    ptr.ton = 1;
  });
  hero.addEventListener('pointerleave', function () { ptr.ton = 0; ptr.tx = 0; ptr.ty = 0; });

  var sT = false;
  window.addEventListener('scroll', function () {
    if (sT) return;
    sT = true;
    requestAnimationFrame(function () {
      sT = false;
      var h = hero.offsetHeight || window.innerHeight;
      scrollP = Math.min(1, Math.max(0, window.scrollY / h));
      if (!running && !reduce && visible) draw();
      if (reduce && visible) draw();
    });
  }, { passive: true });

  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault(); lost = true; root.classList.remove('gl-on'); update();
  });
  canvas.addEventListener('webglcontextrestored', function () {
    try { init(); lost = false; resize(); update(); } catch (err) { root.classList.add('gl-off'); }
  });

  resize();
  draw();
  update();
})();
