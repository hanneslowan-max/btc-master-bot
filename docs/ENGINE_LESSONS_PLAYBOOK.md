# Buku Pelajaran Empiris Lintas Siklus — BTC Quant Engine Suite (`2014–2026`)

Dokumen ini mencatat seluruh hukum mikrostruktur & *orderflow* lintas siklus yang telah dibuktikan secara kausal (*zero-lookahead*, *out-of-sample walk-forward*) dan ditanamkan langsung ke dalam ke-4 engine produksi:
1. **`btc_master_engine.mjs` (`v2.10.0`)** — HTF Investasi Siklus (`Book 1`), Position Trade (`Book 2`), *Top Distribution Radar*, *Bear Market Radar*, *Pre-Pump Ignition Radar*, & *Deribit Active-Band Max Pain / Gamma-Pin HUD*.
2. **`btc_ltf_alert.mjs` (`v1.25.0`)** — Auto-Regime `8H` Swing Bottom (`BULL_SWING_MODE` vs `BEAR_SWING_MODE`), `12H` Local Top Radar, **Bear-Pump Bart + Origin-Retest Absorption**, **Mon–Tue `Weekly Open` Fakeout (`OOS PF 2.13`)**, **Intra-Range Wave-2 Higher-Low Sweep (`PF 2.58`)**, **Genuine Spot Buying Return**, **Short-Reloading Squeeze Shield & Post-Squeeze Exhaustion (`OOS PF 2.61`)**, **Deribit 36H Expiry Gamma-Pin**, **Trapped Underwater Late-Shorts BE-Exit Detector (`OOS 90.9% / Bear 100% Sweep`)**, **Trapped Underwater Late-Longs Rinse/BE-Exit Detector (`IS 75.0% / OOS 77.8% Rinse, Short OOS PF 2.96`)**, **9-Venue Funding Breadth / Broad Negative Contagion Squeeze (`IS PF 1.44 / OOS PF 1.49–1.60`)**, & **4H Bear Relief-Rally M-Top Breakdown + US Coinbase Divergence & `4H Supertrend` Bifurcation (`IS PF 3.08–5.04 / OOS PF 2.49–2.59`)**.
3. **`btc_ltf_engine.mjs` (`v1.3.0`)** — *Risk Shield*, Kerucut Volatilitas Terkalibrasi, *First-Passage Barrier Race*, & *Squeeze/Chop Fakeout HUD*.
4. **`btc_scalp_engine.mjs` (`v1.1.0`)** — `15m` Trigger + `1H/4H` Anchor + **Global Session Liquidity Guard (`7/7`)** Two-Way (`LONG` & `SHORT`) *Net-of-Fee Orderflow Scalper*.

> **⚠️ ATURAN TATA KELOLA MUTLAK #0 & #4 (CEK CATATAN DULU, WAJIB BACKTEST KAUSAL, & AUTO-CATAT/AUTO-SYNC):**
> 1. **Cek Catatan Dulu:** Selalu rujuk dokumen ini terlebih dahulu agar tidak mengulang riset historis yang angkanya sudah tervalidasi di bawah.
> 2. **Wajib Backtest Kausal:** Dilarang merekomendasikan aturan/indikator/klaim di luar ke-4 engine produksi **sebelum menjalankan *backtest* trading kausal (*zero-lookahead* `f >= t_entry + 1`, bersih biaya `12 bps`, uji *In-Sample* & *Out-of-Sample* walk-forward, filter `Coinbase Premium` & `SpotΔ`)**.
> 3. **Auto-Catat & Auto-Sync:** Setiap kali *backtest* kausal baru menemukan pelajaran penting atau mematahkan mitos baru yang belum ada di sini, **wajib langsung dicatat ke file ini, disinkronkan *byte-for-byte* (`sha256sum`), diverifikasi unit test/canary, dan di-*commit & push* otomatis ke `btc-master-bot` & `btc-analysis` tanpa menunggu diminta user**.

---

## Pelajaran #1 — Hukum Pemisahan Valuasi Akumulasi Siklus vs Orderflow Distribusi Aktif
- **Bukti Empiris (`2011–2026`):** Ketika indikator siklus 4-tahunan masuk ke Zona Akumulasi (`Book 1 MVRV < 1.00` = `DEEP_VALUE_ACCUM`, atau `Alphractal ADCI < 30`), harga memang berada di zona murah historis untuk mulai cicil spot jangka panjang (DCA), **tetapi bukan berarti bottom absolut langsung terbentuk hari itu juga** (historis masih bisa goyang `-14%` s/d `-52%` selama `10–104` hari).
- **Aturan Engine:**
  - `Book 1 Invest` boleh mencicil spot berdasarkan valuasi (`MVRV < 1.00` -> `45%`, `MVRV < 0.85` -> `60%`).
  - `Book 2 Trade` & `Swing/Scalp` **dilarang all-in/leverage** selama `Wyckoff Smart Money Phase` masih `NET_DISTRIBUTION` dan `Coinbase Premium` masih negatif deras; wajib menunggu konfirmasi serapan *orderflow* nyata.
  - **Jejak *Smart Whales* vs *Trapped Whales* & Survivorship Altcoin Siklus:** Mengejar *Wave-1 On-Chain Exchange Outflow* saat volume masih tinggi maupun *Wave-1 Spot Buying* awal gagal secara kausal (**`PF = 0.41, OOS WR 0%`** dan **`PF = 0.23`** — banyak paus pasif ikut nyangkut); akumulasi Wyckoff yang matang wajib ditandai **pengeringan volume `4H` `-70%..-76%`** + serapan Spot konsisten + `Pre-Pump Ignition` (contoh `14–16 Agu 2026`: `17/17` bar Spot hijau & volume `-76.5%`). Untuk alokasi siklus lintas koin (`Bear Bottom 2022 -> Puncak 2025`), hanya **`4 dari 36` (`11.1%`)** altcoin yang mengalahkan kenaikan BTC (`7.58x`), sementara **`88.9%` kalah dari BTC**.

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

