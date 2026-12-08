/* Аналитика: Google Tag Manager (внутри — GA4) и Яндекс Метрика — только с согласия посетителя.

   Номера счётчиков сюда не вписываются: tools/seo_build.py ставит их атрибутами тега
   <script src="…/analytics.js" data-gtm="GTM-…" data-ym="123…" data-host="…">, беря из seo.config.json.
   Пустой атрибут — счётчик выключен.

   Правила, как на startoken.ru:
   • только на боевом домене (data-host) — локальные заходы и превью в статистику не попадают;
   • GTM подключается ОТЛОЖЕННО, после load и паузы: из России googletagmanager.com часто
     недоступен, и повисший запрос держал бы событие load и заставку с Мани;
   • Метрика — после load, без задержки (её домен в России доступен всегда).

   Отличие от startoken.ru: счётчики ставятся только после «Принять» в баннере (152-ФЗ: cookie-
   идентификаторы аналитики — персональные данные, а Google — трансграничная передача).
   Выбор хранится в localStorage hm.consent; ссылка с data-consent-reset открывает баннер снова.
   Скрипт без зависимостей и без инлайна — проходит CSP script-src 'self'. */
(() => {
  'use strict';
  const me = document.currentScript;
  const cfg = {
    gtm: (me && me.dataset.gtm) || '',
    ym: (me && me.dataset.ym) || '',
    host: (me && me.dataset.host) || '',
  };
  // версия текста согласия: поменяли состав счётчиков или Политику — подняли версию, баннер покажется снова
  const VERSION = '2026-12-07';
  const KEY = 'hm.consent';
  const en = (document.documentElement.lang || '').startsWith('en');
  const base = document.documentElement.dataset.base || (me ? me.getAttribute('src').replace(/assets\/js\/analytics\.js.*$/, '') : '');

  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      return v && v.v === VERSION ? v.c : null;
    } catch (e) { return null; }
  };
  const write = (c) => {
    try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, c, at: new Date().toISOString() })); } catch (e) { /* приватный режим */ }
  };

  const onHost = () => {
    if (!cfg.host) return false;
    try { return new RegExp(cfg.host).test(location.hostname); } catch (e) { return false; }
  };

  const afterLoad = (fn, delay) => {
    const run = () => setTimeout(() => (window.requestIdleCallback && delay ? requestIdleCallback(fn, { timeout: 2000 }) : fn()), delay || 0);
    document.readyState === 'complete' ? run() : addEventListener('load', run, { once: true });
  };

  const addScript = (src) => {
    const s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  };

  let started = false;
  function start() {
    if (started || !onHost()) return;
    started = true;
    if (/^GTM-[A-Z0-9]+$/.test(cfg.gtm)) {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      afterLoad(() => addScript('https://www.googletagmanager.com/gtm.js?id=' + cfg.gtm), 3000);
    }
    if (/^[1-9]\d*$/.test(cfg.ym)) {
      window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
      window.ym.l = window.ym.l || Date.now();
      // параметры — как в коде, который выдала Метрика для этого счётчика
      window.ym(Number(cfg.ym), 'init', { ssr: true, webvisor: true, clickmap: true, ecommerce: 'dataLayer', referrer: document.referrer, url: location.href, accurateTrackBounce: true, trackLinks: true });
      afterLoad(() => addScript('https://mc.yandex.ru/metrika/tag.js?id=' + cfg.ym), 0);
    }
  }

  /* Цели для отчётов: app.js шлёт события mani:* — переводим их в цели Метрики (analyze, watch, decide, cabinet)
     и события dataLayer (hm_analyze, hm_watch, …) для GA4 в GTM.
     Пока согласия нет, счётчиков нет и цели никуда не уходят. */
  const goal = (name, params) => {
    if (!started) return;
    if (window.ym && cfg.ym) window.ym(Number(cfg.ym), 'reachGoal', name, params);
    if (window.dataLayer) window.dataLayer.push(Object.assign({ event: 'hm_' + name }, params));
  };
  // разбор, который открыл сам человек (silent — автопоказ при загрузке, не считаем)
  addEventListener('mani:answer', (e) => { if (!(e.detail && e.detail.silent)) goal('analyze', { item: e.detail && e.detail.id }); });
  // «Следить» и прочие решения по бумаге
  addEventListener('mani:decide', (e) => { const d = e.detail || {}; goal(d.d === 'watch' ? 'watch' : 'decide', { ticker: d.t }); });
  // открыли терминал
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#cabBtn')) goal('cabinet'); });

  /* ---------- баннер ---------- */
  const T = en ? {
    label: 'Cookie notice',
    text: 'We use cookies for visit statistics (Yandex Metrica, Google Analytics) — only if you agree. Your dashboard and settings stay in your browser.',
    more: 'Details', yes: 'Accept', no: 'Necessary only',
  } : {
    label: 'Уведомление о cookie',
    text: 'Используем cookie для статистики посещений (Яндекс Метрика, Google Analytics) — только с вашего согласия. Терминал и настройки хранятся в вашем браузере.',
    more: 'Подробнее', yes: 'Принять', no: 'Только необходимые',
  };

  let box = null;
  function banner() {
    if (box) { box.hidden = false; return; }
    box = document.createElement('div');
    box.className = 'consent';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', T.label);
    const p = document.createElement('p');
    p.textContent = T.text + ' ';
    const a = document.createElement('a');
    a.href = base + (en ? 'en/privacy/#cookies' : 'privacy/#cookies');
    a.textContent = T.more;
    p.appendChild(a);
    const btns = document.createElement('div');
    btns.className = 'consent__btns';
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'consent__no';
    no.textContent = T.no;
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.textContent = T.yes;
    btns.append(no, yes);
    box.append(p, btns);
    document.body.appendChild(box);
    no.addEventListener('click', () => {
      const was = read();
      write('necessary');
      box.hidden = true;
      // отозвали согласие — счётчики уже в памяти страницы, выгрузить их можно только перезагрузкой
      if (was === 'all' && started) location.reload();
    });
    yes.addEventListener('click', () => { write('all'); box.hidden = true; start(); });
  }

  document.addEventListener('click', (e) => {
    const r = e.target.closest && e.target.closest('[data-consent-reset]');
    if (!r) return;
    e.preventDefault();
    banner();
  });

  const choice = read();
  if (choice === 'all') start();
  else if (choice == null) {
    document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', banner, { once: true }) : banner();
  }

  window.HMConsent = { get: read, open: banner };
})();
