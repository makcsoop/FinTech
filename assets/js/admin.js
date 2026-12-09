/* /admin/ — статистика «как сработали оценки Мани» по всем бумагам агента.
   Данные — тот же /api/watch, что у терминала; расчёт — assets/js/hits.js. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pct = (c) => (c == null || !isFinite(c) ? '—' : `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
  const tone = (c) => (c == null ? 'neu' : c > 0.05 ? 'pos' : c < -0.05 ? 'neg' : 'neu');
  const when = (ts) => new Date(ts * 1000).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));

  let rows = []; let sortK = 'y'; let sortDir = -1; const open = new Set();

  async function load() {
    const days = +$('#admDays').value;
    $('#admStatus').textContent = 'Загружаю…';
    try {
      const first = await get('/api/watch?t=GAZP&days=1');
      const uni = (first.universe || []).map((u) => u.ticker);
      const out = [];
      for (let i = 0; i < uni.length; i += 20) {
        const w = await get(`/api/watch?t=${encodeURIComponent(uni.slice(i, i + 20).join(','))}&days=${days}`);
        for (const d of w.items || []) {
          const s = window.HMHits.summary(d.verdicts, d.candles);
          out.push({ ticker: d.ticker, name: d.name, y: s.y, x: s.x, pct: s.pct, strat: s.strat, hold: s.hold,
            edge: s.strat != null && s.hold != null ? s.strat - s.hold : null, sig: s.rows.slice(-10).reverse() });
        }
        $('#admStatus').textContent = `Загружаю… ${Math.min(i + 20, uni.length)} из ${uni.length}`;
      }
      rows = out;
      $('#admStatus').textContent = `Обновлено ${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })} · бумаг: ${rows.length}`;
      paint();
    } catch (e) {
      $('#admStatus').textContent = 'Не удалось загрузить данные — сервер недоступен.';
    }
  }

  function paint() {
    const ok = rows.filter((r) => r.y >= 2);
    const X = ok.reduce((a, r) => a + r.x, 0); const Y = ok.reduce((a, r) => a + r.y, 0);
    const better = ok.filter((r) => r.edge != null && r.edge > 0).length;
    $('#admTotal').innerHTML = `
      <div><small>Бумаг с итогом (≥ 2 сигналов)</small><b>${ok.length} из ${rows.length}</b></div>
      <div><small>Направление угадано, всего</small><b>${Y ? `${X} из ${Y} · ${Math.round(X / Y * 100)}%` : '—'}</b></div>
      <div><small>Сигналы лучше «купить и держать»</small><b>${ok.length ? `${better} из ${ok.length}` : '—'}</b></div>`;
    const v = (r) => (r[sortK] == null ? -Infinity : r[sortK]);
    const list = rows.slice().sort((a, b) => (sortK === 'ticker' ? a.ticker.localeCompare(b.ticker) * -sortDir : (v(a) - v(b)) * sortDir));
    document.querySelectorAll('.adm__t th[data-k]').forEach((th) => { if (th.dataset.k === sortK) th.setAttribute('aria-sort', sortDir > 0 ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort'); });
    $('#admRows').innerHTML = list.map((r) => {
      const pub = window.HMHits.isPublic(r.ticker);
      const main = `<tr class="row" data-t="${esc(r.ticker)}">
        <td><b>${esc(r.ticker)}</b><small>${esc(r.name)}</small></td>
        <td class="r">${r.y}</td>
        <td class="r ${r.pct == null ? 'neu' : r.pct >= 50 ? 'pos' : 'neg'}">${r.pct == null ? '—' : `${r.x} из ${r.y} · ${r.pct}%`}</td>
        <td class="r ${tone(r.strat)}">${pct(r.strat)}</td>
        <td class="r ${tone(r.hold)}">${pct(r.hold)}</td>
        <td class="r ${tone(r.edge)}">${pct(r.edge)}</td>
        <td>${pub ? '<span class="adm__pub">публично</span>' : ''}</td></tr>`;
      const det = open.has(r.ticker) ? `<tr class="det"><td colspan="7">${r.sig.length ? `<ol class="adm__sig">${r.sig.map((s) => `<li>
        <time>${esc(when(s.at))}</time>
        <span class="${s.s > 0 ? 'pos' : 'neg'}">${s.s > 0 ? 'позитив' : 'негатив'} ${s.s > 0 ? '+' : '−'}${Math.abs(s.s).toFixed(2).replace('.', ',')}</span>
        <span class="${tone(s.ch)}">${pct(s.ch)} ${s.early ? 'за час' : 'за сутки'}</span>
        <span>${s.early || s.hit == null ? '…' : s.hit ? '✓' : '✗'}</span></li>`).join('')}</ol>` : 'Сигналов с явным знаком за период нет.'}</td></tr>` : '';
      return main + det;
    }).join('');
  }

  $('#admRows').addEventListener('click', (e) => {
    const tr = e.target.closest('tr.row'); if (!tr) return;
    const t = tr.dataset.t; if (open.has(t)) open.delete(t); else open.add(t); paint();
  });
  document.querySelector('.adm__t thead').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-k]'); if (!th) return;
    if (sortK === th.dataset.k) sortDir = -sortDir; else { sortK = th.dataset.k; sortDir = -1; }
    paint();
  });
  $('#admReload').addEventListener('click', load);
  $('#admDays').addEventListener('change', load);
  load();
})();