## Pelajaran #7 — Hukum Asimetri Magnet `Weekly Open` Senin–Selasa (`evaluateWeeklyOpenFakeout`, `v1.20.0`)
- **Kontrol *Symmetric First-Passage* (`2018–2026`):**
  - **Sisi Bawah (Mitos):** Membeli buta hanya karena harga turun di bawah `Weekly Open` pada hari Senin–Selasa adalah **koin 50:50 (`46.2%–51.6%` *first-passage*, `PF = 0.83`)** — dilarang dijadikan sinyal beli mandiri.
  - **Sisi Atas + Pelindung *Anti-Crowded-Short* (Valid IS & OOS):** Ketika harga loncat `+2.0% s/d +7.5%` **di atas** `Weekly Open` pada Senin–Selasa (`6–48 jam` pertama minggu, tanpa sapuan bawah `> 1.8%` lebih dulu), muncul penolakan candle `1H` merah dengan `Spot Taker Delta < 0`, **`Coinbase Premium <= -2.0 bps`**, **DAN `Funding > +0.0020%`** (membuang klaster *crowded-short* `IS PF 0.58`), harga ditarik turun kembali menuju magnet `Weekly Open` (**`IS PF = 1.02`, `OOS 2024–2026 PF = 2.13` (`+16.39%` net)**).

---

## Pelajaran #8 — Hukum *Intra-Range Wave-2 Higher-Low Sweep + Spot Absorption* (`evaluateIntraRangeW2Sweep`, `v1.18.0`)
- **Bukti Empiris (`69,890` bar `1H`, `2019–2026`):**
  - *Naked Swing Failure Pattern / SFP* (sekadar tusukan ekor candle di bawah *swing low* tanpa filter struktur & *orderflow*) **terbukti rugi lintas siklus (`1H PF 0.83`, `4H PF 0.70`, `Sub-Low Naked PF 0.63`)** karena ekor pertama `~65%` disapu ulang.
  - Setup *stop-hunt* berubah menjadi *edge* tajam (**`WR 60.0%` pada target `2.0R`, `PF = 2.58`, positif di IS & OOS**) **hanya jika 4 syarat terpenuhi serentak**: (1) bertahan **Higher-Low** di atas lantai kapitulasi utama `4–21 hari` sebelumnya (yang sudah sempat memantul `>= +6%`), (2) menyapu tipis `0.10%–1.80%` di bawah *sub-low* antara (`12H–4D`) dan tutup `1H` kembali di atasnya, (3) `Perp Funding` dingin/negatif (`<= +0.005%`), serta (4) **`1H Spot Taker Delta > 0`** (pembeli spot riil menyerap likuidasi *late longs*).

---

## Pelajaran #9 — Hukum *Active Short-Reloading Squeeze* vs *Post-Squeeze Exhaustion* & *Gamma-Pin Expiry Deribit* (`v1.20.0`)
- **1. Jebakan Nge-Short Terlalu Cepat Saat *Shorters* Baru Menumpuk (`evaluateShortReloadGuard` & Kalibrasi `evaluateShortWashout`):**
  - **Bukti Empiris (`2019–2026`, IS & OOS):** Ketika harga naik (`>= +1.6%/12H` atau `>= +2.2%/24H`) dengan dorongan `SpotΔ` / `OI` positif **sementara `Perp Funding` justru tertekan dingin/turun (`<= +0.0035%` atau `Next FR <= 0.0015%` & turun — tanda *shorters* baru terus masuk melawan kenaikan)**:
    - Nge-fade/short pada penolakan `1H` pertama **selalu merugi lintas siklus (`IS PF 0.88`, `OOS PF 0.77`; dan selama funding masih di bawah netral `< +0.0085%`, `OOS PF = 0.37`)**, karena **`68.7%–76.9%`** kasus menyapu naik `+2.0%` lebih dulu menuju `20D EMA` (`75.0%` tersentuh saat dekat, median ekstra sapuan `+1.86%`).
    - **Jangan Kejar *Buy/Long* di Tengah Squeeze:** Mengejar *Long* setelah pump Bear `+1.8%..+2.5%` saat funding dingin juga **terbukti gagal di OOS `2024–2026` (`N = 46`, `WR 41.3%`, `PF = 0.58`)** — gunakan radar ini murni sebagai **perisai penahan *short* terlalu dini**, bukan sinyal FOMO *long*.
  - **Momen Valid *Shorters* Resmi Habis Terbilas (`POST_SQUEEZE_SHORTS_FLUSHED_FADE`):**
    - Di rezim Bear (`< 200D EMA`), baru setelah reli `1H` jenuh beli (`max6 RSI14 >= 62`), **`Funding` pulih/lompat panas `>= +0.0085%`** (bukti *shorters* sudah kapitulasi), **`Coinbase Premium <= -3.0 bps`** (institusi AS tetap menolak), dan candle `1H` tutup merah dengan `SpotΔ < 0` -> **`OOS 2024–2026 First-Passage -2.0% = 80.0%, WR 71.4%, PF = 2.61`**.
    - **Plafon Sisa Napas *Murni Squeeze* Tanpa Spot AS (`N = 131`, saat `4H ST DOWN`, `OI` sudah mulai kempis, `Funding >= +0.005%`, & `CB <= -6.0 bps`):** Sisa ekstensi naik murni dari likuidasi *swing-shorters* tanpa belanja Spot AS memiliki **median `12J = +0.99%` & `24J = +1.28%`** (**batas kuat `p75`: `12J = +2.16%`, `24J = +2.92%`**; `68.7%` kehabisan bensin sebelum `+2.2%`).
- **2. Jendela `36 Jam` *Gamma-Pin* & *Active-Band Max Pain* Jelang *Monthly / Quarterly / Yearly Expiry* Deribit (`evaluateOptionsExpiryPin`):**
  - **Bukti `95` Expiry Bulanan/Kuartalan/Tahunan vs `94` Jumat Pertengahan Bulan (`2019–2026`, konsisten di IS & OOS):** Dalam `<= 36 jam` sebelum Jumat Terakhir pukul `08:00 UTC` (`15:00 WIB`), rentang harga menyempit **`-11.9%`** (`6.74%` vs `7.65%`) dan tingkat *fakeout breakout* kembali ke dalam *range* sebelum *settlement* naik ke **`67.9%` (atas)** dan **`56.8%` (bawah)**.
  - Selalu gunakan **`Active-Band Max Pain` (`±25%` dari harga spot)** + koridor **`Put Wall` bawah vs `Call Wall` atas**, karena *Full-Chain Max Pain* pada *Quarterly/Yearly Expiry* terdistorsi strike warisan siklus sebelumnya.

