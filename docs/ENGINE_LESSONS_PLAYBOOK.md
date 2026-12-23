# Buku Pelajaran Empiris Lintas Siklus — BTC Quant Engine Suite (`2014–2026`)

Dokumen ini mencatat seluruh hukum mikrostruktur & *orderflow* lintas siklus yang telah dibuktikan secara kausal (*zero-lookahead*, *out-of-sample walk-forward*) dan ditanamkan langsung ke dalam ke-4 engine produksi:
1. **`btc_master_engine.mjs` (`v2.10.0`)** — HTF Investasi Siklus (`Book 1`), Position Trade (`Book 2`), *Top Distribution Radar*, *Bear Market Radar*, & *Pre-Pump Ignition Radar*.
2. **`btc_ltf_alert.mjs` (`v1.18.0`)** — Auto-Regime `8H` Swing Bottom (`BULL_SWING_MODE` vs `BEAR_SWING_MODE`), `12H` Local Top Radar, **Bear-Pump Bart + Origin-Retest Absorption Radar**, **Mon–Tue `Weekly Open` Fakeout Radar**, & **Intra-Range Wave-2 Higher-Low Sweep Radar**.
3. **`btc_ltf_engine.mjs` (`v1.3.0`)** — *Risk Shield*, Kerucut Volatilitas Terkalibrasi, *First-Passage Barrier Race*, & *Squeeze/Chop Fakeout HUD*.
4. **`btc_scalp_engine.mjs` (`v1.1.0`)** — `15m` Trigger + `1H/4H` Anchor + **Global Session Liquidity Guard (`7/7`)** Two-Way (`LONG` & `SHORT`) *Net-of-Fee Orderflow Scalper*.

---

## Pelajaran #1 — Hukum Pemisahan Valuasi Akumulasi Siklus vs Orderflow Distribusi Aktif
- **Bukti Empiris (`2011–2026`):** Ketika indikator siklus 4-tahunan masuk ke Zona Akumulasi (`Book 1 MVRV < 1.00` = `DEEP_VALUE_ACCUM`, atau `Alphractal ADCI < 30`), harga memang berada di zona murah historis untuk mulai cicil spot jangka panjang (DCA), **tetapi bukan berarti bottom absolut langsung terbentuk hari itu juga** (historis masih bisa goyang `-14%` s/d `-52%` selama `10–104` hari).
- **Aturan Engine:**
  - `Book 1 Invest` boleh mencicil spot berdasarkan valuasi (`MVRV < 1.00` -> `45%`, `MVRV < 0.85` -> `60%`).
  - `Book 2 Trade` & `Swing/Scalp` **dilarang all-in/leverage** selama `Wyckoff Smart Money Phase` masih `NET_DISTRIBUTION` dan `Coinbase Premium` masih negatif deras; wajib menunggu konfirmasi serapan *orderflow* nyata.

---

## Pelajaran #2 — Hukum ”Bart Simpson” pada Pump *Short-Squeeze* di Bear Market (`17/17 = 100%`, `2020–2026`)
- **Bukti Empiris (`71` Pump Mendadak `>= +6.5%` dlm `<= 12 Jam` di Rezim Bear `< 200D EMA`, `2019–2026`):**
  - Jika pump mendadak `>= +6.5%` terjadi di dalam Bear Market (`Close < 200D EMA` & `50D < 200D`), lalu:
    1. **Tertolak di bawah `20-Day EMA` (`4H EMA120`)** dengan ekor atas (*pullback* `<= -1.8%` dari pucuk), **DAN**
    2. **Institusi AS tidak ikut mengejar (`Coinbase Premium <= -3.0 bps`)** sementara OI perp sempat turun (*short-covering*) lalu naik lagi saat harga turun dari pucuk (*late FOMO longs terjebak + whale buka short*):
    - **`13 dari 17` (`76.5%`)** pucuk tersebut langsung mengunci *Local Top* (tidak tertembus `+1%` dalam 7 hari).
    - **`17 dari 17` (`100.0%` — tanpa satu pun pengecualian!)** kembali turun menghapus kenaikan pump-nya menuju **Zona Pangkal Pra-Pump** dalam **`<= 7 hari`**.
  - **Kelompok Kontras (`N = 6` — Pump Valid):** Sebaliknya, jika pump serupa didukung **belanja Coinbase AS (`Coinbase Premium >= +1.0 bps`)** DAN **close `4H` bertahan kuat di atas `20-Day EMA`**, **`83.3%` (`5/6`)** lanjut menembus pucuk lebih tinggi dalam 7 hari dan **`100%` (`6/6`)** berakhir hijau pada hari ke-14 (median `+8.8%`).

---

