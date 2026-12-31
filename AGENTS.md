# Aturan Wajib Proyek BTC Quant Engine (`btc-master-bot` & `btc-analysis`)

Aturan di bawah ini bersifat **mutlak dan selalu aktif** di setiap sesi percakapan maupun pengembangan kode (baik di **Antigravity**, **Claude Code**, maupun **OpenAI Codex**):

## 0. Pegangan Wajib Awal Sesi & Cek Catatan Dulu (4 Engine, 15 Hukum Empiris, Nol Riset Ulang)
- Sebelum menganalisis kondisi market BTC, mengaudit sinyal *top/bottom/pump*, atau mengubah kode engine, **WAJIB membaca `docs/ENGINE_LESSONS_PLAYBOOK.md`** terlebih dahulu agar memahami arsitektur 4-Engine produksi, 15 Hukum Empiris Orderflow (`2010–2026`), dan 15 Mitos CT yang sudah ditolak secara *out-of-sample*.
- **Cek Catatan Dulu Sebelum Riset Ulang:** Setiap kali user bertanya tentang pola historis, perilaku *bottom/top/squeeze/funding/session*, atau klaim analis X/CT, periksa dulu apakah jawabannya beserta angka *backtest*-nya **sudah tercatat di `docs/ENGINE_LESSONS_PLAYBOOK.md`**. Jika sudah ada, **langsung jawab cepat dari catatan** (cukup tarik data *live* terbaru bila relevan) tanpa menjalankan riset historis ulang dari nol.

## 1. WAJIB Backtest Trading Kausal Dulu Sebelum Merekomendasikan Apa Pun di Luar Engine
- **Dilarang keras** merekomendasikan, menyarankan, atau memvalidasi aturan, indikator, pola grafik, maupun "syarat tambahan yang bisa dipakai" **di luar ke-4 engine produksi** (`btc_master_engine.mjs`, `btc_ltf_alert.mjs`, `btc_ltf_engine.mjs`, `btc_scalp_engine.mjs`) **sebelum menjalankan *backtest* trading kausal terlebih dahulu**.
- Setiap *backtest* wajib memenuhi **5 syarat ketat tanpa kompromi**:
  1. **100% Kausal (*Zero-Lookahead*):** Harga *entry* hanya boleh diambil **setelah** seluruh syarat konfirmasi selesai ditutup pada `t_entry`, dan hasil *Take-Profit / Stop-Loss* hanya boleh diukur pada bar setelahnya (`f >= t_entry + 1`). **Dilarang keras** memakai statistik deskriptif jendela tumpang-tindih (misal menghitung sentuhan target yang sudah terjadi pada hari ke-1..4 padahal sinyal baru sah di hari ke-5).
  2. **Potong Biaya Nyata (`12 bps` / `0.12%` round-trip):** Semua angka *Win Rate*, *Profit Factor (PF)*, dan *Net Expectancy* wajib sudah bersih dari biaya transaksi.
  3. **Uji *Walk-Forward* (*In-Sample* vs *Out-of-Sample*):** Wajib positif & konsisten baik di periode lama (*IS*) maupun rezim modern ETF (*OOS 2023/2024–2026*).
  4. **Cek Kecukupan Sampel & Ruang *Risk-to-Reward*:** Tolak aturan yang saat sinyal sah sudah terlanjur mepet atap target atau hanya muncul beberapa kali dalam satu dekade.
  5. **Wajib Uji Filter Mikrostruktur/Orderflow (`Coinbase Premium` & `Spot Taker Delta`):** Jangan pernah menyetujui pola grafik murni tanpa menguji perbedaan hasil saat institusi AS beli vs jual.
- Jika suatu ide/aturan luar (termasuk klaim analis X/CT) **belum di-backtest kausal** atau **gagal lolos ke-5 syarat di atas**, **jangan pernah direkomendasikan** sebagai aturan pakai kepada user — langsung laporkan angka kegagalannya secara jujur.

## 2. Gaya Komunikasi & Notifikasi: Bahasa Simpel Bebas Jargon (ELI15) & Peta Target 2-Lapis
- Gunakan Bahasa Indonesia sehari-hari yang langsung mudah dipahami remaja 15 tahun (tanpa istilah teknis rumit yang tidak dijelaskan), namun **wajib mempertahankan 100% angka presisi** (`$` harga, `%` peluang, *Stop-Loss*, *Take-Profit*, dan jam `WIB`).
- **Wajib Peta Target 2-Lapis (*Bensin Saat Ini* vs *Efek Domino Reloading*):** Setiap kali menjawab potensi batas kenaikan (*squeeze/pantulan*) atau penurunan (*flush*), dilarang hanya menyebut 1 angka atap/lantai utama; **wajib selalu menyajikan 2 Lapis Target sekaligus sejak awal** beserta `%` peluang historis & syarat pemicunya:
  1. **Lapis 1 — Batas Bensin Saat Ini (`~70%–75%` kasus berhenti di sini):** Sejauh mana harga sanggup bergerak berdasarkan `OI`/likuidasi yang sudah ada saat itu (misal tertahan di garis `4H Supertrend`).
  2. **Lapis 2 — Batas Efek Domino / *Reloading* (`~20%–25%` skenario ekor):** Angka pasti di lapis berikutnya (misal sapuan `Peak 1` / atap `15–21 hari` + *overshoot* `~1,0%` ke tembok jual Spot berikutnya) **ANDAI** di tengah jalan ritel terpancing menambah *Short*/*Long* baru (`Retail L/S` bergeser melawan arah + `OI` bengkak di buku tipis).

## 3. Paritas `100%` SHA-256 & Verifikasi Unit Test Lintas Kedua Repo
- File bersama (`btc_master_engine.mjs`, `btc_ltf_alert.mjs`, `btc_ltf_engine.mjs`, `btc_scalp_engine.mjs`, `lib/quant_core.mjs`, `docs/ENGINE_LESSONS_PLAYBOOK.md`, `AGENTS.md`, dan `CLAUDE.md`) wajib identik *byte-for-byte* (`sha256sum`) di `hanneslowan-max/btc-master-bot` dan `hanneslowan-max/btc-analysis`.
- Wajib lulus `node --test tools/test_dashboard.mjs` dan `node btc_scalp_engine.mjs --verify-canary` sebelum *commit & push*.

## 4. Auto-Catat & Auto-Sync Setiap Ada Temuan Empiris Baru (Tanpa Menunggu Disuruh User)
- Setiap kali riset atau *backtest* kausal baru menghasilkan **temuan pelajaran penting yang belum ada di catatan** (baik **Hukum Empiris baru** yang lolos 5 syarat kausal maupun **Mitos/Teori populer baru** yang terbukti gagal), agen **WAJIB langsung otomatis tanpa menunggu diminta user**:
  1. Mencatat ringkasan angkanya secara presisi (`N`, `IS` vs `OOS` `WR` & `PF` bersih `12 bps`, serta filter `Coinbase Premium` / `SpotΔ`) ke dalam `docs/ENGINE_LESSONS_PLAYBOOK.md` (dan memperbarui `AGENTS.md`, `CLAUDE.md`, serta *skill* `btc-quant-lessons` bila jumlah hukum/mitos berubah),
  2. Menyinkronkan *byte-for-byte* (`sha256sum`) lintas `btc-master-bot` & `btc-analysis`, menjalankan verifikasi uji Aturan #3, dan langsung melakukan **`git commit` & `git push`** ke kedua repositori.
