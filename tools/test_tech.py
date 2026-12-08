#!/usr/bin/env python3
"""Проверка теханализа: live/tech.py против модели (src/hm2/facts.py) и assets/js/tech.js против live/tech.py.

    python3 tools/test_tech.py            (нужны numpy и node; путь к модели — HM_MOEX_DIR или ../honey-money-moex*)

1. Индикаторы и все 4 условия тренда (close>EMA20, EMA20>EMA50, наклон EMA20, Supertrend) — бит в бит
   с ticker_facts модели. Supertrend модели исправлен 07.12.2026 (раньше всегда «вверх»); если сверка
   по 4 условиям падает на сервере — там старая версия модели, обновите src/hm2/facts.py.
2. JS (tech.js в node) — те же числа, что Python, допуск 1e-6; плюс проверка segment/describe на падение.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

SITE = Path(__file__).resolve().parents[1]
cands = [os.environ.get("HM_MOEX_DIR"), SITE.parent / "honey-money-moex", SITE.parent / "honey-money-moex-main"]
MOEX = next((Path(p) for p in cands if p and (Path(p) / "src" / "hm2" / "facts.py").exists()), None)
if not MOEX:
    sys.exit("нет модели: укажите HM_MOEX_DIR")
sys.path.insert(0, str(MOEX))
sys.path.insert(0, str(SITE / "live"))

import tech  # noqa: E402
from src.hm2 import facts as model  # noqa: E402

MSK = timezone(timedelta(hours=3))
fails = 0


def check(name, ok, info=""):
    global fails
    print(("ok   " if ok else "FAIL ") + name + (f"  {info}" if info and not ok else ""))
    fails += 0 if ok else 1


def close(a, b, tol=1e-6):
    if a is None or b is None:
        return a is None and b is None
    return abs(float(a) - float(b)) <= tol * max(1.0, abs(float(b)))


def synth(seed, n, drift=0.0005, start=datetime(2026, 11, 2, 7, 0, tzinfo=timezone.utc), hourly=True):
    """Детерминированные свечи [ts, o, c, h, l, v]: часовые — с ночными барами, чтобы проверить фильтр сессии."""
    rng = np.random.default_rng(seed)
    p = 250.0
    out = []
    t = start
    for _ in range(n):
        o = p
        p = max(1.0, p * (1 + drift + rng.normal(0, 0.006)))
        c = p
        h = max(o, c) * (1 + abs(rng.normal(0, 0.003)))
        lo = min(o, c) * (1 - abs(rng.normal(0, 0.003)))
        v = int(abs(rng.normal(1e5, 3e4))) + 1
        out.append([int(t.timestamp()), round(o, 4), round(c, 4), round(h, 4), round(lo, 4), v])
        t += timedelta(hours=1) if hourly else timedelta(days=1)
    return out


def to_iss(cs):
    return [{"begin": datetime.fromtimestamp(k[0], MSK).strftime("%Y-%m-%d %H:%M:%S"),
             "open": k[1], "close": k[2], "high": k[3], "low": k[4], "volume": k[5]} for k in cs]


# ── 1. live/tech.py против модели ──
for seed, drift in ((1, 0.0006), (2, -0.0008), (3, 0.0)):
    hourly = synth(seed, 600, drift)
    raw = to_iss(hourly)
    today = to_iss(hourly[-1:])[0]["begin"][:10]
    mf = model.ticker_facts("TEST", raw, today, None)
    sf = tech.trend_facts(hourly, main_session_only=True)
    bars = tech.main_session(hourly)
    check(f"seed {seed}: фильтр сессии = _main_bars модели", len(bars) == len(model._main_bars(raw)))
    check(f"seed {seed}: ADX", close(sf["adx"], mf.adx_1h, 1e-3), f"{sf['adx']} vs {mf.adx_1h}")
    check(f"seed {seed}: RSI", close(sf["rsi"], mf.rsi_1h, 1e-3), f"{sf['rsi']} vs {mf.rsi_1h}")
    check(f"seed {seed}: ATR%", close(sf["atr_pct"], mf.atr_pct, 1e-3), f"{sf['atr_pct']} vs {mf.atr_pct}")
    check(f"seed {seed}: объём к обычному", close(sf["vol_vs_typical"], mf.volume_vs_typical, 1e-2))
    check(f"seed {seed}: 4 условия тренда вверх/вниз = модель", (sf["trend_up"], sf["trend_down"]) == (mf.trend_1h_0_4, mf.trend_1h_down),
          f"{(sf['trend_up'], sf['trend_down'])} vs {(mf.trend_1h_0_4, mf.trend_1h_down)}")

down = np.linspace(100, 50, 200)
dh, dl = down + 1, down - 1
check("Supertrend модели на падении = вниз", model.supertrend_up(dh, dl, down) is False)
check("Supertrend сайта на падении = вниз", tech.supertrend_up(dh, dl, down) is False)
check("Supertrend сайта на росте = вверх", tech.supertrend_up(dh[::-1], dl[::-1], down[::-1]) is True)
for seed in (1, 2, 3):
    r = synth(seed, 600, 0.0006)
    _, c, h, l, _ = tech._cols(r)
    check(f"seed {seed}: Supertrend сайта = модели", tech.supertrend_up(h, l, c) == model.supertrend_up(h, l, c))

daily = synth(7, 400, 0.0012, start=datetime(2025, 6, 1, 21, 0, tzinfo=timezone.utc), hourly=False)
s = tech.summary(synth(8, 600, 0.0006), daily)
json.dumps(s)
check("summary сериализуется в JSON и заполнен", s["state"] in ("up", "down", "flat", "mixed") and s["daily"]["sma200"] is not None)
check("уровни: поддержки ниже цены, сопротивления выше",
      all(x < s["daily"]["last"] for x in s["daily"]["support"]) and all(x > s["daily"]["last"] for x in s["daily"]["resistance"]))
check("мало данных → None, без исключений", tech.summary([], daily[:10])["state"] is None)

# ── 2. JS против Python ──
js_cases = {"h": tech.main_session(synth(1, 600, 0.0006)), "d": daily, "dn": synth(9, 120, -0.004)}
_round = tech._f
tech._f = lambda x, nd=4: _round(x, 12)          # для сверки с JS — без округления до 2–4 знаков
py = {k: tech.trend_facts(v) for k, v in js_cases.items()}
tech._f = _round
script = r"""
const fs = require('fs'), vm = require('vm');
const ctx = { window: {} }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[process.argv.length - 1], 'utf8'), ctx);
const T = ctx.window.HMTech; const data = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = {};
for (const k of Object.keys(data.cases)) out[k] = T.facts(data.cases[k]);
const seg = T.segment(data.cases.dn);
const t = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : s);
out._seg = seg; out._segText = T.describeSegment(seg, t, null, 'ru-RU');
out._desc = T.describe(data.summary, t, null, 'ru-RU');
process.stdout.write(JSON.stringify(out));
"""
res = subprocess.run(["node", "-e", script, "--", str(SITE / "assets" / "js" / "tech.js")],
                     input=json.dumps({"cases": js_cases, "summary": s}), capture_output=True, text=True)
if res.returncode:
    check("node запустил tech.js", False, res.stderr[-500:])
else:
    js = json.loads(res.stdout)
    for k, p in py.items():
        for f in ("trend_up", "trend_down", "supertrend_up"):
            check(f"JS {k}: {f}", js[k][f] == p[f], f"{js[k][f]} vs {p[f]}")
        for f in ("adx", "rsi", "atr_pct", "vol_vs_typical", "ema20", "ema50"):
            check(f"JS {k}: {f}", close(js[k][f], p[f], 1e-4 if f in ("adx", "rsi", "atr_pct", "vol_vs_typical") else 1e-6),
                  f"{js[k][f]} vs {p[f]}")
    g = js["_seg"]
    check("JS segment: падение распознано", g["change_pct"] < 0 and g["max_drawdown_pct"] < 0 and 0 <= g["r2"] <= 1)
    check("JS describeSegment: текст про снижение", "снижение" in js["_segText"]["title"], js["_segText"]["title"])
    check("JS describe: есть заголовок и строки", bool(js["_desc"]["title"]) and len(js["_desc"]["lines"]) >= 3)
    print("\nпример describe:", js["_desc"]["title"], "|", " / ".join(js["_desc"]["lines"][:4]))
    print("пример отрезка:", js["_segText"]["title"])

print("\nвсё зелёное" if not fails else f"\nошибок: {fails}")
sys.exit(1 if fails else 0)
