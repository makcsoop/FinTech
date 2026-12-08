"""Технический анализ для сайта: тренд, сила, уровни — описательные факты, без «купить/продать».

Методика — та же, что у модели (src/hm2/facts.py, ticker_facts): тренд — 4 условия
    close > EMA20 · EMA20 > EMA50 · EMA20 растёт (к бару −3) · Supertrend(10, 3) вверх
и зеркально вниз; ADX14, ATR14 в % цены, RSI14 (сглаживание Уайлдера), объём к среднему за 20 баров.
Индикаторы берём у модели, чтобы цифры сайта и брифинга агентов не расходились.

Одно отличие: Supertrend. В модели supertrend_up() стартует полосы с бара 0, где ATR ещё NaN,
поэтому полосы навсегда остаются NaN и функция всегда возвращает True (проверено на ровном
падении 100 → 50: True). Здесь полосы стартуют с первого бара с готовым ATR — иначе на сайте
четвёртое условие тренда всегда было бы «вверх». Остальные три условия и все индикаторы совпадают
с моделью бит в бит (tools/test_tech.py).

Свечи сайта: [ts_sec, open, close, high, low, volume] (порядок o, c, h, l — как в /api/watch).
Часовые — время МСК, основная сессия 09:00–19:00 (как _main_bars у модели).
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence

import numpy as np

from src.hm2.facts import adx, atr, ema, rsi  # noqa: F401  — те же индикаторы, что у агентов

MSK = timezone(timedelta(hours=3))
MIN_BARS = 30


def _f(x, nd: int = 4) -> Optional[float]:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if math.isnan(v) or math.isinf(v):
        return None
    return round(v, nd)


def _cols(candles: Sequence[Sequence[float]]):
    a = np.array([[float(k[1] or 0), float(k[2] or 0), float(k[3] or 0), float(k[4] or 0), float(k[5] or 0)]
                  for k in candles], dtype=float).reshape(-1, 5)
    o, c, h, l, v = a[:, 0], a[:, 1], a[:, 2], a[:, 3], a[:, 4]
    return o, c, h, l, v


def main_session(candles: Sequence[Sequence[float]]) -> list:
    """Часовые бары основной сессии 09:00–19:00 МСК."""
    out = []
    for k in candles:
        hh = datetime.fromtimestamp(int(k[0]), MSK).hour
        if 9 <= hh < 19:
            out.append(k)
    return out


def supertrend_up(h: np.ndarray, l: np.ndarray, c: np.ndarray, n: int = 10, mult: float = 3.0) -> Optional[bool]:
    """Supertrend(10, 3): направление на последнем баре. Полосы — с первого бара с готовым ATR."""
    a = atr(h, l, c, n)
    ok = np.where(~np.isnan(a))[0]
    if not len(ok):
        return None
    mid = (h + l) / 2
    upper, lower = mid + mult * a, mid - mult * a
    s = int(ok[0])
    fu, fl = upper[s], lower[s]
    trend_up = True
    for i in range(s + 1, len(c)):
        fu = upper[i] if (upper[i] < fu or c[i - 1] > fu) else fu
        fl = lower[i] if (lower[i] > fl or c[i - 1] < fl) else fl
        if trend_up and c[i] < fl:
            trend_up = False
        elif not trend_up and c[i] > fu:
            trend_up = True
    return trend_up


def trend_facts(candles: Sequence[Sequence[float]], main_session_only: bool = False) -> Dict[str, Any]:
    """Тренд 0–4 вверх/вниз, ADX, RSI, ATR%, объём к обычному. None — мало данных (< 30 баров)."""
    bars = main_session(candles) if main_session_only else list(candles)
    out: Dict[str, Any] = {"bars": len(bars), "last": None, "trend_up": None, "trend_down": None, "adx": None,
                           "rsi": None, "atr_pct": None, "vol_vs_typical": None, "ema20": None, "ema50": None,
                           "supertrend_up": None}
    if not bars:
        return out
    _, c, h, l, v = _cols(bars)
    out["last"] = _f(c[-1])
    if len(bars) < MIN_BARS:
        return out
    e20, e50 = ema(c, 20), ema(c, 50)
    st = supertrend_up(h, l, c)
    slope_up = bool(e20[-1] > e20[-4])
    up = [c[-1] > e20[-1], e20[-1] > e50[-1], slope_up, st is True]
    dn = [c[-1] < e20[-1], e20[-1] < e50[-1], not slope_up, st is False]
    out.update({
        "trend_up": int(sum(bool(x) for x in up)),
        "trend_down": int(sum(bool(x) for x in dn)),
        "adx": _f(adx(h, l, c)[-1], 2),
        "rsi": _f(rsi(c)[-1], 2),
        "ema20": _f(e20[-1]),
        "ema50": _f(e50[-1]),
        "supertrend_up": st,
    })
    a = atr(h, l, c)[-1]
    if _f(a) is not None and c[-1]:
        out["atr_pct"] = _f(a / c[-1] * 100, 3)
    if len(v) > 21 and np.mean(v[-21:-1]) > 0:
        out["vol_vs_typical"] = _f(v[-1] / np.mean(v[-21:-1]), 2)
    return out


def _levels(h: np.ndarray, l: np.ndarray, price: float, lookback: int = 120, w: int = 3) -> Dict[str, List[float]]:
    """Поддержки — свинг-лоу ниже цены, сопротивления — свинг-хай выше (окно ±w дней), ближайшие первыми."""
    n = len(h)
    s0 = max(0, n - lookback)
    lows, highs = [], []
    for i in range(max(s0, w), n - w):
        if l[i] == l[i - w:i + w + 1].min():
            lows.append(float(l[i]))
        if h[i] == h[i - w:i + w + 1].max():
            highs.append(float(h[i]))

    def uniq(xs, key):
        out: List[float] = []
        for x in sorted(xs, key=key):
            if all(abs(x - y) / price > 0.005 for y in out):       # уровни ближе 0,5% — один уровень
                out.append(x)
        return out

    sup = uniq([x for x in lows if x < price], key=lambda x: price - x)[:2]
    res = uniq([x for x in highs if x > price], key=lambda x: x - price)[:2]
    return {"support": [_f(x) for x in sup], "resistance": [_f(x) for x in res]}


def daily_facts(daily: Sequence[Sequence[float]]) -> Dict[str, Any]:
    out = trend_facts(daily, main_session_only=False)
    keys = ("sma50", "sma200", "vs_sma50_pct", "vs_sma200_pct", "golden_cross", "death_cross", "high_52w",
            "low_52w", "from_high_pct", "volatility_20d")
    out.update({k: None for k in keys})
    out["golden_cross"] = out["death_cross"] = False
    out["change_pct"] = {"1w": None, "1m": None, "3m": None, "6m": None, "1y": None}
    out["support"], out["resistance"] = [], []
    if not daily:
        return out
    _, c, h, l, _v = _cols(daily)
    n = len(c)
    price = float(c[-1])
    if not price:
        return out
    for k, b in (("1w", 5), ("1m", 21), ("3m", 63), ("6m", 126), ("1y", 252)):
        if n > b and c[-1 - b]:
            out["change_pct"][k] = _f((price / c[-1 - b] - 1) * 100, 2)

    def sma_arr(p):
        if n < p:
            return None
        cs = np.cumsum(np.insert(c, 0, 0.0))
        return (cs[p:] - cs[:-p]) / p                       # длина n − p + 1, последний — текущий

    s50, s200 = sma_arr(50), sma_arr(200)
    if s50 is not None:
        out["sma50"] = _f(s50[-1])
        out["vs_sma50_pct"] = _f((price / s50[-1] - 1) * 100, 2)
    if s200 is not None:
        out["sma200"] = _f(s200[-1])
        out["vs_sma200_pct"] = _f((price / s200[-1] - 1) * 100, 2)
        m = min(len(s200), 11)                              # пересечение за последние 10 дней
        d = s50[-m:] - s200[-m:]
        for i in range(1, m):
            if d[i - 1] <= 0 < d[i]:
                out["golden_cross"] = True
            if d[i - 1] >= 0 > d[i]:
                out["death_cross"] = True
    y = slice(max(0, n - 252), n)
    out["high_52w"], out["low_52w"] = _f(h[y].max()), _f(l[y].min())
    if out["high_52w"]:
        out["from_high_pct"] = _f((price / h[y].max() - 1) * 100, 2)
    if n > 21:
        r = np.diff(np.log(np.clip(c[-21:], 1e-12, None)))
        out["volatility_20d"] = _f(np.std(r, ddof=1) * math.sqrt(252) * 100, 2)
    out.update(_levels(h, l, price))
    return out


def summary(hourly: Sequence[Sequence[float]], daily: Sequence[Sequence[float]]) -> Dict[str, Any]:
    """Сводка по бумаге: дневная картина + часовая, состояние, сила, зона RSI, балл −1..1."""
    d = daily_facts(daily)
    hf = trend_facts(hourly, main_session_only=True)
    du, dd = d.get("trend_up"), d.get("trend_down")
    hu, hd = hf.get("trend_up"), hf.get("trend_down")
    if du is None:
        state = None
    elif du >= 3 and not (hd is not None and hd >= 3):
        state = "up"
    elif dd >= 3 and not (hu is not None and hu >= 3):
        state = "down"
    elif du < 3 and dd < 3:
        state = "flat"
    else:
        state = "mixed"
    a = d.get("adx")
    strength = None if a is None else "weak" if a < 20 else "moderate" if a <= 30 else "strong"
    r = d.get("rsi")
    zone = None if r is None else "oversold" if r < 30 else "overbought" if r > 70 else "neutral"
    score = None
    if du is not None:
        score = (du - dd) / 4 * 0.7 + (((hu - hd) / 4 * 0.3) if hu is not None else 0.0)
        score = _f(max(-1.0, min(1.0, score)), 3)
    return {"daily": d, "hourly": hf, "state": state, "strength": strength, "rsi_zone": zone, "score": score}
