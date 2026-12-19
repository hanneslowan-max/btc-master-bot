# PRAREG_LTF_V3 — Pra-Registrasi Uji Ablasi Tajamkan LTF (`v1.2.0 → v1.3.0`)

**Tanggal Kunci:** 2026-12-19  
**Status:** DIKUNCI SEBELUM DATA RISET DIUNDUH & KODE BACKTEST DIJALANKAN  
**Aturan Mutlak:** *"Hanya modul yang lolos 100% gerbang kausal, Canary zero-lookahead, dan OOS lintas periode/aset yang boleh dipasang ke engine. Semua hasil nol dibuang permanen."*

---

## 1. Tujuan & Latar Belakang Post-Mortem (17–19 Des 2026)
Post-mortem pergerakan 17–19 Des 2026 menunjukkan tiga celah pada alur LTF [`btc_ltf_engine.mjs`](file:///home/antigravity/hanneslowan-max/btc-analysis/btc_ltf_engine.mjs) `v1.2.0`:
1. Modul `C1` baru memberi peluang *range tembus* (non-arah), belum memecah secara formal **peluang tembus atas (`Break UP`) vs tembus bawah (`Break DN`) vs bertahan di dalam range (`Stay Inside`)**.
2. Belum pernah diuji secara preregistered apakah **Derivatives Funding Crowding / Short Squeeze** (`Deribit BTC-PERPETUAL` 2019–2026) memberi *directional edge* OOS 48H.
3. Belum pernah diuji secara preregistered apakah **Cross-Asset Lead-Lag & Macro Shock** (`^IXIC` Nasdaq, `DX-Y.NYB` DXY, `JPY=X` USD/JPY) memberi *directional edge* (`M1`) atau *volatility-cone lift* (`M2`) OOS pada BTC LTF.

---

## 2. Pembagian Data & Protokol Kausal Ketat (DIKUNCI)
- **IS (Training ONLY):** BTC `4H` `2019-06-01` s/d `2022-12-31`.
- **OOS Primer (Cross-Asset 6 Aset, Parameter Dibekukan):** `BTC, ETH, SOL, BNB, XRP, LTC` `4H` `2023-01-01` s/d `2026-09-12`.
- **OOS Panel A (Scale-Invariance Intraday):** BTC `1H` & `30m` `2025-03-01` s/d `2026-04-21` (`data/bars_15m.json`).
- **OOS Panel C (Untouched Live Holdout — evaluasi 1× di akhir):** BTC `4H` & `1H` `2026-09-13` s/d `2026-12-19` (`scratch/panel_c_btc.json`).
- **Gerbang Kausal & Canary:** Semua modul WAJIB lolos **100× Canary Zero-Lookahead SHA-256 Proof** (output identik bit-per-bit pada bar `t` saat seluruh bar `> t` dipotong). Untuk data eksternal:
  - Funding Deribit: hanya `timestamp <= bar_close_utc`.
  - Macro Daily Yahoo (`^IXIC`, `DX-Y.NYB`, `JPY=X`): hanya bar harian tanggal `D` yang dianggap tertutup di `D 21:00 UTC`, sehingga baru boleh dibaca pada bar BTC dengan `bar_close_utc >= D 21:00 UTC` (nol *same-day lookahead*).
  - Macro 1H Yahoo (`2024-12..2026-12`): hanya bar 1H dengan `t_open + 3600s <= bar_close_utc`.

---

## 3. Tiga Kandidat Upgrade yang Diuji

### Kandidat `V3A` — *Directional Range Break Probability* (`D1`)
- **Target:** Pada setiap bar tertutup `t` di dalam rolling range `[R_lo, R_hi]` (`W=42` bar di `4H` / horizon `H=12` [48H]; `W=48` bar di `1H` / horizon `H=24` [24H]):
  1. **Arah Kondisional (`y_dir`):** pada semua sampel di mana minimal satu batas tertembus dalam `H` bar (dan kedua batas tidak pecah di bar yang sama), `y_dir = 1` jika `R_hi` tertembus lebih dulu daripada `R_lo`, else `0`.
  2. **3-Kelas Unkondisional:** `y_up = 1` jika `R_hi` pecah duluan dalam `H` bar; `y_dn = 1` jika `R_lo` pecah duluan dalam `H` bar; `y_stay = 1` jika tidak ada yang pecah.
- **Model yang Dibandingkan:**
  - `D1-B0`: Baseline statis (50/50 kondisional; *base rate* marginal IS untuk `y_up` / `y_dn`).
  - `D1-B1` (**Zero-Parameter Asymmetric First-Passage Geometry**, 0 parameter terlatih):
    - `d_up = max(1e-6, ln(R_hi / C_t))`, `d_dn = max(1e-6, ln(C_t / R_lo))`
    - Kondisional: `P_B1(UP | break) = d_dn / (d_up + d_dn)`
    - Unkondisional (koheren dengan `C1` yang sudah tervalidasi):
      - `p_up_raw = 2 * Phi(-d_up / sigH)`, `p_dn_raw = 2 * Phi(-d_dn / sigH)`
      - `P_up = P_C1(break) * (p_up_raw / (p_up_raw + p_dn_raw))`
      - `P_dn = P_C1(break) * (p_dn_raw / (p_up_raw + p_dn_raw))`
      - `P_stay = 1 - P_C1(break)`
  - `D1-B2` (**Causal L2-Logistic Directional Model**, dilatih HANYA di IS BTC `4H` `2019–2022`, `lambda = 1.0`):
    - Fitur: `[clamp(ln(d_dn / d_up), -4, 4), st_dir_4h, mom_z_6bar, ker_signed_24bar]`.
- **Kriteria Lulus `V3A`:**
  - Model pemenang WAJIB memberi OOS **`BSS > +0.05`** di atas `D1-B0` untuk **kondisional `P(UP|break)` DAN unkondisional `P_up`/`P_dn`** pada **`>= 5/6` aset OOS**, **DAN** `BSS > +0.05` pada **Panel A `1H`** serta **Panel C Q4-26 Holdout (`4H` & `1H`)**.
  - **Aturan Parsimoni:** `D1-B2` hanya boleh dipilih menggantikan `D1-B1` (0-parameter) jika `OOS BSS(D1-B2) - BSS(D1-B1) >= +0.015` pada `>= 4/6` aset **DAN** positif pada Panel A `1H` & Panel C Q4-26. Jika tidak → **TOLAK `D1-B2`, adopsi `D1-B1` (0 parameter bebas)!**

### Kandidat `V3B` — *Derivatives Funding / Short-Squeeze Directional Signal* (`D2`)
- **Sumber Data:** Deribit `BTC-PERPETUAL` `interest_8h` (`2019-06` s/d `2026-12-19`) + cross-check `ETH-PERPETUAL` (`2023–2026`).
- **Fitur Kausal:**
  - `fr_level`: funding `8h` tertutup terakhir `<= t`.
  - `fr_z30`: rolling z-score 30 hari (`180` bar `4H`) dari `fr_level`.
  - `squeeze_flag`: `1` jika `fr_level < 0` DAN `fr_z30 < -1.0` DAN `ret_72h < -1.5 * sigma_72h`.
- **Uji:**
  1. `D2-Dir`: L2-logistic IS (`2019–2022`) memakai `[fr_z30, squeeze_flag]` untuk prediksi `ret_48h > 0`.
  2. `D2-AddOn`: menambah `fr_z30` di atas `D1-B1` untuk `P(UP | break)`.
  3. Uji empiris `squeeze_flag == 1` di OOS (lift hit-rate 48H UP vs *base rate*, uji dua sisi `p < 0.05`).
- **Kriteria Lulus `V3B`:**
  - WAJIB mencapai OOS `BSS >= +0.015` (arah 48H) **ATAU** menaikkan `D1-B1` `BSS` sebesar `>= +0.010` pada **KEDUA** BTC OOS (`2023–2026-09`) **DAN** Panel C Q4-26 Holdout (dengan tanda konsisten di ETH OOS).
  - Jika gagal → **TOLAK perubahan probabilitas/drift dari funding** (funding tidak boleh mengubah probabilitas engine).

### Kandidat `V3C` — *Cross-Asset Lead-Lag & Macro Shock Overlay* (`M1` & `M2`)
- **Sumber Data:** Yahoo Finance `^IXIC` (Nasdaq), `DX-Y.NYB` (DXY), `JPY=X` (USD/JPY) — Daily (`2019–2026`) & Intraday `1H` (`2024-12..2026-12`).
- **Sub-uji `M1` (*Directional Lead-Lag*):**
  - L2-logistic IS (`2019–2022`) memakai return harian tertutup `[ndx_1d, dxy_1d, usdjpy_1d, ndx_3d]` untuk prediksi `ret_48h > 0` dan *add-on* `P(UP | break)` di atas `D1-B1`.
  - Cross-check intraday `1H` (`2025–2026`): lagged `4H/24H` return `^IXIC`, `DX-Y.NYB`, `JPY=X` vs BTC `24H/48H` arah.
  - **Kriteria Lulus `M1`:** OOS `BSS >= +0.015` di BTC `2023–2026-09` **DAN** positif di Panel C Q4-26 **DAN** positif di intraday `1H`. Jika gagal → **TOLAK drift arah dari makro**.
- **Sub-uji `M2` (*Cross-Asset Shock Volatility Scaling*):**
  - Definisi `macro_shock_flag = 1` jika `|ndx_1d| > 2.0%` ATAU `|usdjpy_1d| > 1.2%` ATAU `|dxy_1d| > 0.9%` (ambang tetap pra-registrasi).
  - Kalibrasi faktor skala `k_shock = median(RV_48h / sig_48h | shock=1) / median(RV_48h / sig_48h | shock=0)` HANYA di IS (`2019–2022`).
  - **Kriteria Lulus `M2`:** WAJIB memperbaiki OOS (`2023–2026-09`) **DAN** Panel C Q4-26 **48H Pinball Loss minimal `>= 1.0%`** DAN menunjukkan lift volatilitas aktual signifikan (`p < 0.05`) saat `macro_shock_flag == 1`. Jika gagal → **TOLAK penskalaan `sigma`**.

---

## 4. Aturan Adopsi Final & Komponen Non-Prediktif
- **Modul Prediktif:** HANYA kandidat (`V3A`, `V3B`, `V3C-M1`, `V3C-M2`) yang lolos 100% gerbang di atas yang masuk ke rumus probabilitas [`btc_ltf_engine.mjs`](file:///home/antigravity/hanneslowan-max/btc-analysis/btc_ltf_engine.mjs) `v1.3.0`.
- **Konteks Non-Prediktif & Disiplin Audit (Terpisah tegas dari model probabilitas):**
  - **Protokol *Sequential Map* + `--target-up`/`--target-dn` Race** (hanya memakai matematika tervalidasi).
  - **Live Cross-Asset & Event-Risk Tape (Tier 3 Context Only):** menampilkan fakta live `NDX/DXY/USDJPY` 24H & kalender event binari makro terdekat TANPA mengubah angka probabilitas engine jika `M1`/`M2` gagal.
  - **LTF Forecast Scorecard (`ltf_forecast_scorecard.mjs`):** sistem log & audit Brier Score / Kalibrasi terhadap candle tertutup Binance/OKX.
