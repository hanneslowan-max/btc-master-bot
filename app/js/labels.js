import { pct } from './format.js';

// Engine codes -> plain Indonesian labels and status tones.
// Unknown codes fall back to a tidied version of the raw code, so a new engine value never breaks a screen.

export function tidy(code) {
  if (code == null || code === '') return '–';
  const txt = String(code).replace(/_/g, ' ').trim().toLowerCase();
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

const pick = (map, code) => map[code] ?? tidy(code);

// ---------- HTF ----------
const LIGHT_TONE = { HIJAU: 'good', AMAN: 'good', KUNING: 'warning', ORANYE: 'serious', MERAH: 'critical', OFF: 'neutral' };
const LIGHT_LABEL = { HIJAU: 'Hijau', AMAN: 'Aman', KUNING: 'Kuning', ORANYE: 'Oranye', MERAH: 'Merah', OFF: 'Off' };
export const lightTone = light => LIGHT_TONE[light] ?? 'neutral';
export const lightLabel = light => LIGHT_LABEL[light] ?? tidy(light);

const INVEST_REGIME = {
  BEAR_SHIELD: 'Bear shield (bertahan di kas)',
  BULL_EXPANSION: 'Bull expansion',
  DEEP_VALUE_ACCUM: 'Deep value — akumulasi',
  DEEP_VALUE_EXTREME: 'Deep value ekstrem',
  ADAPTIVE_CYCLE_TOP_LOCK: 'Kunci puncak siklus',
};
export const investRegime = code => pick(INVEST_REGIME, code);
const INVEST_SHORT = { BEAR_SHIELD: 'Bear shield', BULL_EXPANSION: 'Bull expansion', DEEP_VALUE_ACCUM: 'Deep value', DEEP_VALUE_EXTREME: 'Deep value ekstrem', ADAPTIVE_CYCLE_TOP_LOCK: 'Kunci puncak' };
export const investRegimeShort = code => pick(INVEST_SHORT, code);

export function investAction(code) {
  if (!code) return '–';
  const hold = /^HOLD_(\d+)PCT/.exec(code);
  if (hold) return `Tahan spot ${hold[1]}%`;
  const m = /^(BUY_SPOT|TRIM_SPOT)_TO_(\d+)PCT$/.exec(code);
  if (m) return (m[1] === 'BUY_SPOT' ? 'Beli spot sampai ' : 'Kurangi spot sampai ') + m[2] + '%';
  if (code.startsWith('HOLD')) return 'Tahan posisi';
  return tidy(code);
}

// Trade action looks like "FLAT_NO_TRADE (E1B=0% | TV1=0% | G3=0%)": translate the verb, keep the detail.
const TRADE_VERB = {
  FLAT_NO_TRADE: 'Flat, tidak ada trade',
  FLAT_HOLD_BAND: 'Flat, sinyal masih di bawah band',
  INCREASE_BTC_LONG: 'Tambah long BTC',
  REDUCE_BTC_LONG: 'Kurangi long BTC',
  HOLD_BTC_LONG: 'Tahan long BTC',
  'EXIT_FULL_TO_CASH/CARRY': 'Keluar penuh ke kas/carry',
};
export function tradeAction(text) {
  if (!text) return { label: '–', detail: '' };
  const m = /^([A-Z0-9_/]+)\s*(?:\((.*)\))?$/.exec(String(text).trim());
  if (!m) return { label: String(text), detail: '' };
  return { label: pick(TRADE_VERB, m[1]), detail: m[2] || '' };
}

const SM_PHASE = {
  ACTIVE_ACCUMULATION: 'Akumulasi aktif',
  STEALTH_ABSORPTION: 'Penyerapan diam-diam',
  STEALTH_DISTRIBUTION: 'Distribusi diam-diam',
  NET_DISTRIBUTION: 'Distribusi bersih',
  NEUTRAL: 'Netral',
};
export const smartMoneyPhase = code => pick(SM_PHASE, code);

const STATUS_TONE = {
  // whale flow
  DOUBLE_DUMP_INFLOW: 'critical', INFLOW_SURGE: 'serious', US_SPOT_DISCOUNT: 'warning', NET_DRAIN_ACCUM: 'good', NET_DRAIN_NON_VALUE: 'info', NEUTRAL_MIXED: 'neutral',
  // chasing vs bounce
  REAL_CHASING_BREAKOUT: 'good', TRANSITIONING: 'warning', BEAR_TRAP_ZONE: 'serious', TECH_BOUNCE_SHORT_COVERING: 'warning', BEAR_NO_CHASING: 'critical',
  // macro credit
  PEAK_VIX_CLIMAX: 'critical', EARLY_CREDIT_CRACK: 'serious', EQUITY_CAUTION: 'warning', RISK_ON_CALM: 'good',
  // ETF flow
  HEAVY_OUTFLOW: 'critical', MILD_OUTFLOW: 'serious', STRONG_INFLOW: 'good', STABILIZING_INFLOW: 'warning', NEUTRAL: 'neutral',
  UNAVAILABLE: 'neutral',
};
export const statusTone = code => STATUS_TONE[code] ?? 'neutral';

const STATUS_LABEL = {
  DOUBLE_DUMP_INFLOW: 'Inflow ganda', INFLOW_SURGE: 'Lonjakan inflow', US_SPOT_DISCOUNT: 'Diskon spot AS', NET_DRAIN_ACCUM: 'Penarikan + value',
  NET_DRAIN_NON_VALUE: 'Penarikan bursa', NEUTRAL_MIXED: 'Netral / campur',
  PEAK_VIX_CLIMAX: 'Puncak VIX', EARLY_CREDIT_CRACK: 'Kredit mulai retak', EQUITY_CAUTION: 'Saham waspada', RISK_ON_CALM: 'Risk-on tenang',
  UNAVAILABLE: 'Tidak tersedia',
};
export const statusLabel = code => pick(STATUS_LABEL, code);

// Card headlines, rebuilt in Indonesian from the status code. An unknown code returns null so the
// caller can fall back to the engine's own sentence.
const CHASING_HEAD = {
  REAL_CHASING_BREAKOUT: 'Breakout sungguhan, transisi ke bull',
  TRANSITIONING: 'Masa transisi, tinggal satu syarat lagi',
  BEAR_TRAP_ZONE: 'Zona jebakan bear',
  TECH_BOUNCE_SHORT_COVERING: 'Pantulan teknikal / short covering',
  BEAR_NO_CHASING: 'Tren turun, jangan dikejar',
};
const WHALE_HEAD = {
  DOUBLE_DUMP_INFLOW: 'Inflow ganda: deposit bursa tinggi dan Coinbase menjual',
  INFLOW_SURGE: 'Lonjakan inflow, deposit ke bursa tinggi',
  US_SPOT_DISCOUNT: 'Diskon spot AS, Coinbase menjual',
  NET_DRAIN_ACCUM: 'Penarikan dari bursa di zona value',
  NET_DRAIN_NON_VALUE: 'Penarikan dari bursa (MVRV ≥ 1,0)',
  NEUTRAL_MIXED: 'Netral, sinyal campur',
};
const ETF_HEAD = {
  HEAVY_OUTFLOW: 'Outflow besar, distribusi institusi',
  MILD_OUTFLOW: 'Outflow ringan',
  STRONG_INFLOW: 'Inflow kuat, akumulasi institusi',
  STABILIZING_INFLOW: 'Mulai stabil / inflow',
  NEUTRAL: 'Netral',
  UNAVAILABLE: 'Tidak tersedia',
};
const MACRO_HEAD = {
  PEAK_VIX_CLIMAX: 'Puncak kepanikan VIX, pantau rebound 30 hari',
  EARLY_CREDIT_CRACK: 'Spread kredit mulai retak',
  EQUITY_CAUTION: 'Saham waspada (Nasdaq / VIX)',
  RISK_ON_CALM: 'Risk-on tenang, kredit dan saham sehat',
  UNAVAILABLE: 'Data makro tidak tersedia',
};
export const chasingHeadline = status => CHASING_HEAD[status] ?? null;
export const whaleHeadline = status => WHALE_HEAD[status] ?? null;
export const etfHeadline = status => ETF_HEAD[status] ?? null;
export function macroHeadline(mc) {
  if (!mc) return null;
  if (mc.status === 'EARLY_CREDIT_CRACK' && mc.ndx_below_sma50) return 'Kredit dan saham teknologi mulai retak, zona rawan drawdown';
  return MACRO_HEAD[mc.status] ?? null;
}

// First word of an engine phrase such as "NEUTRAL (Full TV-1 Active)" -> Indonesian.
const WORDS = {
  NEUTRAL: 'Netral', EASING: 'Melonggar', TIGHTENING: 'Mengetat', BALANCED: 'Seimbang', EXPANSION: 'Ekspansi', CONTRACTION: 'Kontraksi',
  HIGH: 'Tinggi', ELEVATED: 'Meningkat', LOW: 'Rendah', UNAVAILABLE: 'Tidak tersedia', 'N/A': '–',
  EXTREME_CRASH_HEDGING: 'Lindung nilai crash ekstrem', DEFENSIVE_PUT_DEMAND: 'Permintaan put defensif', CALL_FOMO_EUPHORIA: 'Euforia call',
  PARK_IDLE_IN_PURE_USDT: 'Parkir di USDT', PARK_IDLE_IN_CARRY: 'Parkir di carry funding', HYBRID_PAXG_GOLD: 'Sebagian ke emas PAXG',
  FULLY_DEPLOYED_DIRECTIONAL: 'Terpakai penuh', MONITOR_ONLY: 'Hanya dipantau, tidak aktif', ACTIVE: 'Aktif',
};
export function word(text) {
  if (text == null || text === '') return '–';
  return pick(WORDS, String(text).split(' ')[0]);
}

const FNG = { 'Extreme Fear': 'Takut ekstrem', Fear: 'Takut', Neutral: 'Netral', Greed: 'Serakah', 'Extreme Greed': 'Serakah ekstrem' };
export const fearGreed = cls => FNG[cls] ?? (cls || '–');

// The engine's headline, rebuilt in Indonesian from the allocation percentages.
export function masterVerdict(d) {
  const a = d?.combined_allocation_pct || {};
  const crypto = a.total_directional_crypto_pct, gold = a.total_paxg_gold_pct || 0, cash = a.total_cash_pct || 0;
  if (typeof crypto !== 'number') return d?.master_verdict || '–';
  const p = x => pct(x, 1, { sign: false });
  const carry = Math.max(0, 100 - crypto - gold - cash);
  if (crypto === 0 && gold === 0 && carry < 0.05) return '100% kas defensif — tahan USDT, jangan beli di harga sekarang';
  if (crypto === 0 && gold > 0) return `Mode aset aman — 0% kripto, ${p(gold)} emas PAXG, sisanya kas dan carry`;
  if (crypto === 0) return 'Mode carry defensif — 0% posisi arah, panen funding di buku Trade';
  return `Eksposur aktif ${p(crypto)} kripto · ${p(100 - crypto)} kas dan aset aman`;
}

const LL_TONE = { TINGGI: 'critical', WASPADA: 'serious', RENDAH: 'good' };
export const lowerLowTone = level => LL_TONE[level] ?? 'neutral';

export function squeezeRiskTone(text) {
  const t = String(text || '');
  return t.startsWith('HIGH') ? 'serious' : t.startsWith('ELEVATED') ? 'warning' : 'neutral';
}

const TRIGGER_LABEL = {
  invest_deep_value_buy_45pct_usd: 'Invest: beli siklus 45% (MVRV < 1,00)',
  invest_extreme_value_buy_60pct_usd: 'Invest: beli ekstrem 60% (MVRV < 0,85)',
  invest_bull_reclaim_50pct_usd: 'Invest: reclaim bull 50% (SMA200 1D +3%)',
  invest_adaptive_top_lock_15pct_usd: 'Invest: kunci puncak 15% (MVRV p90)',
  bear_radar_1d_supertrend_flip_usd: 'Bear radar: Supertrend 1D berbalik naik',
  trade_tv1_first_step_20d_usd: 'Trade: leg TV-1 mulai masuk (break 20 hari)',
  trade_4h_ema200_regime_usd: 'Trade: EMA200 4H (batas rezim)',
};
export const triggerLabel = key => TRIGGER_LABEL[key] ?? tidy(key.replace(/_usd$/, ''));

// ---------- LTF ----------
const ALIGN = {
  '3/3_ALIGNED_UP': { label: 'Selaras naik 3/3', tone: 'good' },
  '3/3_ALIGNED_DOWN': { label: 'Selaras turun 3/3', tone: 'critical' },
  MIXED_CONFLICT_NOISE: { label: 'Campur', tone: 'warning' },
};
export const alignment = code => ALIGN[code] ?? { label: tidy(code), tone: 'neutral' };

const TACTICAL = {
  COUNTER_TREND_RELIEF_BOUNCE_IN_4H_BEAR: 'Pantulan lawan tren di dalam tren turun 4H. Risiko jebakan tinggi, jangan dikejar.',
  INTRADAY_PULLBACK_IN_4H_BULL: 'Pullback intraday di dalam tren naik 4H. Pantau garis Supertrend 1H/30m bila sedang pegang posisi.',
  SEVERE_INTRADAY_CHOP: 'Chop berat intraday (KER < 0,22 di 1H dan 30m). Lebih baik lepas tangan.',
  VOLATILITY_COMPRESSION_COIL: 'Volatilitas menyempit (BBW ≤ p30). Siap-siap gerakan besar, tunggu konfirmasi HTF.',
  NORMAL_EXECUTION_ENVIRONMENT: 'Kondisi intraday normal.',
};
export function tacticalNote(text) {
  const code = String(text || '').split(' ')[0];
  return TACTICAL[code] ?? (text ? String(text) : '–');
}

export const dir = d => d === 'UP' ? 'Naik' : d === 'DOWN' ? 'Turun' : tidy(d);
export const bias = b => b === 'BULL' ? 'Bull' : b === 'BEAR' ? 'Bear' : tidy(b);
export const chop = c => c === 'CHOP_NOISE' ? 'Chop' : c === 'TRENDING_IMPULSE' ? 'Trending' : tidy(c);

export function squeeze(state, pctRank) {
  const p = pctRank != null ? `, BBW p${Math.round(pctRank)}` : '';
  if (state === 'SQUEEZE_COIL') return 'Coil' + p;
  if (state === 'VOL_EXPANSION') return 'Ekspansi' + p;
  if (state === 'NORMAL') return 'Normal' + p;
  if (state === 'WARMUP') return 'Pemanasan data';
  return tidy(state);
}

const SHIELD = {
  IDLE_4H_FLAT: 'Idle, engine 4H tanpa posisi',
  SHIELD_INTACT_HOLD: 'Utuh, tahan posisi',
  SHIELD_TRIPPED_EARLY_EXIT_WARNING: 'Jebol, peringatan keluar dini',
};
export const shield = code => pick(SHIELD, code);

const E1B = { ACTIVE_LONG: 'Long aktif', FLAT_CASH: 'Flat, kas' };
export const e1bStatus = code => pick(E1B, code);

// ---------- Tactical Microstructure Radars (v1.25) & Chop HUD (v1.3) ----------
const EXPIRY_TIER = {
  YEARLY_MEGA: 'Jatuh tempo tahunan super besar',
  QUARTERLY: 'Jatuh tempo kuartalan',
  MONTHLY: 'Jatuh tempo bulanan',
};
export const expiryTier = code => pick(EXPIRY_TIER, code);

const WASHOUT = {
  COMPLETE: { label: 'Selesai bersih', tone: 'good' },
  EARLY: { label: 'Mulai bersih', tone: 'warning' },
  SQUEEZE_RISK: { label: 'Rawan ditarik naik (squeeze)', tone: 'serious' },
  SPLIT_FUNDING_WHIPSAW: { label: 'Split funding (awas gergaji)', tone: 'warning' },
  NOT_YET: { label: 'Belum bersih', tone: 'neutral' },
};
export const washoutMeta = status => WASHOUT[status] ?? { label: tidy(status), tone: 'neutral' };

const SWING_STAGE = {
  CONFIRMED_INSTITUTIONAL: { label: 'Sinyal beli matang (AS masuk)', tone: 'good' },
  CONFIRMED_PANIC_BOUNCE: { label: 'Sinyal beli pantulan matang', tone: 'good' },
  STAGE_2_BUILDING: { label: 'Mulai membentuk dasar (tunggu konfirmasi)', tone: 'warning' },
  STAGE_1_FALLING_KNIFE: { label: 'Masih pisau jatuh / kemahalan', tone: 'critical' },
  IDLE_NOT_AT_FLOOR: { label: 'Belum di zona lantai diskon', tone: 'neutral' },
};
export const swingStageMeta = stage => SWING_STAGE[stage] ?? { label: tidy(stage), tone: 'neutral' };

const TOP_STAGE = {
  CONFIRMED_PERP_US_DIV: { label: 'Rawan pucuk (spekulan panas, AS jual)', tone: 'critical' },
  STAGE_2_BUILDING: { label: 'Mulai panas di atap', tone: 'warning' },
  STAGE_1_RALLY_HEALTHY: { label: 'Kenaikan di atap masih sehat', tone: 'good' },
  IDLE_NOT_AT_CEILING: { label: 'Belum di area pucuk', tone: 'neutral' },
};
export const topStageMeta = stage => TOP_STAGE[stage] ?? { label: tidy(stage), tone: 'neutral' };

const FUNDING_BREADTH = {
  HIGH_CONVICTION_CONTAGION_SQUEEZE: { label: 'Short kepenuhan + AS beli (tutup Short!)', tone: 'good' },
  CONFIRMED_CONTAGION_SQUEEZE: { label: 'Mayoritas negatif + reclaim 1H', tone: 'good' },
  CONTAGION_BUILDING_WAIT_SPOT: { label: 'Mayoritas negatif (tunggu AS hijau)', tone: 'warning' },
  SPLIT_FUNDING_BEAR_DOWNSIDE_WHIPSAW: { label: 'Split funding 1–2 bursa (72,5% lanjut turun)', tone: 'serious' },
  NEUTRAL: { label: 'Normal / mayoritas positif', tone: 'neutral' },
  INACTIVE: { label: 'Data sebaran belum lengkap', tone: 'neutral' },
};
export const fundingBreadthMeta = tier => FUNDING_BREADTH[tier] ?? { label: tidy(tier), tone: 'neutral' };

const MTOP_TIER = {
  INVALIDATED_BY_BEAR_TRAP_RECLAIM: { label: 'Batal (Bear-Trap direbut naik Spot!)', tone: 'good' },
  CONFIRMED_M_TOP_BREAKDOWN: { label: 'Pucuk huruf M patah + AS jualan', tone: 'critical' },
  CONFIRMED_CASCADE_4H_ST_BROKEN: { label: 'Garis 4H ST jebol (rawan longsor lanjutan)', tone: 'critical' },
  AT_4H_ST_BIFURCATION_NO_LATE_SHORT: { label: 'Dekat lantai 4H ST (jangan telat Short!)', tone: 'warning' },
  ACTIVE_M_TOP_TESTING_4H_ST: { label: 'Pola M aktif menguji lantai 4H ST', tone: 'serious' },
  BLOCKED_US_COINBASE_BUYING: { label: 'Pola M ditahan beli AS (jangan Short!)', tone: 'good' },
  INACTIVE: { label: 'Tidak ada pola M-Top aktif', tone: 'neutral' },
};
export const mTopMeta = tier => MTOP_TIER[tier] ?? { label: tidy(tier), tone: 'neutral' };

const SHORT_RELOAD = {
  SHORT_RELOAD_SQUEEZE_ACTIVE: { label: 'Perisai aktif: shorters baru menumpuk (jangan Short dini!)', tone: 'warning' },
  POST_SQUEEZE_SHORTS_FLUSHED_FADE: { label: 'Squeeze habis + AS menolak (rawan turun)', tone: 'critical' },
  NEUTRAL: { label: 'Tenang / tidak aktif', tone: 'neutral' },
  INACTIVE: { label: 'Tidak aktif', tone: 'neutral' },
};
export const shortReloadMeta = stage => SHORT_RELOAD[stage] ?? { label: tidy(stage), tone: 'neutral' };

const BART_STAGE = {
  STAGE_1_BART_RETRACE_WARNING: { label: 'Awas pola Bart (17/17 kembali ke pangkal)', tone: 'serious' },
  ORIGIN_RETEST_ABSORBED: { label: 'Pangkal ditadah AS (4/4 SERAP)', tone: 'good' },
  ORIGIN_RETEST_LEAKING: { label: 'Pangkal BOCOR / jebol', tone: 'critical' },
  STAGE_2_AT_ORIGIN_TESTING: { label: 'Sedang menguji pangkal pra-pump', tone: 'warning' },
  INACTIVE: { label: 'Tidak ada pola Bart aktif', tone: 'neutral' },
};
export const bartMeta = stage => BART_STAGE[stage] ?? { label: tidy(stage), tone: 'neutral' };

const RANGE_PURGE_TIER = {
  CONFIRMED_PURGE_A_PLUS_US_SELL: { label: 'Sapu atap + Spot & AS jualan (A+ · PF 4,03)', tone: 'critical' },
  CONFIRMED_RANGE_HIGH_PURGE: { label: 'Sapu atap + 4H merah Spot jualan (WR 81,3%)', tone: 'critical' },
  BLOCKED_BABAK1_RETAIL_SHORTING: { label: 'Tahan dulu: ritel masih serbu Short (Babak 1)', tone: 'warning' },
  BLOCKED_TRUE_CYCLE_BOTTOM: { label: 'Dilarang Short: tanda dasar siklus asli aktif', tone: 'good' },
  WATCH_RANGE_HIGH_SWEEP_WAIT_CONFIRM: { label: 'Menyapu atap range (tunggu 4H merah + Spot jual)', tone: 'serious' },
  APPROACHING_RANGE_HIGH_CEILING: { label: 'Mendekati atap range multi-minggu', tone: 'info' },
  INACTIVE: { label: 'Belum di atap range pasca-crash', tone: 'neutral' },
};
export const rangePurgeMeta = tier => RANGE_PURGE_TIER[tier] ?? { label: tidy(tier), tone: 'neutral' };

const SHORT_CAP_STAGE = {
  RETAIL_SHORTS_CAPITULATED: { label: 'Ritel SUDAH KAPOK nge-Short (Syarat #4 selesai)', tone: 'critical' },
  RETAIL_STILL_ADDING_SHORTS: { label: 'Babak 1: ritel masih nambah Short (awas sapuan ke-2!)', tone: 'warning' },
  NEUTRAL: { label: 'Normal / tidak di pucuk squeeze', tone: 'neutral' },
  INACTIVE: { label: 'Tidak aktif', tone: 'neutral' },
};
export const shortCapMeta = stage => SHORT_CAP_STAGE[stage] ?? { label: tidy(stage), tone: 'neutral' };

const FAILED_BREAK_TIER = {
  CONFIRMED_BEAR_TRAP_CHAIN_SWEEP: { label: 'Bear-Trap 4H + 87,5% Chain-Sweep atap 25H!', tone: 'good' },
  CONFIRMED_BEAR_TRAP_SQUEEZE: { label: 'Bear-Trap 4H direbut Spot (WR 77,8% · PF 4,45)', tone: 'good' },
  ACTIVE_BEAR_TRAP_SQUEEZE_IN_PLAY: { label: 'Squeeze Bear-Trap aktif menuju pucuk/atap', tone: 'good' },
  BLOCKED_HOLLOW_RECLAIM_NO_SPOT: { label: 'Pantulan kosong tanpa Spot (PF 0,91 · blokir)', tone: 'warning' },
  BLOCKED_FUNDING_TOO_HOT: { label: 'Reclaim lantai tapi funding kepanasan', tone: 'warning' },
  INACTIVE: { label: 'Tidak ada Bear-Trap 4H aktif', tone: 'neutral' },
};
export const failedBreakMeta = tier => FAILED_BREAK_TIER[tier] ?? { label: tidy(tier), tone: 'neutral' };

const SWING_MICROSCOPE_TIER = {
  DANGER_EXIT_BEAR_SWING_LONG: { label: 'ALARM DINI 30m/1H/2H: Amankan untung Swing Long Bear!', tone: 'critical' },
  DANGER_EXIT_BEAR_SWING_SHORT: { label: 'ALARM DINI 30m/1H/2H: Amankan untung Swing Short Bear!', tone: 'warning' },
  CONFIRMED_2H_SNIPER_SWING_LONG: { label: 'Sniper 2H Macro Swing Long AKTIF (WR 61,3% · PF 3,43)', tone: 'good' },
  CONFIRMED_1H_EARLY_SWING_LONG: { label: 'Sniper Dini 1H Macro Swing Long AKTIF (PF 2,09)', tone: 'good' },
  CONFIRMED_EARLY_1H_BEAR_TRAP: { label: 'Deteksi Dini 1H Bear-Trap Reclaim (+1–3j < 4H · PF 2,62)', tone: 'good' },
  INTRA_4H_ST_PIERCE_WAIT_4H_CLOSE: { label: 'Tusukan di bawah 4H ST: tahan! 49,4% mental +2% (tunggu 4H tutup)', tone: 'warning' },
  WATCH_VALUE_ZONE_WAIT_2H_RECLAIM: { label: 'Zona diskon siap — tunggu Higher-Low 2H + Spot beli', tone: 'info' },
  BLOCKED_US_COINBASE_DUMPING: { label: 'Sniper LTF ditahan: Coinbase AS masih jualan', tone: 'warning' },
  BLOCKED_BEAR_NO_MANS_LAND: { label: 'Sniper LTF dikunci: Bear tanggung (> 0,82x 200D EMA)', tone: 'warning' },
  BLOCKED_HOLLOW_1H_NO_SPOT: { label: 'Reclaim 1H kosong tanpa beli Spot (diblokir)', tone: 'warning' },
  BULL_REGIME_HOLD_4H_ST: { label: 'Musim Naik: alarm early-exit dimatikan (kawal 4H ST)', tone: 'info' },
  INACTIVE: { label: 'Tenang / mikroskop siaga di zona HTF', tone: 'neutral' },
};
export const swingMicroscopeMeta = tier => SWING_MICROSCOPE_TIER[tier] ?? { label: tidy(tier), tone: 'neutral' };

const HIGH_BOUNCE_ROCKET_TIER = {
  HIGH_BOUNCE_ROCKET_IGNITION: { label: 'ROKET PANTULAN TINGGI AKTIF (Bensin Short + Api Tunai!)', tone: 'critical' },
  HOLLOW_DEAD_CAT_TRAP_LONGS: { label: 'PANTULAN KOSONG DEAD-CAT (Trapped Longs · Aman Tahan Short)', tone: 'good' },
  TRAPPED_SHORTS_FUEL_BUILDING: { label: 'Siaga: Trapped Short menumpuk di bawah (awas pantulan!)', tone: 'warning' },
  TRAPPED_LONGS_FUEL_BUILDING: { label: 'Siaga: Trapped Long nyangkut di atas (rawan dibilas)', tone: 'info' },
  WATCH_BOUNCE_WINDOW_WAIT_CASH_IGNITION: { label: 'Pantulan awal +1,5%..+3,8% (cek api Spot & Coinbase AS)', tone: 'warning' },
  INACTIVE: { label: 'Belum ada bensin pantulan tinggi / jebakan baru', tone: 'neutral' },
};
export const highBounceRocketMeta = tier => HIGH_BOUNCE_ROCKET_TIER[tier] ?? { label: tidy(tier), tone: 'neutral' };

const DOMINANT_3WAY = {
  STAY_INSIDE_CHOP: 'Bertahan menyamping di dalam rentang',
  BREAK_UP_FAVORED: 'Condong menembus atap atas',
  BREAK_DOWN_FAVORED: 'Condong menjebol lantai bawah',
};
export const dominant3Way = code => pick(DOMINANT_3WAY, code);

const OI_REGIME = {
  SHORT_COVERING: { label: 'Short covering (shorters tutup posisi, bukan beli baru)', tone: 'warning' },
  NEW_LONGS_ENTERING: { label: 'Long baru masuk (cek dukungan Coinbase AS)', tone: 'info' },
  NEW_SHORTS_ENTERING: { label: 'Shorters baru masuk menekan harga', tone: 'serious' },
  LONG_LIQUIDATION_FLUSH: { label: 'Cuci / likuidasi posisi Long', tone: 'critical' },
  FLAT_BALANCED: { label: 'Kontrak tenang / seimbang', tone: 'neutral' },
  UNAVAILABLE: { label: 'Menunggu data OI per jam', tone: 'neutral' },
};
export const oiRegimeMeta = code => OI_REGIME[code] ?? { label: tidy(code), tone: 'neutral' };

const FLOW_DRIVER = {
  GENUINE_SPOT_LED: { label: 'Didorong belanja tunai (Spot)', tone: 'good' },
  HOLLOW_PERP_LED: { label: 'Reli kosong utang (Perp >> Spot)', tone: 'warning' },
  SPOT_SELLING_PRESSURE: { label: 'Tekanan jual tunai (Spot)', tone: 'critical' },
  PERP_SHORT_PRESSURE: { label: 'Tekanan jual kontrak (Perp)', tone: 'serious' },
  MIXED_NEUTRAL: { label: 'Spot & Perp berimbang', tone: 'neutral' },
};
export const flowDriverMeta = code => FLOW_DRIVER[code] ?? { label: tidy(code), tone: 'neutral' };

const LS_STANCE = {
  WHALE_SHORT_VS_RETAIL_LONG: { label: 'Paus lawan arus Short vs Ritel Long', tone: 'critical' },
  WHALE_NET_SHORT: { label: 'Paus pasang Net Short (< 1,00×)', tone: 'serious' },
  WHALE_LESS_LONG: { label: 'Paus lebih hati-hati dari Ritel', tone: 'warning' },
  WHALE_ACCUM_VS_RETAIL_FEAR: { label: 'Paus serok Long saat Ritel takut', tone: 'good' },
  BOTH_LONG: { label: 'Ritel & Paus sama-sama condong Long', tone: 'info' },
  RETAIL_CROWDED_LONG: { label: 'Ritel ramai nge-Long (data Paus tidak dibuka)', tone: 'warning' },
  RETAIL_COOL_OR_FEAR: { label: 'Ritel dingin / kapok Long (≤ 1,20×)', tone: 'good' },
  BALANCED: { label: 'Imbang / netral', tone: 'neutral' },
};
export const lsStanceMeta = code => LS_STANCE[code] ?? { label: tidy(code), tone: 'neutral' };

const LS_REGIME = {
  RETAIL_LONG_WHALE_SPLIT_SHORT: { label: 'Ritel ramai Long · sebagian Paus lawan arus Short', tone: 'warning' },
  RETAIL_CROWDED_LONG_ALL: { label: 'Ritel padat di sisi Long (belum kapitulasi)', tone: 'serious' },
  RETAIL_CAPITULATED_BOTTOM_ZONE: { label: 'Ritel sudah dingin / kapok Long (≤ 1,20×)', tone: 'good' },
  BALANCED: { label: 'Posisi Ritel & Paus berimbang', tone: 'info' },
};
export const lsRegimeMeta = code => LS_REGIME[code] ?? { label: tidy(code), tone: 'neutral' };
