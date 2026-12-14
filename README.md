# BTC Master Command Bot (`v2.9`) — Public Unlimited Runner

Runner otomatis 24/7 untuk **BTC Master Command Engine `v2.9.0`** (100% API publik gratis, tanpa API key, tanpa leverage, *non-repainting closed-bar*). Dipisahkan ke repository **public** agar GitHub Actions berjalan dengan kuota **UNLIMITED gratis** tanpa memotong kuota 2.000 menit/bulan repo private.

> **Disclaimer:** Untuk riset sistematis & jurnal *forward-paper* L9. Tidak mengeksekusi order apa pun. Bukan nasihat finansial.

---

## Fitur `v2.9.0`
- **`[0]` Bear Market Radar (`0–100` + Lampu 🟢 HIJAU / 🟡 KUNING / 🟠 ORANYE / 🔴 MERAH):** `1D Supertrend(10,3)` + `1D TV-1` + `MVRV < 90D SMA & < 1D EMA50` + `1D SMA200 −3%` + *Liquidity/Stablecoin Stress*.
- **`[0B]` Top / Distribution Radar (`v2.9` Full Regime-Split, `0–100` + Lampu 🟢 AMAN / 🟡 KUNING / 🔴 MERAH):** Pemisahan rezim berbasis `1D SMA200`: **`BEAR-TOP` terkunci `>= 40 + FailBrk` (`4/4 = 100%`)** vs **`BULL-TOP >= 55`** ditambah *Cycle-Hot FailBrk (`+15`)* & *High-MVRV>=2,2 Credit Crack + `<SMA50` (`+30`)* (audit `2018–2026`: `N=14`, `93%` drop `>=-7%` / `86%` `>=-10%`, `D/U 4,8x`, `MC p=0,0003`, OOS `p=0,0041`, Bull-Only `p=0,0109`) + pengumpan *No-FOMO Re-Entry Block* `E1B`.
- **`[0C]` Pre-Pump Ignition Radar (`v2.9` Full Regime-Split, `0–100` + Lampu 🟢 HIJAU / 🟡 KUNING / ⚪ OFF):** **`BEAR-PRE-PUMP` terkunci `M1`** (*VolDry + BBW Squeeze + MVRV Reset*) + **`BULL-PRE-PUMP` *Post-Shakeout Calm Launchpad*** (`20d minRSI<=45` + Reclaim `>SMA50` & RSI naik + Calm `BBW<=p45` + `!MVRVHot` + `!TopRed10` + `!CreditCrack` + `Ret7<=+8%` + `Tkr14>=p25`). Audit `2018–2026`: `N=16`, `88%` pump `>= +10%` 30D (OOS `88%` `7/8`, `0%` crash, `U/D 14,9x`, `MC p=0,0001`, Bull-Only `p=0,031`), alert Telegram otomatis saat flip `🟢 HIJAU`.
- **`[1]` Book 1 Invest:** `1D SMA200 ±3%` Hysteresis + `MVRV < 1.00 / < 0.85` Deep Value + Adaptive 4Y MVRV Top Lock (`>= p90`).
- **`[2]` Book 2 Trade (`v2.6`):** `60% Engine 1B (4H) + No-FOMO Gate (Top RED 10d | Top>=35 + Credit CRACK)` + `40% TV-1 (Daily 00:00 UTC) × Macro Throttle` + **Stateful `15%` Rebalance Band** (`-56%` trade noise, OOS MAR `1,29 → 1,52`) + `Engine 2` Idle Carry Gate + opsi `--bear-gold` (`PAXGUSDT`).
- **`[3]` Macro Liquidity Trinity & Credit Stress HUD:** FRED (`WALCL − TGA − RRP`, `US 2Y`, `HY OAS`) + Yahoo (`DXY`, `HYG/IEF` Credit Spread Proxy, `^VIX`, `^NDX` — *Early Credit Crack vs Peak VIX Climax*, pasif non-intrusif).
- **`[4]` Options & Smart Money Radar:** Deribit `DVOL` & `15–45D OTM Put-Call Skew` + Wyckoff `CMF 30D` + DefiLlama Stablecoins + OKX Retail `L/S`.
- **`[5]` Confluence Intelligence (`v2.5.0`):** Real-time BTC *Supply in Profit/Loss %*, *Crypto Fear & Greed*, *Composite Sentiment*, *Short-Squeeze Risk Gauge*, **Whale Flow Monitor** (*Exchange Reserve 7D/14D + Coinbase Premium*), **US Spot BTC ETF Daily Flow HUD** (`Bitbo` `$M` harian + streak), dan **Chasing vs Technical Bounce Detector (`0/4–4/4` + OKX OI & Spot Taker)** dengan alert Telegram otomatis saat tembus `4/4 REAL CHASING BREAKOUT`.
- **`scorecard_audit.mjs` (Offline):** Skrip audit akurasi *forward-paper* berkala atas `journal_master_v2.csv`.

