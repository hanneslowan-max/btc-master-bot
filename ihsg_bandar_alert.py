#!/usr/bin/env python3
"""
IHSG Bandar Akumulasi Siap Terbang — Telegram Alert Engine (Zero API Key, Stdlib Only)
======================================================================================
Blind-Backtested (2023-2026 | 45 KSEI Archives | 388 IDX Stocks | p=0.0163 vs Distribusi):
  1. Macro Regime Gate (^JKSE vs SMA50 & SMA200):
     - BULL (>= SMA200): OOS WR 62.5% | Avg +8.14%/trade | PF 3.37
     - BEAR (< SMA200) : OOS 2026 PF 0.06 -> Watchlist Only / Hold Cash RDN >= 50%
  2. Scrip-Adjusted KSEI Accumulation (% of Total Issued Shares Sec):
     - Immune to warkat/scrip conversion illusion, Rights Issue dilution, HSC, repo parking
     - Retail drained 3M <= -0.60% (Strong <= -1.00%) & 1M <= +0.05%, Strong Hands >= +0.45%
  3. "Belum Terbang" + Anti-Chase Ignition Filter:
     - 3M Perf -35%..+30%, 1M <= +20%, Liquid >= Rp 1.5B/day, Close >= Rp 60
     - Valid Breakout: Close > Prior 20D High, Vol >= 1.5x Avg20, DayChg <= +12%, Non-FCA
  4. Hybrid Exit Plan:
     - Entry Next Open | SL Close -8% (Cat -14%) | TP1 50% @ +20% -> BEP
     - Runner 50% Trailing -12% Close | TimeStop 25 Trading Days (< +4%)

Usage:
  python3 ihsg_bandar_alert.py --force --json --state-file=ihsg_alert_state.json
  python3 ihsg_bandar_alert.py --json --state-file=ihsg_alert_state.json --cache-dir=.ksei_cache
"""

import argparse
import calendar
import concurrent.futures
import datetime
import html
import io
import json
import os
import re
import ssl
import sys
import tempfile
import time
import urllib.request
import zipfile

IHSG_ALERT_VERSION = "1.0.0"

SSL_CTX = ssl.create_default_context()
SSL_CTX.check_hostname = False
SSL_CTX.verify_mode = ssl.CERT_NONE
HDR = {"User-Agent": "Mozilla/5.0"}
KSEI_ARCHIVE_URL = "https://web.ksei.co.id/archive_download/holding_composition"
TV_SCAN_URL = "https://scanner.tradingview.com/indonesia/scan"
WIB_TZ = datetime.timezone(datetime.timedelta(hours=7))

ID_MONTHS = [
    "", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
]


def esc(text):
    return html.escape(str(text), quote=False)


def http_get(url, timeout=20, retries=3):
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HDR)
            with urllib.request.urlopen(req, timeout=timeout, context=SSL_CTX) as r:
                return r.read()
        except Exception as e:
            last_err = e
            if attempt + 1 < retries:
                time.sleep(0.8 * (attempt + 1))
    raise last_err


def _probe_month_zip(args):
    ym, cache_dir = args
    y, m = ym
    last_d = calendar.monthrange(y, m)[1]
    for day in range(last_d, max(last_d - 6, 1), -1):
        dt = f"{y:04d}{m:02d}{day:02d}"
        url = f"https://web.ksei.co.id/Download/BalanceposEfek{dt}.zip"
        cache_path = os.path.join(cache_dir, f"BalanceposEfek{dt}.zip")
        if os.path.exists(cache_path) and os.path.getsize(cache_path) > 1000:
            return (dt, url)
        try:
            req = urllib.request.Request(url, headers=HDR, method="HEAD")
            with urllib.request.urlopen(req, timeout=6, context=SSL_CTX) as r:
                if r.status == 200:
                    return (dt, url)
        except Exception:
            continue
    return None


def _cached_ksei_zips(cache_dir):
    if not os.path.isdir(cache_dir):
        return []
    found = []
    for fn in os.listdir(cache_dir):
        m = re.match(r"^BalanceposEfek(\d{8})\.zip$", fn)
        if m:
            p = os.path.join(cache_dir, fn)
            if os.path.getsize(p) > 1000:
                dt = m.group(1)
                found.append((dt, f"https://web.ksei.co.id/Download/BalanceposEfek{dt}.zip"))
    found.sort(key=lambda x: x[0])
    return found


def prune_ksei_cache(cache_dir, keep=6):
    """Keep only the newest KSEI ZIPs so CI cache stays small (~2 MB)."""
    cached = _cached_ksei_zips(cache_dir)
    if len(cached) <= keep:
        return
    for dt, _ in cached[:-keep]:
        try:
            os.remove(os.path.join(cache_dir, f"BalanceposEfek{dt}.zip"))
        except OSError:
            pass