## Pelajaran #3 — Hukum ”Jeroan SERAP vs BOCOR” Saat Harga Kembali ke Pangkal Pra-Pump (`30 Jun & 13 Jul 2022` vs `10 Jun 2022 & 3 Des 2026`)
Ketika pola Bart (Pelajaran #2) selesai mengembalikan harga ke **Zona Pangkal Pra-Pump (`>= 75%` retrace)**, masa depan harga ditentukan oleh **4 Sinyal Jeroan** (ditanamkan di `evaluateBearPumpBartWatch` pada `btc_ltf_alert.mjs`):

| Pilar Jeroan di Titik Awal Pra-Pump | **🟢 DISERAP AS → Reli Gelombang Ke-2**<br>*(Contoh: `30 Jun 2022 $18.6k -> $22.5k`, `13 Jul 2022 $18.9k -> $24.2k`, `7 Jun 2026 $61.7k -> $67.3k`)* | **🔴 BOCOR → Lanjut Waterfall Crash**<br>*(Contoh: `10–13 Jun 2022 $29.2k -> $17.6k`, `1 Feb 2026 $78k -> $60k`, `3 Des 2026 $55k -> $40.8k`)* |
| :--- | :--- | :--- |
| **1. Diskon Makro Bear (`Ratio vs 200D EMA`)** | **`<= 0.82x 200D EMA`** (sudah masuk zona diskon elastis / siklus bawah) | **`> 0.82x 200D EMA`** (*Bear No-Man's-Land* — selalu dilarang tangkap pisau jatuh) |
| **2. Institusi AS (`Coinbase Premium`)** | **Menyerap & Membaik:** `CB Prem >= -7.5 bps` serta membaik **`>= +3.5 bps`** dari diskon terendah (AS menadah kepanikan) | **Makin Ambles:** `CB Prem <= -10 bps` s/d `-30 bps` (institusi AS ikut mengguyur spot) |
| **3. Posisi Leverage (`Perp Funding`)** | **Dingin / Negatif (`<= +0.0005%` s/d negatif):** long FOMO sudah bersih tercuci, *late-shorters* terjebak di lantai | **Tetap Positif (`>= +0.005%`):** ritel masih ngotot *buy the dip* pakai leverage |
| **4. Struktur & `Spot Taker Delta`** | **Wyckoff Spring / Bertahan (`Low >= 0.975x` pangkal, `Close >= 0.995x`)** + **`SpotΔ` berbalik hijau (`>= +80 BTC/1H` atau `>= +120 BTC/4H`)** | **Full Close Jebol (`< 0.985x` pangkal)** dengan candle merah + `SpotΔ` merah pekat (`-1,500` s/d `-3,500 BTC/4H`) |

---

## Pelajaran #4 — Hukum Pemisahan Mesin Swing Bull vs Bear (`v1.16.0`)
- **Bull Market (`50D >= 200D EMA` atau `Close >= 200D EMA`):** Beli koreksi `-10.5%` dari puncak 21D pada konfirmasi *Higher-Low 4H* + `SpotΔ 8H` positif, kawal dengan *uncapped trailing stop* `4H Supertrend(10,3)` setelah profit `>= +7%` (horizon `14–30 hari`).
- **Bear Market (`Death Cross` & `< 200D EMA`):** Blokir seluruh area *Bear No-Man's-Land* (`> 0.82x 200D EMA`). Hanya eksekusi **Wave-2 Wyckoff Spring** di diskon elastis (`<= 0.82x 200D EMA`), dan **wajib bungkus TP penuh di `+8%`–`+9%` (magnet `20D EMA`) atau saat `4H RSI >= 65`** — dilarang memakai trailing stop lambat di bear market!

---

## Pelajaran #5 — Hukum *Squeeze Coil* & Kejutan Berita Eksogen
- Penyempitan volatilitas ekstrem (`30m/1H Bollinger Band Width <= p10–p20` = `SQUEEZE_COIL`) mendeteksi **waktu siap meledaknya harga**, tetapi **bukan arahnya**.
- Menebak *breakout* `15m` atau *Squeeze Coil* tanpa dislokasi memiliki tingkat *fakeout wick* **`> 55%`** (`OOS PF 0.52–0.74` setelah fee `0.12%`) sehingga diblokir permanen.

---

## Pelajaran #6 — Hukum Fee-Barrier `±2.45%` & Rezim Sesi Likuiditas Global pada Scalping 15 Menit (`v1.1.0`)
- **Fee-Barrier `±2.45%`:** Scalping `15m` wajib menunggu dislokasi **`>= 20x` fee (`<= -2.45%` dari `1H EMA20` untuk `LONG_LIQ_SNAP`)**, dan untuk **`SHORT_OFFSHORE_FADE`** wajib searah **`4H Supertrend DOWN` + `Coinbase AS jualan <= -2.4 bps` + `Funding >= -0.0025%`**.
- **Pelindung Sesi Likuiditas Global (Gerbang #7 — `2022–2026` IS & OOS Validated):**
  - **`21:00–08:00 UTC` (`04:00–15:00 WIB` — *PRIME Off-Wall-Street & Asia*):** Saat ETF spot AS, meja CME, & London tutup, dislokasi `±2.45%` didominasi *stop-hunt* derivatif buku tipis -> **`WR 66.7%` (`OOS 83.3%`), `PF 2.52` (`OOS 4.94`), `SumNet +19.09%`** (grade **`A+ PRIME`**).
  - **`08:00–17:00 UTC` (`15:00–00:00 WIB` — *London Open & Wall Street Macro/ETF Cash Open*):** Dislokasi tajam dipicu arus kas institusi/ETF/rilis CPI-NFP yang terus melindas posisi lawan arus (**`PF 0.83`, IS `PF 0.86`, OOS `PF 0.75`, London `PF 0.47`**) -> **diblokir otomatis oleh Gerbang #7**, meningkatkan performa total 5 tahun Scalp Engine ke **`WR 62.5%, PF 1.77, OOS WR 81.0% PF 4.69, MaxDD -5.74%`**.

---

## Pelajaran #7 — Hukum Asimetri Magnet `Weekly Open` Senin–Selasa (`evaluateWeeklyOpenFakeout`, `v1.18.0`)
- **Kontrol *Symmetric First-Passage* (`2018–2026`):**
  - **Sisi Bawah (Mitos):** Membeli buta hanya karena harga turun di bawah `Weekly Open` pada hari Senin–Selasa adalah **koin 50:50 (`46.2%–51.6%` *first-passage*, `PF = 0.83`)** — dilarang dijadikan sinyal beli mandiri.
  - **Sisi Atas (Valid IS & OOS):** Ketika harga loncat `+2.0% s/d +7.5%` **di atas** `Weekly Open` pada Senin–Selasa (`5–48 jam` pertama minggu, tanpa sapuan bawah `> 1.8%` lebih dulu) lalu muncul penolakan candle `1H` merah dengan `Spot Taker Delta < 0` dan **`Coinbase Premium <= -2.0 bps` (AS tidak ikut beli)**, harga ditarik turun kembali menuju magnet `Weekly Open` (**`N = 56`, `PF = 1.43`, Net `+23.5%`; dengan `Hot Funding >= +0.01%` `PF = 1.77`; di Bear `< 200D EMA` `68.2%` menyentuh `Weekly Open` `PF = 1.58`**).

---

## Pelajaran #8 — Hukum *Intra-Range Wave-2 Higher-Low Sweep + Spot Absorption* (`evaluateIntraRangeW2Sweep`, `v1.18.0`)
- **Bukti Empiris (`69,890` bar `1H`, `2019–2026`):**
  - *Naked Swing Failure Pattern / SFP* (sekadar tusukan ekor candle di bawah *swing low* tanpa filter struktur & *orderflow*) **terbukti rugi lintas siklus (`1H PF 0.83`, `4H PF 0.70`, `Sub-Low Naked PF 0.63`)** karena ekor pertama `~65%` disapu ulang.
  - Setup *stop-hunt* berubah menjadi *edge* tajam (**`WR 60.0%` pada target `2.0R`, `PF = 2.58`, positif di IS & OOS**) **hanya jika 4 syarat terpenuhi serentak**: (1) bertahan **Higher-Low** di atas lantai kapitulasi utama `4–21 hari` sebelumnya (yang sudah sempat memantul `>= +6%`), (2) menyapu tipis `0.10%–1.80%` di bawah *sub-low* antara (`12H–4D`) dan tutup `1H` kembali di atasnya, (3) `Perp Funding` dingin/negatif (`<= +0.005%`), serta (4) **`1H Spot Taker Delta > 0`** (pembeli spot riil menyerap likuidasi *late longs*).

---

## Daftar Permanen Konsep Populer CT yang Ditolak (*Falsified Out-of-Sample*)
1. **CME Weekend Gap Fill (`Friday 21:00 UTC Close`):** *First-passage* tutup gap duluan hanya `48.5%` (saat *weekend pump*, fade `PF 0.58`) dan `40.9%` (saat *weekend dump* — `59.1%` malah lanjut jebol).
2. **Untapped Equal Highs (`EQH`) Magnet:** Peluang tersentuh 5 hari `61.6%` vs level acak jarak sama `64.5%` (*Lift* `-2.9%` — murni ilusi volatilitas).
3. **Fibonacci Golden Pocket (`0.50–0.65`) Pullback:** `N = 84`, `WR 40.5%`, `PF = 0.71` (`-46.9%`; Bull `PF 0.58`, Bear `PF 0.87`).
4. **Seasonality *"90% Longs 2nd Half of Dec"*:** Di BTC `2021–2025` tutup merah `5/5` tahun berturut-turut (`0%` win rate).
5. **Geser SL Cepat ke *Breakeven* `@ +1.0%` / *Stagnation Cut `2.5h`* pada `15m Scalp`:** Memangkas profit bersih dari `+16.7%` ke `+6.9%–9.7%`.