---

## Setup Cepat (2 Langkah)

### 1. Pasang Secret Telegram di Repo Ini
Buka **Settings → Secrets and variables → Actions → Secrets → New repository secret**:
- `TG_BOT_TOKEN` = token bot Telegram kamu
- `TG_CHAT_ID` = chat ID Telegram kamu

*(Opsional)* Di tab **Variables** (bukan Secrets), kamu bisa atur:
- `CAPITAL` (default `10000`)
- `INVEST_PCT` (default `50`)
- `TRADE_PCT` (default `50`)
- `BEAR_GOLD` (`true` untuk aktifkan rotasi 50% idle ke `PAXGUSDT` saat emas uptrend, default `false`)

Untuk tes langsung: buka tab **Actions → `btc-master-v2-bot` → Run workflow → centang `force_notify = true`**.

### 2. (Opsional, Direkomendasikan) Pemicu Tepat Waktu via `cron-job.org` (Gratis)
Cron bawaan GitHub kadang *delay* di jam sibuk. Supaya selalu tepat di `00:05, 04:05, 08:05, 12:05, 16:05, 20:05 UTC`:
1. Buat *Fine-grained Personal Access Token* di GitHub (`Settings → Developer settings → Fine-grained tokens`):
   - Repository access: **Only select repositories → `btc-master-bot`**
   - Permissions: **Actions → Read and write**
2. Di **[cron-job.org](https://cron-job.org)** (gratis), buat 1 cronjob:
   - **URL:** `https://api.github.com/repos/hanneslowan-max/btc-master-bot/actions/workflows/btc-master-bot.yml/dispatches`
   - **Method:** `POST`
   - **Schedule:** Every day at hours `0, 4, 8, 12, 16, 20`, minute `5` (Timezone: **UTC**)
   - **Headers:**
     - `Authorization: Bearer <GITHUB_FINE_GRAINED_TOKEN>`
     - `Accept: application/vnd.github+json`
     - `Content-Type: application/json`
   - **Body:** `{"ref":"main"}`
3. *Anti-Duplicate Guard:* Jika `cron-job.org` sudah memicu bar `4H` terbaru, fallback `schedule` GitHub otomatis mendeteksi `new_bar_logged = false` dan **tidak mengirim duplikat Telegram**.

---

## Jalankan Lokal
```bash
node btc_master_engine.mjs --capital=10000 --invest=50 --trade=50
node btc_master_engine.mjs --capital=10000 --bear-gold
python3 ihsg_bandar_alert.py --force
```

---

## Modul Terisolasi: IHSG Bandar Siap Terbang Alert (`ihsg-bandar-alert.yml`)
- **Terisolasi 100% dari bot BTC** (`permissions: contents: read`, `concurrency` terpisah, Python 3.12 *stdlib only* tanpa API key).
- Menggunakan **bot Telegram yang sama** (`TG_BOT_TOKEN` & `TG_CHAT_ID`) dengan jadwal otomatis **Senin–Jumat 16:35 WIB (`09:35 UTC`)** pasca-closing BEI.
- **Anti-Spam Pintar:** Hanya mengirim Telegram jika ada **Breakout Valid baru** (`Close > Prior 20D High`, `Vol ≥ 1.5x`, `DayChg ≤ +12%`, KSEI *Scrip-Adjusted* bersih), **perubahan Rezim IHSG** (`^JKSE` vs `SMA50/SMA200`), **rilis KSEI bulanan baru**, kandidat `COILED` baru, **rekap mingguan Jumat**, atau manual `workflow_dispatch` (`force_notify=true`). Otomatis diam saat hari libur BEI.