---

## Pelajaran #10 — Hukum *Trapped Underwater Late-Shorts at Drop Lows* / Detektor *Short Exit-BE* Pra-Pump (`evaluateTrappedLateShorts`, `v1.21.0`)
- **Mengapa Funding Saja Buta Sebelum Pump (`Blind Spot` Rumus Clamp `+0.0100%`):**
  - Rumus *Funding Rate* bursa (`F = Premium + clamp(0.01% - Premium, -0.05%, +0.05%)`) mengunci *funding* tetap di **`+0.0100%`** selama *perp premium* berada di antara `-40 bps` s/d `+50 bps`. Akibatnya, ratusan juta dolar *late shorts* bisa masuk menyerbu dasar koreksi (`$46.1k–$46.9k` pada `23 Des 2026`) **tanpa menggeser *funding* dari `+0.0100%`**, dan sebelum harga mulai memantul `>= +1.6%/12H`!
- **Bukti Empiris (`56,900+` bar `1H` Coin-OI + Perp Taker Delta + Spot Delta, `2020–2026`, IS `2020–2023` vs OOS `2024–2026`):**
  - Ketika terjadi koreksi lokal `2.0%–8.5%` yang masih bertahan **Higher-Low** di atas dasar `72 jam` sebelumnya, lalu:
    1. **Coin-OI melonjak `>= +3.0%` ke dalam lembah koreksi** disertai **`>= 3–4` candle `1H` di mana *Perp Taker* agresif jualan sambil menambah OI (`PerpΔ < 0` & `ΔOI > 0`)**,
    2. Harga memantul `>= +1.0%` dari titik terendah dan **bertahan `>= 4 jam` berturut-turut di atas `OI-Weighted Short Entry VWAP`** (*shorters* resmi nyangkut di bawah air / *time-based trap*),
    3. Muncul hukuman awal pada candle hijau kecil (`Close > Open` dengan `ΔOI < 0` atau bantingan `PerpΔ` gagal menembus VWAP) yang ditopang **`3H SpotΔ > 0`**:
  - **Hasil Out-of-Sample (`2024–2026`):**
    - **`90.9%` (`10/11` OOS; `100.0%` `6/6` di OOS Bear Market; `70.7%` di IS `2020–2023`)** menyapu naik ke kantong likuidasi di atas puncak pra-drop (`immediate_liq_pocket_usd`, misal `$47,497` pada `23 Des 2026 22:00 UTC` saat `@astronomer_zero` *exit* BE di `$47,069`) **sebelum** menembus dasar lembah!
    - Menahan posisi *Short* melawan sinyal ini menghancurkan *expectancy* (**`OOS Stay-Short WR 18.2%, PF = 0.28`; `OOS Bear WR 0%, PF = 0.00`**) -> **Wajib *Exit Short di Breakeven (BE)* & cabut *limit short* dekat di atasnya**, sementara *Intraday Long* ketat ke kantong likuidasi juga positif di kedua rezim (**`IS PF 1.21`, `OOS WR 63.6%–81.8%, PF 1.33–1.75`**).

---