def discover_latest_ksei_zips(cache_dir, max_months=6):
    """Auto-discover available BalanceposEfek YYYYMMDD ZIPs with probe & cache fallbacks."""
    try:
        html_txt = http_get(KSEI_ARCHIVE_URL, timeout=15, retries=1).decode("utf-8", errors="replace")
        matches = sorted(set(re.findall(r"/Download/BalanceposEfek(\d{8})\.zip", html_txt)))
        if matches:
            selected = matches[-max_months:]
            return [(dt, f"https://web.ksei.co.id/Download/BalanceposEfek{dt}.zip") for dt in selected]
    except Exception:
        pass

    now = datetime.datetime.now(datetime.UTC)
    y, m = now.year, now.month
    yms = []
    for _ in range(max_months + 2):
        m -= 1
        if m == 0:
            m = 12
            y -= 1
        yms.append(((y, m), cache_dir))
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        found = [r for r in ex.map(_probe_month_zip, yms) if r]
    found.sort(key=lambda x: x[0])
    if len(found) >= 4:
        return found[-max_months:]

    cached = _cached_ksei_zips(cache_dir)
    if len(cached) >= 4:
        return cached[-max_months:]
    raise RuntimeError("Tidak menemukan minimal 4 arsip BalanceposEfek di web.ksei.co.id maupun cache.")


def parse_ksei_zip(item, cache_dir, filter_codes=None):
    """Parse KSEI BalanceposEfek ZIP using fixed 0-based column indices."""
    dt, url = item
    os.makedirs(cache_dir, exist_ok=True)
    cache_path = os.path.join(cache_dir, f"BalanceposEfek{dt}.zip")
    if os.path.exists(cache_path) and os.path.getsize(cache_path) > 1000:
        with open(cache_path, "rb") as f:
            raw = f.read()
    else:
        try:
            raw = http_get(url, timeout=25, retries=3)
            if len(raw) > 1000 and raw[:2] == b"PK":
                with open(cache_path, "wb") as f:
                    f.write(raw)
        except Exception:
            return dt, {}
    zf = zipfile.ZipFile(io.BytesIO(raw))
    txt_name = [n for n in zf.namelist() if n.lower().endswith(".txt")][0]
    txt = zf.read(txt_name).decode("latin1", errors="replace")
    out = {}
    for line in txt.splitlines()[1:]:
        p = line.split("|")
        if len(p) < 25 or p[2].strip() != "EQUITY":
            continue
        code = p[1].strip()
        if filter_codes is not None and code not in filter_codes:
            continue

        def num(idx):
            try:
                return float(p[idx].replace(",", "").strip() or 0)
            except ValueError:
                return 0.0

        l_is, l_cp, l_pf, l_ib, l_id, l_mf, l_sc, l_fd, l_ot, l_tot = [num(i) for i in range(5, 15)]
        f_is, f_cp, f_pf, f_ib, f_id, f_mf, f_sc, f_fd, f_ot, f_tot = [num(i) for i in range(15, 25)]
        tot = l_tot + f_tot
        if tot <= 0:
            continue
        sec = num(3)
        scrip_pct = max(0.0, (1.0 - tot / sec) * 100.0) if sec > 0 else 0.0
        out[code] = {
            "dt": f"{dt[:4]}-{dt[4:6]}-{dt[6:]}",
            "sec": sec,
            "px": num(4),
            "tot": tot,
            "scrip_pct": scrip_pct,
            "l_id": l_id,
            "l_cp": l_cp,
            "l_sc": l_sc,
            "l_tot": l_tot,
            "f_tot": f_tot,
            "l_sc_pct": l_sc / tot * 100.0,
        }
    return dt, out


