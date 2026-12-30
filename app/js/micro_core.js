// Pure microstructure math shared by the browser's 2-minute live orderflow/orderbook poller
// and unit tests. Zero DOM, zero network calls.

export function classifyOiMove(pxPct, oiPct) {
  if (pxPct == null || oiPct == null || !isFinite(pxPct) || !isFinite(oiPct)) return 'UNAVAILABLE';
  if (pxPct >= 0.12 && oiPct <= -0.06) return 'SHORT_COVERING';
  if (pxPct >= 0.12 && oiPct >= 0.06) return 'NEW_LONGS_ENTERING';
  if (pxPct <= -0.12 && oiPct >= 0.06) return 'NEW_SHORTS_ENTERING';
  if (pxPct <= -0.12 && oiPct <= -0.06) return 'LONG_LIQUIDATION_FLUSH';
  return 'FLAT_BALANCED';
}

export function classifyFlowDriver(spotBtc, perpBtc) {
  if (perpBtc != null && perpBtc >= 150 && (spotBtc ?? 0) < perpBtc * 0.35) return 'HOLLOW_PERP_LED';
  if (spotBtc != null && spotBtc >= 120 && (perpBtc == null || spotBtc >= perpBtc * 0.5)) return 'GENUINE_SPOT_LED';
  if (spotBtc != null && spotBtc <= -120) return 'SPOT_SELLING_PRESSURE';
  if (perpBtc != null && perpBtc <= -150 && (spotBtc ?? 0) > -60) return 'PERP_SHORT_PRESSURE';
  return 'MIXED_NEUTRAL';
}

export function buildLiveOrderbookWalls({ livePx, cbBook = null, binBook = null } = {}) {
  if (!(livePx > 0) || (!cbBook && !binBook)) return null;
  const step = livePx >= 80000 ? 1000 : 500;
  const minPx = livePx * 0.85;
  const maxPx = livePx * 1.15;
  const bidMap = new Map();
  const askMap = new Map();

  const addLevels = (rows, map, side) => {
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      const px = Number(r[0]), sz = Number(r[1]);
      if (!isFinite(px) || !isFinite(sz) || sz <= 0) continue;
      if (side === 'bid' && (px < minPx || px > livePx)) continue;
      if (side === 'ask' && (px < livePx || px > maxPx)) continue;
      const lo = Math.floor(px / step) * step;
      map.set(lo, (map.get(lo) || 0) + sz);
    }
  };
  addLevels(cbBook?.bids, bidMap, 'bid');
  addLevels(binBook?.bids, bidMap, 'bid');
  addLevels(cbBook?.asks, askMap, 'ask');
  addLevels(binBook?.asks, askMap, 'ask');

  const bids = [], asks = [];
  for (const [lo, btc] of bidMap.entries()) {
    if (btc >= 60) bids.push({ lo, hi: lo + step, btc: +btc.toFixed(1) });
  }
  for (const [lo, btc] of askMap.entries()) {
    if (btc >= 40) asks.push({ lo, hi: lo + step, btc: +btc.toFixed(1) });
  }
  bids.sort((a, b) => b.lo - a.lo);
  asks.sort((a, b) => a.lo - b.lo);

  const topBids = bids.slice(0, 8);
  const topAsks = asks.slice(0, 8);
  if (!topBids.length && !topAsks.length) return null;

  const minGap = step * 2;
  let downsideAirPocket = null;
  if (topBids.length) {
    let prevFloor = Math.floor(livePx / step) * step;
    for (const w of topBids) {
      const gap = prevFloor - w.hi;
      if (gap >= minGap) {
        downsideAirPocket = {
          from_usd: prevFloor,
          to_usd: w.hi,
          gap_usd: Math.round(gap),
          gap_pct: +((gap / livePx) * 100).toFixed(2),
          landing_wall_label: `$${w.lo.toLocaleString('en-US')}–$${w.hi.toLocaleString('en-US')} (${w.btc} BTC)`,
        };
        break;
      }
      prevFloor = w.lo;
    }
  }

  let upsideAirPocket = null;
  if (topAsks.length) {
    let prevCeil = Math.ceil(livePx / step) * step;
    for (const w of topAsks) {
      const gap = w.lo - prevCeil;
      if (gap >= minGap) {
        upsideAirPocket = {
          from_usd: prevCeil,
          to_usd: w.lo,
          gap_usd: Math.round(gap),
          gap_pct: +((gap / livePx) * 100).toFixed(2),
          ceiling_wall_label: `$${w.lo.toLocaleString('en-US')}–$${w.hi.toLocaleString('en-US')} (${w.btc} BTC)`,
        };
        break;
      }
      prevCeil = w.hi;
    }
  }

  const bidSum = +(topBids.slice(0, 6).reduce((s, w) => s + (w.btc || 0), 0)).toFixed(1);
  const askSum = +(topAsks.slice(0, 6).reduce((s, w) => s + (w.btc || 0), 0)).toFixed(1);
  return {
    ref_spot_usd: Math.round(livePx),
    bucket_step_usd: step,
    bid_top6_total_btc: bidSum,
    ask_top6_total_btc: askSum,
    bid_ask_ratio: askSum > 0 ? +(bidSum / askSum).toFixed(2) : null,
    bids: topBids.map(w => ({
      ...w,
      dist_pct: +((((w.hi + w.lo) * 0.5 / livePx) - 1) * 100).toFixed(2),
    })),
    asks: topAsks.map(w => ({
      ...w,
      dist_pct: +((((w.hi + w.lo) * 0.5 / livePx) - 1) * 100).toFixed(2),
    })),
    downside_air_pocket: downsideAirPocket,
    upside_air_pocket: upsideAirPocket,
  };
}