## Pelajaran #11 — Hukum Asimetri *Trapped Underwater Late-Longs at Rally Highs* / Detektor *Long Rinse & BE-Exit* (`evaluateTrappedLateLongs`, `v1.22.0`)
- **Asimetri Fundamental BTC antara *Trapped Shorts* vs *Trapped Longs* (`56,013` bar `1H` `2020–2026`, IS `2020–2023` vs OOS `2024–2026`):**
  - *Trapped Late-Shorts* (Pelajaran #10) tersapu baik di Bull maupun Bear karena *drift* sekuler spot BTC. Sebaliknya, pada sisi atas (*Trapped Late-Longs*), **membalik rumus secara simetris buta tanpa filter institusi AS terbukti rugi untuk posisi *naked short* di Bull Market (`IS Bull Short PF 0.39–0.80`, `Stay-Long PF 1.83–2.75`)** karena belanja spot Coinbase AS menolong *perp longs* yang sempat nyangkut.
  - Selain itu, lonjakan OI di pucuk yang **sudah langsung terlikuidasi (*flushed*) pada jam pertama penurunan** kehilangan bahan bakar bilasannya (`IS 2022–2023 PF 0.52`); bahan bakar bilasan *long* hanya meledak apabila **OI yang nyangkut di pucuk masih mengendap belum terlikuidasi (*unflushed retention*)**!
- **6 Syarat Kausal *Hollow Perp Late-Long Trap* yang Valid di `IS` & `OOS` (`evaluateTrappedLateLongs`):**
  1. Reli lokal `2.0%–8.5%` dari dasar pra-reli (`locLo`) tertahan membentuk **Lower-High `72 Jam` (`pkHi < hi72 * 0.997`)** di rezim *sub-trend / bear* (`Close < 20D EMA` atau `< 200D EMA`).
  2. **Penolakan Spot Institusi AS (`Coinbase Premium <= -2.0 bps`)** & `Funding >= -0.0025%` (bukan bahan bakar *short-squeeze*).
  3. **Reli Kosong Dipimpin Leverage Perp (`rallyPerpBuy > rallySpotBuy`)** dengan lonjakan **Coin-OI `>= +2.8%` dari basis pra-reli DAN sisa OI saat ini masih mengendap `>= +1.8%` di atas basis pra-reli** (`>= 3` candle `PerpΔ > 0 & ΔOI > 0`).
  4. Harga turun `>= -0.85%` dari pucuk dan **tenggelam `>= 3 jam` berturut-turut di bawah `OI-Weighted Long Entry VWAP`** (zona `60%` atas reli).
  5. Muncul hukuman awal pada candle merah (`Close < Open & ΔOI < 0`) atau serbuan beli Perp gagal menembus VWAP, disertai **`3H SpotΔ < 0`**.
- **Hasil Validasi Lintas Siklus (Setelah Fee `12 bps`):**
  - **In-Sample (`2020–2023`):** **`75.0%`** membilas habis kantong likuidasi di bawah dasar pra-reli (`immediate_liq_pocket_usd` / `locLo`) dalam `<= 36 jam`, **`Stay-Long PF = 0.56`**, **`Intraday Short WR 68.8% (TP1 PF 1.16) / TP2 PF 1.52`** (`Bear+Hollow PF 1.41–1.96`).
  - **Out-of-Sample (`2024–2026`):** **`77.8%` (`7/9`)** membilas kantong likuidasi bawah, **`Stay-Long PF = 0.36`**, **`Intraday Short WR 66.7%, TP1 PF = 2.96, TP2 PF = 2.63`**!
  - **Replay Presisi `15 Des 2026 16:00 UTC` (`@astronomer_zero` *"Late longs went in"*):** Menyala `HIGH_CONVICTION_TRAP` tepat di **`$44,995`** (`pkHi $46,185`, `VWAP Long $45,488`, `OI +7.56%` mengendap `+5.51%`, `CB -12.5 bps`, kantong likuidasi `< $43,675`) -> membilas lurus `-5.53%` ke **`$42,700`** (*"Longs rinsed"*, `Short Net +2.77% s/d +3.01%`)!
  - *(Jika jebakan mikrostruktur terjadi di Bull Trend saat Coinbase AS mendukung `> -2.0 bps`, mesin mengeluarkan status `BULL_SPOT_SUPPORTED_NO_SHORT` — perketat SL Long tanpa membuka Naked Short).*

---

## Pelajaran #12 — Hukum Sebaran Funding Multi-Bursa: *Split Funding (`1–2` Bursa Negatif)* vs *Penularan Penuh (`>= 60%` Bursa Negatif + Spot AS)* (`summarizeMultiVenueFunding` & `evaluateMultiVenueFundingBreadth`, `v1.23.0`)
- **Mekanisme *Clamp* vs *Floating* Lintas `9` Bursa (`OKX`, `Hyperliquid`, `Bitget`, `Gate`, `Deribit`, `HTX`, `Kraken`, `Binance`, `Bybit`; Panel `2020–2026`):**
  - Rumus bunga dasar (`I = +0.01%/8jam`) + *clamp* `±0.05%` pada bursa seperti Binance & Hyperliquid menahan angka funding tetap di `+0.0100%` meskipun basis Perp sudah diskon hingga `-4 bps`, sedangkan bursa *floating* ritel (seperti Bitget, Gate, HTX, OKX) langsung bocor negatif lebih dulu saat *retail late-shorters* mengejar candle merah awal.
- **1. Fase *Split Funding* (`1–2` Bursa Negatif `< 50%`, Mayoritas `>= 55%` Masih Positif dgn `max >= +0.0055%` + `CB Prem <= -3.0 bps`):**
  - **Bukan Sinyal *Short Squeeze*:** Dalam `69` kejadian Panel 7-Bursa (`25` kloning identik pasca-Bear Rally `>= +8%`), **`72.5% – 76.0%`** tetap **menyentuh `-1.5%` ke bawah lebih dulu** (`Win-Rate Naik 24H` hanya `31.9%–32.0%`, median `24H` `-0.90%..-1.00%`). Mengejar *Long* karena tertipu `1–2` bursa negatif terbukti **rugi di `IS (PF 0.65)` maupun `OOS (PF 0.75)`**.
  - **Bukan Pula Sinyal *Market-Short* di Dasar Candle Merah:** Frekuensi *whipsaw* gergaji dua arah (`±1%` bolak-balik dalam 24J) melonjak hampir **2x lipat (`22.4% -> 40.0%–44.6%`)**, sehingga mengejar *market-short* baru di dasar candle merah setelah `1–2` bursa terlanjur negatif hancur terkena sumbu pantulan (**`IS PF 0.71–0.82`, `OOS PF 0.46–0.52` — ditolak sebagai sinyal entry baru!**).
  - **Kalibrasi Engine (`v1.23.0`):** Mematikan alarm palsu `SHORT_SQUEEZE_BUILDING` saat *Split Funding* terjadi di tengah penjualan Spot (`SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW`), sekaligus membebaskan `evaluateWeeklyOpenFakeout` dari blokir palsu `1–2` *outlier* ritel negatif (**`IS PF 2.84` tetap utuh `100%`, sementara `OOS PF` multi-bursa naik dari `1.09 -> 1.85`, `WR 50.0% -> 59.1%`**).
- **2. Fase *Broad Negative Funding Contagion* (Trigger `#25`: `BROAD_FUNDING_CONTAGION_SQUEEZE`):**
  - Pembalikan naik (*short squeeze* sejati) baru terjadi secara konsisten lintas siklus ketika:
    1. Funding negatif **menular ke mayoritas `>= 60%` bursa aktif** (`>= 2/3`, `>= 3/4–5`, `>= 4/6–7`, `>= 6/9`) dengan **`median <= -0.0010%`** setelah koreksi `2.5%–14.0%` dari puncak `72 Jam`, **DAN**
    2. **Coinbase Spot Institusi AS berbalik memimpin positif (`CB Prem >= 0.0 bps`)** disertai **Reclaim `1H` Hijau (`Close > Open`, `Close > Prev 1H High`, `1H SpotΔ > 0`)**.
  - **Hasil Validasi Walk-Forward (Bersih Fee `12 bps`, TP `1.5R`, Maks `24J`):**
    - **Tier 1 (`max <= +0.0065%`, bursa *clamp* ikut turun dari `+0.01%`):** **`IS (2020–2023) WR 52.4%, PF = 1.44` (`Stay-Short PF = 0.55`)** | **`OOS (2024–2026) WR 53.3%, PF = 1.49` (`Stay-Short PF = 0.48`)**.
    - **Tier 2 (Mayoritas *floating* negatif `>= 60%` + `CB >= 0 bps` + Reclaim `1H`):** **`IS PF = 1.27` (`Stay-Short PF = 0.62`)** | **`OOS WR 54.8%, PF = 1.60` (`Stay-Short PF = 0.44`)**.

---

## Pelajaran #13 — Hukum *4H Bear Relief-Rally M-Top Breakdown + US Coinbase Divergence* & Bifurkasi `4H Supertrend` (`evaluateBearMTopRollover`, `v1.25.0`)
- **Taksonomi Puncak Reli Bear Market (`23` Major Bear Relief-Rally Tops `>= +10%`, `2019–2026`, `18,218` Bar `4H`):**
  - **`82.6%` (`19 dari 23`)** puncak pantulan di Bear Market (`2019: 2/2`, `2020: 1/2`, `2021: 1/1`, `2022: 10/13`, `2025: 1/1`, `2026: 4/4` termasuk `9–10 Des 2026 $51,100 -> $42,507`) **tidak jatuh berbentuk huruf V tunggal**, melainkan membentuk **Pola Huruf ”M” Lower-High `4H`**:
    1. Reli `14 hari` `>= +10.0%` mencetak puncak lokal **`Peak 1`** (tertinggi dalam `4 hari`),
    2. Koreksi awal `1.8%–7.0%` membentuk lantai leher (**`Neckline`**),
    3. Pantulan kedua `>= +1.0%` gagal menembus `Peak 1` (**Lower-High `Peak 2`**, selisih `0.15%–4.0%` di bawah `Peak 1`),
    4. Candle `4H` tutup jebol di bawah `Neckline` dengan penjualan Spot bersih (**`4H SpotΔ < 0`**).
- **Filter Penentu Valid vs Jebakan (*US Institutional Coinbase Divergence*, `N = 49` Sinyal Kausal `4H`):**
  - **Kontrol Falsifikasi (Grafik M-Top `4H` saat Institusi AS Masih Beli `CB Prem >= +0.5 bps`, `N = 30`):** **`56.7%` (`17/30`)** memantul naik kembali dan **MENYAPU `Peak 1`**! Nge-short pola huruf ”M” tanpa diskon Coinbase AS **terbukti merugi (`1.5R WR 40.0%, PF = 0.89`)** -> **diblokir otomatis (`BLOCKED_US_COINBASE_BUYING`)**.
  - **Sinyal Tervalidasi (Grafik M-Top `4H` + Institusi AS Jualan `CB Prem <= -2.0 bps`, `N = 14`):**
    - **`78.6%` (`11/14`)** turun minimal **`-4.0%`** lebih dulu dari harga jebol leher, dan **`83.3%` (`10/12`)** turun menguji lantai bawah lebih dulu sebelum ada percobaan menyapu `Peak 1`.
    - **`71.4%` (`10/14`)** mengunci `Peak 1` sebagai puncak final `7 hari` (tidak pernah tersapu; median penurunan `7 hari` **`-7.19%`**).
    - **Walk-Forward Short (Bersih Fee `12 bps`, Stop-Loss wajib di atas `Peak 1 + 0.2%`; SL sempit di atas `Peak 2` ditolak karena `PF 0.82` terkena retest leher):**
      - **Full Sample (`2019–2026`):** `1.0R WR 78.6% (PF = 3.83)` | `1.5R WR 71.4% (PF = 2.90)`.
      - **In-Sample (`2019–2023`):** `1.0R WR 87.5% (PF = 5.04)` | `1.5R WR 75.0% (PF = 3.08)`.
      - **Out-of-Sample (`2024–2026`):** `1.0R WR 66.7% (PF = 2.49)` | `1.5R WR 66.7% (PF = 2.59)`.
- **Hukum Bifurkasi di Lantai `4H Supertrend(10,3)` (*Rekonsiliasi Tesis ”No Shorting Below The Cheese” vs Kembaran `10 Des 2026`*):**
  - Saat penurunan awal `-3%..-4%` dari jebolnya leher M-Top tiba di garis **`4H Supertrend(10,3)`** (sering berimpit dengan *S/R flip* puncak sebelumnya & *crowded negative funding* `>= 50%` bursa):
    1. **Jika `4H Supertrend` BERTAHAN (`dir` tetap `UP`, tidak ada close `4H` di bawah garis, `N = 14`):** **`14 dari 14` (`100.0%`!)** memantul balik naik menyapu likuidasi di atas `Peak 1` (*”the cheese”*)! Oleh karena itu, **dilarang keras mengejar *late FOMO market-short* tepat di atas lantai `4H Supertrend`** (`AT_4H_ST_BIFURCATION_NO_LATE_SHORT`).
    2. **Jika `4H Supertrend` PATAH (`4H Close` resmi menjebol garis sehingga `dir` berbalik `DOWN` sementara `CB Prem <= -2.0 bps`, `N = 25` total / `10 Des 2026` & `16 Jun 2026`):** Meskipun `67%–80%` bursa sedang *negative funding* (ramai FOMO short), **`72.0%` (`18/25`, dan `75%–80%` saat `CB <= -2 bps`) TIDAK PERNAH kembali menyapu `Peak 1`** dan langsung longsor (median **`-8.72%`**, contoh `10 Des 2026`: `$51.1k -> break 4H ST $46.4k -> $42.5k`) (`CONFIRMED_CASCADE_4H_ST_BROKEN`). Pada kasus yang tidak langsung terjun di `8 jam` pertama (mantul/konsolidasi dulu `+1.1%..+3.4%`), durasi konsolidasi median sebelum *breakdown* jebol dasar awal adalah **`20–24 jam` (`p25–p75`: `15–50 jam`)**, menuju `-4%` dalam median `44–60 jam` dan `-7%` dalam median `60–120 jam`.

---

## Pelajaran #14 — Anatomi Kronologis *True vs False Bear Cycle Bottom* (`2010–2026`: Hukum Lantai Naik `MVRV`, Kapitulasi `Retail L/S` `+1..+3H`, & Pemulihan `Coinbase Premium` `+10..+13H` Pasca-Low)
- **1. Hukum Monotonik Kenaikan Lantai `MVRV` Siklus 4-Tahunan (`6,009` Hari `CoinMetrics`, `2010–2026`, `4/4 = 100%`):**
  - Seiring pendewasaan kapitalisasi pasar & masuknya modal institusi/ETF, puncak `MVRV` Bull selalu melandai (*diminishing peaks*) **DAN lantai terendah `MVRV` Bear Bottom selalu naik di setiap siklus tanpa satu pun pengecualian**:
    - **Siklus 1 (`2011`):** Peak `MVRV 7.743` -> Bottom **`0.387`** (`$2.22`, menginap `114 hari < 1.0`, `96 hari < 0.85`).
    - **Siklus 2 (`2014–2015`):** Peak `MVRV 5.884` -> Bottom **`0.564`** (`$175.64`, lantai naik `+0.177`; `253 hari < 1.0`, `141 hari < 0.85`).
    - **Siklus 3 (`2018`):** Peak `MVRV 4.717` -> Bottom **`0.690`** (`$3,185`, lantai naik `+0.126`; `134 hari < 1.0`, `72 hari < 0.85`).
    - **Siklus 4 (`2022`):** Peak `MVRV 3.958` -> Bottom Final FTX **`0.754`** (`$15,758`, lantai naik `+0.064`; `179 hari < 1.0`, `47 hari < 0.85` — sedangkan *Bottom Palsu LUNA `18 Jun 2022`* berhenti di `0.840` saat baru `36 hari < 1.0` & `1 hari < 0.85`).
    - **Proyeksi Siklus 5 (`2024–2026`, Peak `MVRV 2.776` Mar '24 / `2.287` ATH Okt '25):** Pelandaian kenaikan lantai (`+0.177 -> +0.126 -> +0.064 -> +0.025..+0.050`) menempatkan zona lantai akhir siklus pada **`MVRV 0.78 – 0.81`** (batas panik ekstrem setara FTX `2022` di **`0.75`**), serta wajib melalui pematangan waktu **`>= 110+ hari` di bawah `MVRV 1.0`** (jangan tertipu *sub-low* awal yang baru `< 40 hari` di bawah `MVRV 1.0` seperti LUNA `Jun 2022` `36 hari` atau `Des 2026` `25 hari` di `0.827`).
- **2. Urutan Waktu (*Lead-Lag Timeline*) 3 Pilar Jeroan Saat *True Cycle Bottom* Terbentuk (`69,875` Jam `Coinbase` & `2,338` Hari `Retail L/S`, `2019–2026`):**
  - **Tahap 1 — Hari `-12` s/d Hari `0` (Menuju Harga Terendah):**
    - **Ritel TIDAK PERNAH berhenti buka Long sebelum bottom:** Justru `0–12 hari` sebelum harga terendah, ritel selalu mencapai puncak nekat tangkap pisau (*catching falling knife*: `Jul 2021` `L/S 2.07` di `H-4`; `Jun 2022` `L/S 1.45` di `H0`; `Nov 2022` `L/S 1.70` di `H-12`; `Des 2026` `L/S 3.29 -> 2.86` di `H-1..H0`).
    - **`Coinbase Premium` tepat di hari harga terendah siklus Bear 4-tahunan masih merah ekstrem** (`21 Nov 2022`: **`-15.71 bps`**, `0.0%` jam hijau; minggu `H0..H+6` rata-rata `-9.48 bps`). *(Pengecualian hanya pada kejatuhan mendadak di luar siklus Bear panjang seperti `13 Mar 2020` `+145.4 bps` & `20 Jul 2021` `+2.28 bps`, di mana AS sudah hijau sejak `7–21 hari` sebelum bottom).*
  - **Tahap 2 — Hari `+1` s/d Hari `+3` SESUDAH Harga Terendah (Kapitulasi & Trauma Ritel):**
    - Begitu jarum terendah menghantam mereka, **`Retail L/S` langsung ambrol ke bawah `1.20` hanya dalam `+1 s/d +3 hari` sesudah bottom** (`21 Jul 2021` `+1H`: `1.70 -> 1.18` lalu `1.02–1.07`; `19 Jun 2022` `+1H`: `1.45 -> 1.11` lalu `0.85–1.02`; `24 Nov 2022` `+3H`: `1.38 -> 1.09` lalu bertahan trauma `1.03–1.08` selama `3 minggu` dasar Desember, bahkan anjlok ke `0.82` nge-short reli awal `Jan 2023`). Jika `Retail L/S` masih bertahan tinggi (`>= 1.75–2.00`) hingga `+20..+30 hari` pasca-low (seperti `Des 2026` `+25H` masih `1.82–1.99`), maka kapitulasi ritel **belum terjadi**.
  - **Tahap 3 — Hari `+10` s/d Hari `+13` SESUDAH Harga Terendah (Pemulihan `Coinbase Premium` AS = Pemisah Mutlak *True vs False Bottom*):**
    - Pada **True Cycle Bottom FTX (`21 Nov 2022`)**, `Coinbase Premium` harian pertama kali berbalik `> 0 bps` pada **`+10 hari` (`1 Des 2022`)** dan rata-rata `7-hari` menembus **`>= 45%` jam hijau pada `+13 hari` (`4 Des 2022`: `55.4%` jam hijau**, lalu minggu ke-3 & ke-4 melonjak ke **`75.6%–83.3%` jam hijau**, rata-rata `1 Des 2022 – 12 Jan 2023` `-0.74 bps` / `46.0%` jam hijau), sementara harga masih menyamping murah `40–50 hari` lagi (`BBW 3.1%–5.2%`) sebelum *breakout*.
    - Sebaliknya pada **False Bottom LUNA (`18 Jun 2022`)** (dan kloningnya `6–30 Des 2026`), hingga **`+25..+28 hari` sesudah low**, `Coinbase Premium` **tetap merah pekat (`-8.60 bps` vs `-8.71 bps`, keduanya hanya `0.8%` jam hijau)** -> gagal mengunci dasar siklus.
  - **Validasi Backtest Kausal (`2019–2026`, Bersih Fee `12 bps`, Hold `30H`):** Membeli secara kausal setelah kombinasi `Diskon <= 0.82x 200D EMA + 7D Funding Dingin (<= +0.003%) + 7D Coinbase Premium Berbalik Positif (>= 0 bps)` menghasilkan **`All PF = 1.84`** dan di era ETF **`OOS 2024–2026 WR 60.0%, PF = 25.25` (`Avg +8.57%`)** — membuktikan trader tidak perlu menebak pisau jatuh di hari ke-`0`, karena konfirmasi aman muncul di hari ke-`+10..+14` saat harga masih menyamping di dasar (`4/4 = 100%` bottom siklus 4-tahunan `2011, 2015, 2018, 2022` selalu *sideways* `2.5–9 bulan` lebih dulu).

---

## Daftar Permanen Konsep Populer CT yang Ditolak (*Falsified Out-of-Sample*)
1. **CME Weekend Gap Fill (`Friday 21:00 UTC Close`):** *First-passage* tutup gap duluan hanya `48.5%` (saat *weekend pump*, fade `PF 0.58`) dan `40.9%` (saat *weekend dump* — `59.1%` malah lanjut jebol).
2. **Untapped Equal Highs (`EQH`) Magnet:** Peluang tersentuh 5 hari `61.6%` vs level acak jarak sama `64.5%` (*Lift* `-2.9%` — murni ilusi volatilitas).
3. **Fibonacci Golden Pocket (`0.50–0.65`) Pullback:** `N = 84`, `WR 40.5%`, `PF = 0.71` (`-46.9%`; Bull `PF 0.58`, Bear `PF 0.87`).
4. **Seasonality *"90% Longs 2nd Half of Dec"* & Efek Pump *"Penutupan Candle Tahunan `30–31 Des`" (`1M/3M/6M/12M`)*:** Paruh ke-2 Des di BTC `2021–2025` tutup merah `5/5` tahun berturut-turut (`0%` win rate), dan `48 jam` terakhir tahun (`30–31 Des`, `2021–2025`) `5/5` tahun bergerak *flat*/kecil (`-0.55%` s/d `+0.51%`).
5. **Geser SL Cepat ke *Breakeven* `@ +1.0%` / *Stagnation Cut `2.5h`* pada `15m Scalp`:** Memangkas profit bersih dari `+16.7%` ke `+6.9%–9.7%`.
6. **FOMO *Long Breakout Chase* di Tengah *Bear Short-Reload Squeeze* maupun *Breakout Long* Atap Range Bear (`+8.6%` s/d `+20%`):** Mengejar *short-reload squeeze* di `OOS 2024–2026` anjlok ke **`WR 41.3%, PF = 0.58`** (`N = 46`). Mengejar *breakout* `4H` di atas atap *range* `3 minggu` Bear Market menuju `+8.6%` (`$50.5k -> $54.85k`) maupun `+20%` (`$60k+`) hancur di **`OOS 2024–2026` (`Exact-TP 0.0%`, `PF = 0.00–0.08`; bahkan saat funding dingin + Spot CVD hijau `PF = 0.25`)**.
7. **Auto-Short Tepat Setelah *Options Expiry Unpin* (`Jumat 15:00 WIB`) atau *Blind Market-Short* Tepat Saat Bel *US Cash Open* (`21:00–21:30 WIB`):** Pasca-expiry peluang langsung turun hanya **`20.0%`**; sedangkan pada jam buka saham/ETF AS di Bear Market, `64.3%` hari melakukan sumbu tipuan ke atas dulu (*Judas swing* `30–90 menit`) sebelum jatuh sehingga *blind short* pra-buka dengan SL sempit `+1.5%` merugi (`OOS PF = 0.62–0.72`).
8. **Nge-Short Simetris Buta *"Trapped Longs"* di Bull Market Tanpa Diskon Coinbase AS (`> -2.0 bps`) atau Setelah OI Sudah Terkuras:** Di Bull Market saat Coinbase AS positif, *Stay-Long PF* mencapai `1.83–2.75` dan *Naked Short PF* hancur ke **`0.39–0.80`**. Short *trapped longs* hanya valid bila OI masih mengendap (`>= +1.8%`) disertai penolakan Coinbase AS `<= -2.0 bps` di bawah `20D/200D EMA`.
9. **Menganggap `1–2` Bursa Funding Negatif (*Split Funding*) = Sinyal *Short Squeeze* Instan (atau Sebaliknya Mengejar *Market-Short* di Dasar Candle Merah):** Saat baru `1–2` bursa ritel negatif sementara mayoritas bursa utama masih positif & Coinbase AS diskon `<= -3 bps`, **`72.5%–76.0%`** harga masih lanjut turun dulu (*Fake-Squeeze Long* `IS PF 0.65 / OOS PF 0.75`), namun *whipsaw* `40%–44.6%` juga menghukum *late market-short* di dasar candle merah (`OOS PF 0.46–0.52`). Tunggu penularan negatif `>= 60%` bursa + `Coinbase >= 0 bps` + `1H` Reclaim (`IS PF 1.44 / OOS PF 1.49–1.60`).
10. **Nge-Short Pola *Double-Top / M-Top* Murni dari Grafik Tanpa Cek Coinbase AS (`PF 0.89`), Memasang SL Ketat di Atas `Peak 2` (`PF 0.82`), atau Menganggap *FOMO-Shorting* di Bawah Pucuk Pasti `100%` Menyapu ”The Cheese” Meskipun `4H Supertrend` Sudah Jebol:** Tanpa penjualan Coinbase AS (`CB >= +0.5 bps`), `56.7%` pola M-Top gagal dan menyapu `Peak 1` (`PF 0.89`). Sebaliknya, klaim bahwa pucuk (*the cheese*) pasti selalu disapu selama ritel FOMO-short hanya berlaku **selama `4H Supertrend` bertahan (`14/14 = 100%` sapu `Peak 1`)**; begitu `4H Supertrend` jebol disertai penjualan Coinbase AS (`10 Des 2026`, `16 Jun 2026`), **`72%–80%` tidak pernah kembali ke pucuk** dan lanjut longsor median `-8.72%`. Membeli pantulan ke-3 *garis miring naik* (`4H ascending trendline`) maupun membeli koreksi `-0.6%` (`"150x lev flush" + ΔOI < 0`) setelah `4H Supertrend` patah & `CB <= -3 bps` juga terbukti merugi (**`OOS WR 16.7%, PF = 0.25`** dan **`N = 1,546, OOS PF = 0.54–0.69`**).
11. **`1D EMA 13 / EMA 21` Bear Market Reclaim (`"Bottom Confirmed"`), Day-2..4 Retest Buy, maupun Tunggu 5 Hari + `EMA 13 > EMA 21` Cross ke `EMA 50` (`2014–2026`):** Di Bear Market setelah `>= 14 hari` di bawah `EMA 21`, `67.9%` (`19/28`) reclaim `EMA 13/21` adalah *bull-trap* yang tetap jebol ke *lower-low* baru (`63.2%` gagal meski retest hari ke-2 bertahan, dan `67.9%` kembali jebol `< EMA 21` dlm `<= 7 hari`). Sebagai sinyal *entry* kausal menuju `EMA 50`: beli Hari-1 Reclaim rugi (**`WR 31.3%, PF 0.39`; `OOS 2023–2026 WR 0%`; `0/7` menang saat Coinbase negatif**), beli saat *Retest* Hari ke-2..4 hancur (**`WR 0.0%` `0/6`, `PF 0.00`**), dan menunggu `5 hari + EMA 13 > EMA 21` terlambat masuk (`3/3` sudah kena `EMA 50` sebelum sinyal sah, sampel hanya `N = 4` dalam `12 tahun`).
12. **Menganggap *"Funding Rate Selalu Minus Terus Saat Cycle Bottoming"* & *"Funding Mulai Minus = Harga Terendah Siklus Sudah Dekat"* (`2019–2026`):** Di dasar siklus asli (`22 Nov 2022 – 10 Jan 2023`, `50 hari`), `Binance Funding` justru hanya minus pada **`4.0%` hari** (`Deribit` floating `40.0%`, median multi-bursa `20.0%`) karena pasar sudah apatis dingin di sekitar `0%`. Sebaliknya, periode `7-hari rata-rata funding minus (< 0%)` di Bear Market selalu menyala **`27 – 302 hari` (`1 – 10 bulan`) TERLALU CEPAT sebelum bottom akhir** (`2021`: `27–62H` lebih awal, masih turun `-13.1%..-20.2%`; `2022`: `89–313H` lebih awal sejak `$43.9k/$38.7k`, masih ambrol **`-60.0%..-64.7%`**; `2026`: `302H` lebih awal sejak `6 Feb` `$70.6k`, masih ambrol **`-42.1%`**). Dari `20` sinyal `7D Funding < 0%` di Bear Market, **`85.0%` (`17/20`) adalah *False Cycle Bottom*** yang masih jeblok mencetak lantai baru dalam `180 hari` — hanya boleh dipakai untuk pantulan pendek, bukan penentu dasar siklus sebelum `Retail L/S <= 1.20` (`+1..+3H`) dan `Coinbase Premium` rutin hijau (`+10..+13H`, Pelajaran #14).
13. **Klaim *"Longing BTC Monthly Opens (`1st of Month` / `12h+1d Narrative Pivot` / `Inverse Narrative Pasca-Dump`)"* (`"10/13 Monthly Opens +4–5%"`, `70,036` Bar `1H` `2019–2026` & `18,240` Bar `4H` `2018–2026`, Bersih Fee `12 bps`):** Klaim `"10/13"` (`Des 2025 – Des 2026`) terdistorsi *recency bias* & *hindsight wick-picking* (pada `1 Des 2025` harga justru longsor `-7.23%` menghantam SL dulu sebelum memantul, sehingga kausal `±4.0%` hanya menang `8/13 = 61.5%`, sementara `3` sisanya longsor `-19.7%` s/d `-31.5%`). Pada uji *walk-forward* `1H` lintas siklus (`TP +4.0% / SL -4.0%`, maks `7H`): *Blind Long Monthly Open* (`N = 95`) nyaris koin `50:50` di **`IS 2019–2023` (`WR 50.8%, PF = 1.05, Avg +0.08%`)** dan **RUGI di Rezim Bear Market (`< 200D EMA`, `N = 34`: `WR 47.1%, PF = 0.87, Avg -0.25%`; `IS WR 38.1%, PF = 0.59`)** — terlebih bila memasuki tanggal `1` sudah di paruh atas rentang `21H` (`pos21 >= 55%`, `N = 8`: **`WR 37.5%, PF = 0.78`**; saat **`Coinbase <= -3.0 bps`**, **`WR 33.3%, PF = 0.47, IS PF = 0.00`**). Varian *"Long Monthly Open setelah bulan merah `<= -10%`"* juga gagal (**`N = 22, WR 50.0%, PF = 0.93`; `OOS 2024–2026 WR 42.9%, PF = 0.71`**; bila akhir bulan masih melorot `14D <= -8%`, **`PF = 0.63`**), aturan kausal *"Dip `>= -1%` bawah Monthly Open + Reclaim `4H`"* merugi di seluruh rezim (**`N = 42, WR 40.5%, PF = 0.77`; Bear `PF = 0.66`; bahkan saat `Coinbase >= 0 bps & SpotΔ > 0` tetap `PF = 0.52`**), dan aturan *"Hari-1 Tutup Merah -> Beli Hari ke-2"* di Bear gagal di **`OOS 2024–2026` (`WR 40.0%, PF = 0.63`)**. Bahkan pada `21` `Monthly Open` Bear Market yang sempat memantul `>= +4.0%` di minggu pertama (contoh `1 Nov 2022` menyapu `$20.5k -> $21.48k` `+4.8%` sebelum jeblok `-23.9%` ke `$15.5k`), **`76.2%` (`16/21`) terjun balik menghapus seluruh kenaikannya ke/di bawah `Monthly Open` dalam `<= 21 hari`**.