def fetch_tv_universe(retries=3):
    cols = [
        "name", "description", "sector", "close", "change", "volume",
        "average_volume_30d_calc", "market_cap_basic",
        "price_earnings_ttm", "price_book_fq", "return_on_equity",
        "Perf.W", "Perf.1M", "Perf.3M", "Perf.6M", "Perf.YTD",
    ]
    payload = {
        "filter": [
            {"left": "type", "operation": "equal", "right": "stock"},
            {"left": "close", "operation": "greater", "right": 55},
        ],
        "options": {"lang": "en"},
        "markets": ["indonesia"],
        "symbols": {"query": {"types": []}, "tickers": []},
        "columns": cols,
        "sort": {"sortBy": "Value.Traded", "sortOrder": "desc"},
        "range": [0, 950],
    }
    body = json.dumps(payload).encode("utf-8")
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(
                TV_SCAN_URL,
                data=body,
                headers={**HDR, "Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=25) as r:
                data = json.loads(r.read().decode("utf-8"))
            out = {}
            for item in data.get("data", []):
                d = dict(zip(cols, item["d"]))
                d["val30_b"] = (d.get("average_volume_30d_calc") or 0) * (d.get("close") or 0) / 1e9
                out[d["name"]] = d
            return out
        except Exception as e:
            last_err = e
            if attempt + 1 < retries:
                time.sleep(1.0 * (attempt + 1))
    raise last_err


def fetch_yahoo_ohlcv(code, range_str="6mo"):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{code.upper()}.JK?range={range_str}&interval=1d"
    raw = http_get(url, timeout=15, retries=3)
    j = json.loads(raw.decode("utf-8"))
    res = j["chart"]["result"][0]
    ts = res["timestamp"]
    q = res["indicators"]["quote"][0]
    bars = []
    for i, t in enumerate(ts):
        c = q["close"][i]
        if c is None:
            continue
        dt = datetime.datetime.fromtimestamp(t, WIB_TZ).strftime("%Y-%m-%d")
        bars.append((dt, q["open"][i] or c, q["high"][i] or c, q["low"][i] or c, c, q["volume"][i] or 0))
    return bars


def fetch_ihsg_regime():
    """Fetch ^JKSE 1y daily OHLCV and compute blind-backtested macro regime gate."""
    url = "https://query1.finance.yahoo.com/v8/finance/chart/%5EJKSE?range=1y&interval=1d"
    raw = http_get(url, timeout=15, retries=3)
    j = json.loads(raw.decode("utf-8"))
    res = j["chart"]["result"][0]
    ts = res["timestamp"]
    q = res["indicators"]["quote"][0]
    bars = []
    for i, t in enumerate(ts):
        c = q["close"][i]
        if c is None:
            continue
        dt = datetime.datetime.fromtimestamp(t, WIB_TZ).strftime("%Y-%m-%d")
        bars.append((dt, q["open"][i] or c, q["high"][i] or c, q["low"][i] or c, c, q["volume"][i] or 0))
    if len(bars) < 50:
        raise RuntimeError("Data ^JKSE tidak mencukupi (< 50 bar).")
    cur = bars[-1][4]
    prev = bars[-2][4] if len(bars) >= 2 else cur
    day_chg = (cur / prev - 1.0) * 100.0 if prev > 0 else 0.0
    sma50 = sum(b[4] for b in bars[-50:]) / 50.0
    sma200 = sum(b[4] for b in bars[-200:]) / 200.0 if len(bars) >= 200 else sma50
    if cur >= sma200 and cur >= sma50:
        code = "BULL"
        label = "🟢 BULL (GREEN LIGHT)"
        note = "Eksekusi penuh sesuai rules (OOS ≥SMA200: WR 62.5%, Avg +8.14%, PF 3.37)."
    elif cur >= sma200:
        code = "BULL_PULLBACK"
        label = "🟢 BULL PULLBACK (SELECTIVE)"
        note = "Masih di atas SMA200 — pilih kandidat Strong KSEI & breakout bersih."
    elif cur >= sma50:
        code = "RECOVERY"
        label = "🟡 RECOVERY / CAUTION"
        note = "Rebound di atas SMA50 tapi masih di bawah SMA200 — half-size 5-10% saja."
    else:
        code = "BEAR"
        label = "🔴 BEAR MARKET (RED LIGHT)"
        note = "Di bawah SMA50 & SMA200 — Watchlist Only / jaga Cash RDN ≥ 50% (OOS Bear PF 0.06)."
    return {
        "dt": bars[-1][0],
        "close": cur,
        "day_chg": day_chg,
        "sma50": sma50,
        "sma200": sma200,
        "vs50": (cur / sma50 - 1.0) * 100.0,
        "vs200": (cur / sma200 - 1.0) * 100.0,
        "bull200": cur >= sma200,
        "regime_code": code,
        "label": label,
        "note": note,
    }


def compute_ignition_metrics(bars):
    """Exact blind-backtested Ignition / Anti-Chase Breakout metrics from scan_ihsg_ksei.py."""
    if not bars or len(bars) < 25:
        return None
    b60 = bars[-60:] if len(bars) >= 60 else bars
    b20 = bars[-20:]
    b10 = bars[-10:]
    b5 = bars[-5:]
    cur = bars[-1][4]
    prev_c = bars[-2][4]
    day_chg = (cur / prev_c - 1.0) * 100.0 if prev_c > 0 else 0.0

    prior20 = bars[-21:-1]
    prior_hi20 = max(b[2] for b in prior20)
    avg_v20_prior = sum(b[5] for b in prior20) / 20.0
    today_vr = (bars[-1][5] / avg_v20_prior) if avg_v20_prior > 0 else 0.0

    bo_today = (cur > prior_hi20) and (today_vr >= 1.5)
    bo_yest = False
    yest_chg = 0.0
    if len(bars) >= 23:
        p20_y = bars[-22:-2]
        hi20_y = max(b[2] for b in p20_y)
        av20_y = sum(b[5] for b in p20_y) / 20.0
        yest_chg = (bars[-2][4] / bars[-3][4] - 1.0) * 100.0 if bars[-3][4] > 0 else 0.0
        bo_yest = (bars[-2][4] > hi20_y) and (av20_y > 0 and bars[-2][5] >= 1.5 * av20_y)

    hi10, lo10 = max(b[2] for b in b10), min(b[3] for b in b10)
    hi20, lo20 = max(b[2] for b in b20), min(b[3] for b in b20)
    rng10 = (hi10 - lo10) / lo10 * 100.0 if lo10 > 0 else 99.0
    rng20 = (hi20 - lo20) / lo20 * 100.0 if lo20 > 0 else 99.0
    sma20 = sum(b[4] for b in b20) / 20.0
    sma50 = sum(b[4] for b in bars[-50:]) / 50.0 if len(bars) >= 50 else sma20
    avg_val20_b = sum(b[4] * b[5] for b in b20) / 20.0 / 1e9

    upv = sum(b[5] for i, b in enumerate(b20) if (i > 0 and b[4] >= b20[i - 1][4]) or (i == 0 and b[4] >= b[1]))
    dnv = sum(b[5] for i, b in enumerate(b20) if (i > 0 and b[4] < b20[i - 1][4]) or (i == 0 and b[4] < b[1]))
    updn = (upv / dnv) if dnv > 0 else (5.0 if upv > 0 else 0.0)
    v5 = sum(b[5] for b in b5) / 5.0
    v20 = sum(b[5] for b in b20) / 20.0
    vr5_20 = (v5 / v20) if v20 > 0 else 0.0

    zero60 = sum(1 for b in b60 if b[5] == 0)
    flat15 = sum(1 for b in bars[-15:] if b[1] == b[2] == b[3] == b[4] and b[5] > 0)
    dist_bo = (prior_hi20 / cur - 1.0) * 100.0 if cur > 0 else 99.0

    if zero60 >= 2 or flat15 >= 2:
        state_code = "REJECT"
        state = "REJECT (SUSPENSI/FCA)"
    elif bo_today and day_chg <= 12.0:
        state_code = "TRIGGERED_TODAY"
        state = "TRIGGERED (BO VALID HARI INI)"
    elif bo_today and day_chg > 12.0:
        state_code = "OVEREXTENDED"
        state = "OVEREXTENDED (JANGAN KEJAR >+12%!)"
    elif bo_yest and yest_chg <= 12.0 and cur >= prior_hi20 * 0.96:
        state_code = "TRIGGERED_YEST"
        state = "TRIGGERED (BO VALID KEMARIN)"
    elif cur >= sma20 * 0.97 and dist_bo <= 8.0 and updn >= 1.15 and rng20 <= 26.0:
        state_code = "COILED"
        state = "COILED (PANASIN MESIN — TUNGGU BO)"
    elif cur >= sma20 * 0.97 and dist_bo <= 12.0:
        state_code = "BASE_SIAP"
        state = "BASE SIAP (PANTAU TRIGGER BO)"
    else:
        state_code = "KULKAS"
        state = "KULKAS / BASE BAWAH (TUNGGU RECLAIM)"

    return {
        "dt": bars[-1][0], "cur": cur, "day_chg": day_chg,
        "prior_hi20": prior_hi20, "lo20": lo20, "hi20": hi20,
        "rng10": rng10, "rng20": rng20, "sma20": sma20, "sma50": sma50,
        "updn": updn, "vr5_20": vr5_20, "today_vr": today_vr,
        "avg_val20_b": avg_val20_b, "zero60": zero60, "flat15": flat15,
        "dist_bo": dist_bo, "state_code": state_code, "state": state,
        "sl_close": cur * 0.92, "sl_cat": cur * 0.86, "tp1": cur * 1.20,
    }


def scan_siap_terbang(cache_dir):
    regime = fetch_ihsg_regime()
    tv_map = fetch_tv_universe()
    active = {c: d for c, d in tv_map.items() if (d.get("close") or 0) >= 60 and d["val30_b"] >= 1.5}

    zips = discover_latest_ksei_zips(cache_dir, max_months=6)
    if len(zips) < 4:
        raise RuntimeError("Arsip KSEI kurang dari 4 bulan.")
    use_zips = zips[-4:]
    dts = [z[0] for z in use_zips]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        kd = dict(ex.map(lambda z: parse_ksei_zip(z, cache_dir, filter_codes=set(active.keys())), use_zips))
    prune_ksei_cache(cache_dir, keep=6)

    dt3, dt2, dt1, dt0 = dts[0], dts[1], dts[2], dts[3]
    ksei_passed = []
    for c, d in active.items():
        if not all(c in kd[dt] for dt in (dt3, dt2, dt1, dt0)):
            continue
        r3, r2, r1, r0 = kd[dt3][c], kd[dt2][c], kd[dt1][c], kd[dt0][c]
        if r3["sec"] <= 0 or r0["sec"] <= 0:
            continue
        if not (0.97 <= r0["sec"] / r3["sec"] <= 1.03):
            continue
        if abs(r0["scrip_pct"] - r3["scrip_pct"]) >= 1.5:
            continue
        if r0["scrip_pct"] >= 45.0 or r0["l_sc_pct"] >= 10.0:
            continue

        def pct_sec(r):
            s = r["sec"]
            return (r["l_id"] / s * 100.0, r["l_cp"] / s * 100.0, r["f_tot"] / s * 100.0)

        id3, cp3, f3 = pct_sec(r3)
        id2, _, _ = pct_sec(r2)
        id1, _, _ = pct_sec(r1)
        id0, cp0, f0 = pct_sec(r0)

        if max(abs(id2 - id3), abs(id1 - id2), abs(id0 - id1)) > 12.0 or id0 > 75.0:
            continue

        dlid_3m = id0 - id3
        dlid_1m = id0 - id1
        dlcp_3m = cp0 - cp3
        dft_3m = f0 - f3
        dstrong_3m = dlcp_3m + dft_3m

        if dlid_3m > -0.60 or dstrong_3m < 0.45 or dlid_1m > 0.05:
            continue

        p1m = d.get("Perf.1M") or 0.0
        p3m = d.get("Perf.3M") or 0.0
        if not (-35.0 <= p3m <= 30.0) or p1m > 20.0:
            continue

        consec = 0
        for a, b in [(id1, id0), (id2, id1), (id3, id2)]:
            if b < a - 0.02:
                consec += 1
            else:
                break

        ksei_passed.append({
            "code": c, "px": d["close"], "val_b": d["val30_b"],
            "mcap_t": (d.get("market_cap_basic") or 0) / 1e12,
            "per": d.get("price_earnings_ttm"), "roe": d.get("return_on_equity"),
            "p1m": p1m, "p3m": p3m, "scrip": r0["scrip_pct"],
            "id3": id3, "id0": id0, "dlid_3m": dlid_3m, "dlid_1m": dlid_1m,
            "dlcp_3m": dlcp_3m, "dft_3m": dft_3m, "dstrong_3m": dstrong_3m,
            "consec": consec, "strong_ksei": dlid_3m <= -1.0,
        })

    def _fetch_ign(item):
        try:
            bars = fetch_yahoo_ohlcv(item["code"], range_str="6mo")
            item["ign"] = compute_ignition_metrics(bars)
        except Exception:
            item["ign"] = None
        return item

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        enriched = list(ex.map(_fetch_ign, ksei_passed))

    prio = {
        "TRIGGERED_TODAY": 0,
        "TRIGGERED_YEST": 1,
        "COILED": 2,
        "BASE_SIAP": 3,
        "OVEREXTENDED": 4,
        "KULKAS": 5,
        "REJECT": 9,
    }
    valid = [x for x in enriched if x["ign"] and x["ign"]["state_code"] != "REJECT"]
    valid.sort(key=lambda x: (prio.get(x["ign"]["state_code"], 6), 0 if x["strong_ksei"] else 1, x["dlid_3m"]))

    return {
        "regime": regime,
        "ksei_dts": dts,
        "ksei_dt0": dt0,
        "universe_count": len(active),
        "candidates": valid,
    }


def load_state(state_path):
    empty = {
        "last_market_date": None,
        "last_regime_code": None,
        "last_ksei_dt": None,
        "last_weekly_digest_date": None,
        "triggered_alerted_at": {},
        "coiled_alerted_at": {},
    }
    if not state_path or not os.path.exists(state_path):
        return empty
    try:
        with open(state_path, "r", encoding="utf-8") as f:
            parsed = json.load(f)
        return {
            "last_market_date": parsed.get("last_market_date"),
            "last_regime_code": parsed.get("last_regime_code"),
            "last_ksei_dt": parsed.get("last_ksei_dt"),
            "last_weekly_digest_date": parsed.get("last_weekly_digest_date"),
            "triggered_alerted_at": parsed.get("triggered_alerted_at") if isinstance(parsed.get("triggered_alerted_at"), dict) else {},
            "coiled_alerted_at": parsed.get("coiled_alerted_at") if isinstance(parsed.get("coiled_alerted_at"), dict) else {},
        }
    except Exception:
        return empty


def _days_between(d_old, d_new):
    if not d_old or not d_new:
        return 999
    try:
        a = datetime.date.fromisoformat(d_old)
        b = datetime.date.fromisoformat(d_new)
        return (b - a).days
    except ValueError:
        return 999


def evaluate_alert_decision(scan, state, force=False, cooldown_days=3, now_wib=None):
    now_wib = now_wib or datetime.datetime.now(WIB_TZ)
    market_date = scan["regime"]["dt"]
    regime_code = scan["regime"]["regime_code"]
    ksei_dt0 = scan["ksei_dt0"]

    is_holiday_or_dup = (state.get("last_market_date") == market_date)
    prev_regime = state.get("last_regime_code")
    prev_ksei = state.get("last_ksei_dt")

    triggered = [x for x in scan["candidates"] if x["ign"]["state_code"] in ("TRIGGERED_TODAY", "TRIGGERED_YEST")]
    coiled = [x for x in scan["candidates"] if x["ign"]["state_code"] == "COILED"]

    new_triggered = [
        x["code"] for x in triggered
        if _days_between(state["triggered_alerted_at"].get(x["code"]), market_date) >= cooldown_days
    ]
    new_coiled = [
        x["code"] for x in coiled
        if _days_between(state["coiled_alerted_at"].get(x["code"]), market_date) >= 5
    ]
    regime_flipped = (prev_regime is not None and prev_regime != regime_code)
    new_ksei_month = (prev_ksei is not None and prev_ksei != ksei_dt0)
    is_friday_digest = (
        now_wib.weekday() == 4
        and state.get("last_weekly_digest_date") != market_date
    )
    is_first_run = (state.get("last_market_date") is None)

    reasons = []
    if new_triggered:
        reasons.append(f"🔥 BO Valid Baru ({', '.join(new_triggered)})")
    if regime_flipped:
        reasons.append(f"🚦 Rezim IHSG Flip ({prev_regime} → {regime_code})")
    if new_ksei_month:
        reasons.append(f"📦 KSEI Baru ({ksei_dt0[:4]}-{ksei_dt0[4:6]})")
    if new_coiled:
        reasons.append(f"⚡ Coiled Baru ({', '.join(new_coiled)})")
    if is_friday_digest and not reasons:
        reasons.append("📅 Rekap Mingguan Jumat")
    if is_first_run and not reasons:
        reasons.append("🚀 Aktivasi Awal")

    if force:
        should_alert = True
        if not reasons:
            reasons.append("📡 Manual Snapshot")
        elif "Manual" not in " ".join(reasons):
            reasons.append("Manual")
    elif is_holiday_or_dup:
        should_alert = False
        reasons = [f"⏸️ Bursa Libur / Bar {market_date} Sudah Diproses"]
    else:
        should_alert = bool(new_triggered or regime_flipped or new_ksei_month or new_coiled or is_friday_digest or is_first_run)

    # Compute updated state
    new_state = {
        "last_market_date": market_date,
        "last_regime_code": regime_code,
        "last_ksei_dt": ksei_dt0,
        "last_weekly_digest_date": state.get("last_weekly_digest_date"),
        "triggered_alerted_at": dict(state.get("triggered_alerted_at", {})),
        "coiled_alerted_at": dict(state.get("coiled_alerted_at", {})),
    }
    if should_alert:
        for x in triggered:
            new_state["triggered_alerted_at"][x["code"]] = market_date
        for x in coiled:
            new_state["coiled_alerted_at"][x["code"]] = market_date
        if is_friday_digest:
            new_state["last_weekly_digest_date"] = market_date

    # Prune old cooldown entries (> 30 days)
    for k in ("triggered_alerted_at", "coiled_alerted_at"):
        new_state[k] = {
            t: dt for t, dt in new_state[k].items()
            if _days_between(dt, market_date) <= 30
        }

    return {
        "should_alert": should_alert,
        "reasons": reasons,
        "new_triggered": new_triggered,
        "new_coiled": new_coiled,
        "regime_flipped": regime_flipped,
        "new_ksei_month": new_ksei_month,
        "is_holiday_or_dup": is_holiday_or_dup,
        "new_state": new_state,
    }


def fmt_rp(val):
    return f"{val:,.0f}"


def fmt_ksei_ym(dt_str):
    if len(dt_str) >= 6:
        y = dt_str[:4]
        m = int(dt_str[4:6])
        if 1 <= m <= 12:
            return f"{ID_MONTHS[m]} {y}"
    return dt_str


def fmt_wib_stamp(now_wib):
    return f"{now_wib.day:02d} {ID_MONTHS[now_wib.month]} {now_wib.year} {now_wib.strftime('%H:%M')} WIB"


def build_telegram_html(scan, decision, now_wib=None):
    now_wib = now_wib or datetime.datetime.now(WIB_TZ)
    reg = scan["regime"]
    cands = scan["candidates"]

    triggered = [x for x in cands if x["ign"]["state_code"] in ("TRIGGERED_TODAY", "TRIGGERED_YEST")]
    coiled = [x for x in cands if x["ign"]["state_code"] == "COILED"]
    base_siap = [x for x in cands if x["ign"]["state_code"] == "BASE_SIAP"]
    overext = [x for x in cands if x["ign"]["state_code"] == "OVEREXTENDED"]
    kulkas = [x for x in cands if x["ign"]["state_code"] == "KULKAS"]

    ksei_label = fmt_ksei_ym(scan["ksei_dt0"])
    reason_str = " • ".join(decision["reasons"]) if decision["reasons"] else "Radar Harian"

    lines = [
        "🇮🇩 <b>IHSG BANDAR SIAP TERBANG RADAR</b>",
        f"🕒 <code>{esc(fmt_wib_stamp(now_wib))}</code> | Bar: <code>{esc(reg['dt'])}</code> | KSEI: <code>{esc(ksei_label)}</code>",
        f"🔔 <b>{esc(reason_str)}</b>",
        "",
        f"🚦 <b>IHSG REGIME GATE: {esc(reg['label'])}</b>",
        (
            f"• <code>^JKSE {reg['close']:,.1f}</code> ({reg['day_chg']:+.1f}%) | "
            f"SMA50 <code>{reg['sma50']:,.1f}</code> ({reg['vs50']:+.1f}%) | "
            f"SMA200 <code>{reg['sma200']:,.1f}</code> ({reg['vs200']:+.1f}%)"
        ),
        f"• <i>{esc(reg['note'])}</i>",
        "",
    ]

    if triggered:
        lines.append(f"🔥 <b>TRIGGERED BREAKOUT VALID ({len(triggered)})</b>")
        for x in triggered[:5]:
            ig = x["ign"]
            s_tag = "[STRONG KSEI]" if x["strong_ksei"] else "[ACCUM]"
            when = "Hari Ini" if ig["state_code"] == "TRIGGERED_TODAY" else "Kemarin"
            per_s = f"PER {x['per']:.1f}x" if x["per"] else "PER -"
            lines.append(
                f"• <b>{esc(x['code'])}</b> <code>{s_tag}</code> ({when}) — "
                f"<b>Rp {fmt_rp(ig['cur'])}</b> (<b>{ig['day_chg']:+.1f}%</b> | Vol <b>{ig['today_vr']:.2f}x</b>)"
            )
            lines.append(
                f"  BO &gt; Hi20 <code>{fmt_rp(ig['prior_hi20'])}</code> | Up/Dn {ig['updn']:.2f}x | "
                f"Val Rp {x['val_b']:.1f}B | {esc(per_s)}"
            )
            lines.append(
                f"  KSEI 3M: Ritel <code>{x['dlid_3m']:+.2f}%</code> ({x['consec']}bln↓) | "
                f"L_CP <code>{x['dlcp_3m']:+.2f}%</code> | For <code>{x['dft_3m']:+.2f}%</code>"
            )
            lines.append(
                f"  Plan: SL Close <code>{fmt_rp(ig['sl_close'])}</code> (-8%) | "
                f"Cat <code>{fmt_rp(ig['sl_cat'])}</code> (-14%) | TP1 <code>{fmt_rp(ig['tp1'])}</code> (+20%)"
            )
        lines.append("")
    else:
        lines.append("🔥 <b>TRIGGERED BREAKOUT VALID (0)</b>")
        lines.append("• <i>Belum ada kandidat KSEI bersih yang breakout valid hari ini.</i>")
        lines.append("")

    watch = coiled + base_siap
    if watch:
        lines.append(f"👀 <b>COILED &amp; BASE SIAP — PANTAU TRIGGER ({len(watch)})</b>")
        for x in watch[:6]:
            ig = x["ign"]
            icon = "⚡" if ig["state_code"] == "COILED" else "•"
            tag = "[STRONG]" if x["strong_ksei"] else "[ACCUM]"
            buyer_str = (
                f"For <code>{x['dft_3m']:+.2f}%</code>"
                if x["dft_3m"] >= x["dlcp_3m"]
                else f"L_CP <code>{x['dlcp_3m']:+.2f}%</code>"
            )
            lines.append(
                f"{icon} <b>{esc(x['code'])}</b> <code>{tag}</code> Rp {fmt_rp(ig['cur'])} ({ig['day_chg']:+.1f}%) | "
                f"BO &gt; <code>{fmt_rp(ig['prior_hi20'])}</code> ({ig['dist_bo']:+.1f}%) | "
                f"Rit <code>{x['dlid_3m']:+.2f}%</code> | {buyer_str}"
            )
        lines.append("")

    if overext:
        ov_txt = ", ".join(f"<code>{esc(x['code'])} ({x['ign']['day_chg']:+.1f}%)</code>" for x in overext[:4])
        lines.append(f"⚠️ <b>OVEREXTENDED (Jangan Kejar &gt;+12%):</b> {ov_txt}")

    if kulkas:
        kk_txt = ", ".join(
            f"<code>{esc(x['code'])} (Rp {fmt_rp(x['ign']['cur'])}, BO&gt;{fmt_rp(x['ign']['prior_hi20'])})</code>"
            for x in kulkas[:5]
        )
        lines.append(f"❄️ <b>FASE KULKAS (Tunggu Reclaim SMA20):</b> {kk_txt}")
        lines.append("")

    lines.append("📐 <b>Hybrid Exit (Blind Backtest 2023–2026 | p=0.0163):</b>")
    lines.append(
        "Entry Next-Open pasca BO (Vol ≥1.5x, DayChg ≤+12%) • SL Close -8% (Cat -14%) • "
        "TP1 50% @ +20% → BEP • Runner Trail -12% Close • TimeStop 25H (&lt;+4%)"
    )
    lines.append(
        f"<i>⚠️ Wajib cek Broker Summary (Top 3 Net Buy) &amp; berita korporasi sebelum eksekusi. "
        f"IHSG Radar v{IHSG_ALERT_VERSION} • Bukan nasihat finansial.</i>"
    )

    msg = "\n".join(lines)
    if len(msg) > 3950:
        msg = msg[:3920] + "\n<i>...(terpotong batas Telegram)</i>"
    return msg


def main():
    parser = argparse.ArgumentParser(description="IHSG Bandar Akumulasi Siap Terbang — Telegram Alert Engine")
    parser.add_argument("--force", action="store_true", help="Paksa should_alert=true walau tidak ada pemicu baru")
    parser.add_argument("--json", action="store_true", help="Output JSON terstruktur untuk GitHub Actions")
    parser.add_argument("--dry-run", action="store_true", help="Jangan tulis perubahan ke state file")
    parser.add_argument("--state-file", type=str, default=None, help="Path file JSON anti-spam cooldown state")
    parser.add_argument(
        "--cache-dir",
        type=str,
        default=os.environ.get("IHSG_KSEI_CACHE_DIR", os.path.join(tempfile.gettempdir(), "ihsg_ksei_cache")),
        help="Direktori cache ZIP KSEI",
    )
    parser.add_argument("--cooldown-days", type=int, default=3, help="Cooldown hari anti-duplikat per emiten triggered")
    args = parser.parse_args()

    now_wib = datetime.datetime.now(WIB_TZ)
    scan = scan_siap_terbang(cache_dir=args.cache_dir)
    state = load_state(args.state_file)
    decision = evaluate_alert_decision(
        scan, state, force=args.force, cooldown_days=args.cooldown_days, now_wib=now_wib
    )
    tg_html = build_telegram_html(scan, decision, now_wib=now_wib)

    if args.state_file and not args.dry_run:
        parent = os.path.dirname(os.path.abspath(args.state_file))
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(args.state_file, "w", encoding="utf-8") as f:
            json.dump(decision["new_state"], f, indent=2)

    triggered_codes = [
        x["code"] for x in scan["candidates"]
        if x["ign"]["state_code"] in ("TRIGGERED_TODAY", "TRIGGERED_YEST")
    ]
    watch_codes = [
        x["code"] for x in scan["candidates"]
        if x["ign"]["state_code"] in ("COILED", "BASE_SIAP")
    ]

    result = {
        "version": IHSG_ALERT_VERSION,
        "timestamp_wib": fmt_wib_stamp(now_wib),
        "market_date": scan["regime"]["dt"],
        "ksei_latest": scan["ksei_dt0"],
        "regime_code": scan["regime"]["regime_code"],
        "regime_label": scan["regime"]["label"],
        "ihsg_close": round(scan["regime"]["close"], 1),
        "ihsg_sma50": round(scan["regime"]["sma50"], 1),
        "ihsg_sma200": round(scan["regime"]["sma200"], 1),
        "should_alert": decision["should_alert"],
        "reasons": decision["reasons"],
        "triggered_count": len(triggered_codes),
        "triggered_codes": triggered_codes,
        "watch_count": len(watch_codes),
        "watch_codes": watch_codes,
        "total_candidates": len(scan["candidates"]),
        "html_length": len(tg_html),
        "telegram_html": tg_html,
    }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        plain = re.sub(r"<[^>]+>", "", tg_html)
        print(html.unescape(plain))
        print(f"\n[should_alert={result['should_alert']} | html_len={result['html_length']}]")


if __name__ == "__main__":
    main()