export function parseLiveMicroPayload({
  nowMs = Date.now(),
  cbPx = null,
  refSpotPx = null,
  spotKlines1h = null,
  perpKlines1h = null,
  perpDeltaSource = null,
  oiPoints = null,
  oiLiveBtc = null,
  oiSource = null,
  hlOiBtc = null,
  hlBasisUsd = null,
  hlPremBps = null,
  okxNextFundingPct = null,
  cbBook = null,
  binBook = null,
  prevWalls = null,
} = {}) {
  let cbPremUsd = null, cbPremBps = null;
  if (cbPx > 0 && refSpotPx > 0) {
    cbPremUsd = +(cbPx - refSpotPx).toFixed(1);
    cbPremBps = +(((cbPx / refSpotPx) - 1) * 10000).toFixed(1);
  }

  let spot1hBtc = null, spotLive1hBtc = null, spot4hBtc = null;
  let price1hPct = null, price4hPct = null, priceLive1hPct = null;
  let lastClosedClose = null;

  if (Array.isArray(spotKlines1h) && spotKlines1h.length >= 2) {
    const closed = spotKlines1h.filter(k => nowMs > +k[6]);
    const open = spotKlines1h.find(k => nowMs <= +k[6]);
    if (closed.length >= 1) {
      const cur = closed[closed.length - 1];
      lastClosedClose = +cur[4];
      spot1hBtc = Math.round(2 * +cur[9] - +cur[5]);
      if (closed.length >= 2 && +closed[closed.length - 2][4] > 0) {
        price1hPct = +(((+cur[4] / +closed[closed.length - 2][4]) - 1) * 100).toFixed(2);
      }
      if (closed.length >= 4) {
        spot4hBtc = Math.round(closed.slice(-4).reduce((s, k) => s + (2 * +k[9] - +k[5]), 0));
      }
      if (closed.length >= 5 && +closed[closed.length - 5][4] > 0) {
        price4hPct = +(((+cur[4] / +closed[closed.length - 5][4]) - 1) * 100).toFixed(2);
      }
    }
    if (open) {
      spotLive1hBtc = Math.round(2 * +open[9] - +open[5]);
    }
  }

  const livePx = refSpotPx > 0 ? refSpotPx : (cbPx > 0 ? cbPx : lastClosedClose);
  if (livePx > 0 && lastClosedClose > 0) {
    priceLive1hPct = +(((livePx / lastClosedClose) - 1) * 100).toFixed(2);
  }

  let perp1hBtc = null, perpLive1hBtc = null, perp4hBtc = null;
  if (Array.isArray(perpKlines1h) && perpKlines1h.length >= 2) {
    const closedP = perpKlines1h.filter(k => nowMs > +k[6]);
    const openP = perpKlines1h.find(k => nowMs <= +k[6]);
    if (closedP.length >= 1) {
      const curP = closedP[closedP.length - 1];
      perp1hBtc = Math.round(2 * +curP[9] - +curP[5]);
      if (closedP.length >= 4) {
        perp4hBtc = Math.round(closedP.slice(-4).reduce((s, k) => s + (2 * +k[9] - +k[5]), 0));
      }
    }
    if (openP) {
      perpLive1hBtc = Math.round(2 * +openP[9] - +openP[5]);
    }
  }

  let oiLatestBtc = oiLiveBtc > 0 ? Math.round(oiLiveBtc) : null;
  let oi1hChgBtc = null, oi1hChgPct = null, oi4hChgBtc = null, oi4hChgPct = null;
  let oiLive1hChgBtc = null, oiLive1hChgPct = null;

  if (Array.isArray(oiPoints) && oiPoints.length >= 1) {
    const sorted = [...oiPoints]
      .filter(p => p && isFinite(p.t) && p.oi_btc > 0)
      .sort((a, b) => a.t - b.t);
    if (sorted.length >= 1) {
      const pCur = sorted[sorted.length - 1];
      if (!oiLatestBtc) oiLatestBtc = Math.round(pCur.oi_btc);
      if (oiLiveBtc > 0 && pCur.oi_btc > 0) {
        oiLive1hChgBtc = Math.round(oiLiveBtc - pCur.oi_btc);
        oiLive1hChgPct = +(((oiLiveBtc / pCur.oi_btc) - 1) * 100).toFixed(2);
      }
      if (sorted.length >= 2) {
        const pPrev1 = sorted[sorted.length - 2];
        oi1hChgBtc = Math.round(pCur.oi_btc - pPrev1.oi_btc);
        oi1hChgPct = +(((pCur.oi_btc / pPrev1.oi_btc) - 1) * 100).toFixed(2);
      }
      if (sorted.length >= 5) {
        const pPrev4 = sorted[sorted.length - 5];
        oi4hChgBtc = Math.round(pCur.oi_btc - pPrev4.oi_btc);
        oi4hChgPct = +(((pCur.oi_btc / pPrev4.oi_btc) - 1) * 100).toFixed(2);
      }
    }
  }

  const intradayFlowPatch = {};
  const putFlow = (k, v) => { if (v != null && (typeof v !== 'number' || isFinite(v))) intradayFlowPatch[k] = v; };
  putFlow('price_1h_chg_pct', price1hPct);
  putFlow('price_4h_chg_pct', price4hPct);
  putFlow('price_live_1h_chg_pct', priceLive1hPct);
  putFlow('spot_delta_1h_btc', spot1hBtc);
  putFlow('spot_delta_live_1h_btc', spotLive1hBtc);
  putFlow('spot_delta_4h_btc', spot4hBtc);
  putFlow('perp_delta_1h_btc', perp1hBtc);
  putFlow('perp_delta_live_1h_btc', perpLive1hBtc);
  putFlow('perp_delta_4h_btc', perp4hBtc);
  if (perp1hBtc != null && perpDeltaSource) putFlow('perp_delta_source', perpDeltaSource);
  if (spot1hBtc != null || perp1hBtc != null) {
    putFlow('flow_driver_1h', classifyFlowDriver(spot1hBtc, perp1hBtc));
  }
  if (spotLive1hBtc != null || perpLive1hBtc != null) {
    putFlow('flow_driver_live_1h', classifyFlowDriver(spotLive1hBtc, perpLive1hBtc));
  }
  if (oiSource && (oiLatestBtc != null || oiLive1hChgPct != null)) putFlow('oi_source', oiSource);
  putFlow('oi_latest_btc', oiLatestBtc);
  putFlow('oi_1h_chg_btc', oi1hChgBtc);
  putFlow('oi_1h_chg_pct', oi1hChgPct);
  putFlow('oi_4h_chg_btc', oi4hChgBtc);
  putFlow('oi_4h_chg_pct', oi4hChgPct);
  putFlow('oi_live_1h_chg_btc', oiLive1hChgBtc);
  putFlow('oi_live_1h_chg_pct', oiLive1hChgPct);
  if (price1hPct != null && oi1hChgPct != null) {
    putFlow('oi_regime_1h', classifyOiMove(price1hPct, oi1hChgPct));
  }
  if (price4hPct != null && oi4hChgPct != null) {
    putFlow('oi_regime_4h', classifyOiMove(price4hPct, oi4hChgPct));
  }
  if (priceLive1hPct != null && oiLive1hChgPct != null) {
    putFlow('oi_regime_live_1h', classifyOiMove(priceLive1hPct, oiLive1hChgPct));
  }
  putFlow('hl_oi_btc', hlOiBtc);
  putFlow('hl_basis_usd', hlBasisUsd);
  putFlow('hl_prem_bps', hlPremBps);
  putFlow('okx_next_funding_8h_pct', okxNextFundingPct);

  const microPatch = {};
  const putMic = (k, v) => { if (v != null && (typeof v !== 'number' || isFinite(v))) microPatch[k] = v; };
  putMic('cb_prem_usd', cbPremUsd);
  putMic('cb_prem_bps', cbPremBps);
  putMic('binance_spot_delta_1h_btc', spot1hBtc);
  putMic('binance_spot_delta_live_1h_btc', spotLive1hBtc);
  putMic('bin_spot_delta_4h_latest_btc', spot4hBtc);
  putMic('hl_oi_btc', hlOiBtc);
  putMic('hl_basis_usd', hlBasisUsd);
  putMic('hl_prem_bps', hlPremBps);
  putMic('okx_next_funding_8h_pct', okxNextFundingPct);

  const freshWalls = buildLiveOrderbookWalls({ livePx, cbBook, binBook });
  const orderbookWalls = freshWalls || prevWalls || null;

  const hasAny = Object.keys(intradayFlowPatch).length > 0 || Object.keys(microPatch).length > 0 || !!orderbookWalls;
  if (!hasAny) return null;

  return {
    at_ms: nowMs,
    at_utc: new Date(nowMs).toISOString(),
    cb: (cbPremBps != null && cbPremUsd != null)
      ? { at_ms: nowMs, prem_bps: cbPremBps, prem_usd: cbPremUsd, coinbase: cbPx, ref: refSpotPx, ref_name: 'Binance' }
      : null,
    microPatch,
    intraday_flow: intradayFlowPatch,
    orderbook_walls: orderbookWalls,
  };
}
