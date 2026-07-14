/**
 * Orion Trading Bot — Technical Analyzer
 * Full port of OrionAnalyzer.kt to JavaScript
 */

const OrionAnalyzer = (() => {

  function atr(klines, period = 14) {
    if (klines.length <= period) return 0;
    const trList = [];
    for (let i = 1; i < klines.length; i++) {
      const cur = klines[i], prev = klines[i - 1];
      const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
      trList.push(tr);
    }
    if (trList.length < period) return 0;
    return trList.slice(-period).reduce((a, b) => a + b, 0) / period;
  }

  function inKillZone() {
    const h = new Date().getUTCHours();
    return (h >= 7 && h <= 10) || (h >= 12 && h <= 16);
  }

  function rsi(closes, period = 14) {
    if (closes.length <= period) return 50;
    let gains = 0, losses = 0;
    for (let i = closes.length - period; i < closes.length; i++) {
      const ch = closes[i] - closes[i - 1];
      if (ch > 0) gains += ch; else losses -= ch;
    }
    const avgGain = gains / period, avgLoss = losses / period;
    if (avgLoss === 0) return 100;
    return 100 - 100 / (1 + avgGain / avgLoss);
  }

  function ema(closes, span) {
    if (closes.length < span) return closes[closes.length - 1] || 0;
    const alpha = 2 / (span + 1);
    let val = closes.slice(0, span).reduce((a, b) => a + b, 0) / span;
    for (let i = span; i < closes.length; i++) val = closes[i] * alpha + val * (1 - alpha);
    return val;
  }

  function emaConfirmation(closes, trend) {
    if (closes.length < 60) return false;
    const e21 = ema(closes, 21), e50 = ema(closes, 50), last = closes[closes.length - 1];
    if (trend === 'صاعد') return last > e21 && e21 > e50;
    if (trend === 'هابط') return last < e21 && e21 < e50;
    return false;
  }

  function getBias(klines) {
    if (klines.length < 10) return 'محايد';
    const closes = klines.slice(-120).map(k => k.close);
    if (closes.length < 7) return 'محايد';
    const ptsH = [], ptsL = [];
    for (let i = 3; i < closes.length - 3; i++) {
      const win = closes.slice(i - 3, i + 4);
      if (closes[i] === Math.max(...win)) ptsH.push(closes[i]);
      if (closes[i] === Math.min(...win)) ptsL.push(closes[i]);
    }
    if (ptsH.length < 3 || ptsL.length < 3) return 'محايد';
    const h = ptsH.slice(-3), l = ptsL.slice(-3);
    if (h[2] > h[1] && h[1] > h[0] && l[2] > l[1] && l[1] > l[0]) return 'صاعد';
    if (h[2] < h[1] && h[1] < h[0] && l[2] < l[1] && l[1] < l[0]) return 'هابط';
    return 'محايد';
  }

  function marketStructure(klines4h, klines1h) {
    const t4 = getBias(klines4h), t1 = getBias(klines1h);
    if (t4 === t1 && t4 !== 'محايد') return t4;
    if (t1 !== 'محايد') return t1;
    return t4;
  }

  function dailyTrend(klinesDaily) {
    if (klinesDaily.length < 50) return 'محايد';
    const closes = klinesDaily.slice(-80).map(k => k.close);
    const sma10 = closes.slice(-10).reduce((a, b) => a + b, 0) / 10;
    const sma40 = closes.slice(-40).reduce((a, b) => a + b, 0) / 40;
    return sma10 > sma40 ? 'صاعد' : 'هابط';
  }

  function liqPools(klines) {
    if (klines.length < 10) return { eqH: false, eqL: false, swH: false, swL: false };
    const last100 = klines.slice(-100);
    const highs = last100.map(k => k.high.toFixed(3));
    const lows = last100.map(k => k.low.toFixed(3));
    const hCounts = {}, lCounts = {};
    highs.forEach(h => { hCounts[h] = (hCounts[h] || 0) + 1; });
    lows.forEach(l => { lCounts[l] = (lCounts[l] || 0) + 1; });
    const eqH = Object.values(hCounts).some(c => c >= 2);
    const eqL = Object.values(lCounts).some(c => c >= 2);
    const prev99 = klines.slice(-100, -1);
    const swH = klines[klines.length - 1].high > Math.max(...prev99.map(k => k.high));
    const swL = klines[klines.length - 1].low < Math.min(...prev99.map(k => k.low));
    return { eqH, eqL, swH, swL };
  }

  function liqZones(klines) {
    if (klines.length < 120) return false;
    const last120 = klines.slice(-120);
    const hCounts = {}, lCounts = {};
    last120.forEach(k => {
      const hk = k.high.toFixed(3), lk = k.low.toFixed(3);
      hCounts[hk] = (hCounts[hk] || 0) + 1;
      lCounts[lk] = (lCounts[lk] || 0) + 1;
    });
    return Object.values(hCounts).some(c => c > 3) || Object.values(lCounts).some(c => c > 3);
  }

  function fvg(klines, trend) {
    if (klines.length < 5) return false;
    const startIdx = Math.max(2, klines.length - 30);
    for (let i = startIdx; i < klines.length - 2; i++) {
      const price = klines[i].close;
      const minGap = price * 0.0005;
      if ((klines[i - 1].low - klines[i + 1].high) >= minGap && trend !== 'هابط') return true;
      if ((klines[i + 1].low - klines[i - 1].high) >= minGap && trend !== 'صاعد') return true;
    }
    return false;
  }

  function orderBlock(klines, trend) {
    if (klines.length < 20) return false;
    const last15 = klines.slice(-15);
    const obCandlesFiltered = last15.filter(k => {
      const body = Math.abs(k.close - k.open), range = k.high - k.low;
      return range > 0 && body / range < 0.35;
    });
    if (obCandlesFiltered.length === 0) return false;
    const lastClose = klines[klines.length - 1].close;
    if (trend === 'صاعد') return Math.abs(lastClose - Math.min(...obCandlesFiltered.map(k => k.low))) / lastClose < 0.05;
    if (trend === 'هابط') return Math.abs(lastClose - Math.max(...obCandlesFiltered.map(k => k.high))) / lastClose < 0.05;
    return false;
  }

  function breaker(klines, trend) {
    if (klines.length < 40 || trend === 'محايد') return false;
    const last20Mean = klines.slice(-20).map(k => k.high - k.low).reduce((a, b) => a + b, 0) / 20;
    const r = klines.slice(-12).filter(k => {
      const body = Math.abs(k.close - k.open), range = k.high - k.low;
      return range > 0 && body / range > 0.6 && range > last20Mean;
    });
    if (r.length === 0) return false;
    const last = klines[klines.length - 1];
    if (trend === 'صاعد') { const b = r.filter(k => k.close < k.open); return b.length > 0 && last.low <= b[b.length - 1].high && b[b.length - 1].high <= last.high; }
    else { const b = r.filter(k => k.close > k.open); return b.length > 0 && last.low <= b[b.length - 1].low && b[b.length - 1].low <= last.high; }
  }

  function mitigation(klines, trend) {
    if (klines.length < 50 || trend === 'محايد') return false;
    const last25Mean = klines.slice(-25).map(k => k.high - k.low).reduce((a, b) => a + b, 0) / 25;
    const z = klines.slice(-20).filter(k => {
      const body = Math.abs(k.close - k.open), range = k.high - k.low;
      return range > 0 && body / range > 0.5 && range > last25Mean;
    });
    if (z.length === 0) return false;
    const last = klines[klines.length - 1];
    const minLow = Math.min(...z.map(k => k.low)), maxHigh = Math.max(...z.map(k => k.high));
    return last.close >= minLow && last.close <= maxHigh;
  }

  function smartTrap(klines) {
    if (klines.length < 20) return false;
    const last10 = klines.slice(-10), last = last10[last10.length - 1];
    const body = Math.abs(last.close - last.open), rng = last.high - last.low;
    if (rng <= 0) return false;
    const longWick = (rng - body) / rng > 0.6;
    const prev9 = last10.slice(0, -1);
    const ph = Math.max(...prev9.map(k => k.high)), pl = Math.min(...prev9.map(k => k.low));
    return longWick && ((last.high > ph && last.close < ph) || (last.low < pl && last.close > pl));
  }

  function volImbalance(klines) {
    if (klines.length < 40) return false;
    const volumes = klines.slice(-30).map(k => k.volume);
    const avg = volumes.slice(0, -1).reduce((a, b) => a + b, 0) / (volumes.length - 1);
    return klines[klines.length - 1].volume > avg * 2.0;
  }

  function clusterPressure(klines5m) {
    if (klines5m.length < 40) return false;
    const volumes = klines5m.slice(-40).map(k => k.volume);
    const avg = volumes.slice(0, -1).reduce((a, b) => a + b, 0) / (volumes.length - 1);
    return klines5m[klines5m.length - 1].volume > avg * 1.8;
  }

  function elliott3(klines1h, trend) {
    if (klines1h.length < 80 || trend === 'محايد') return false;
    const last80 = klines1h.slice(-80);
    const pctChanges = [];
    for (let i = 1; i < last80.length; i++) {
      const prev = last80[i - 1].close;
      pctChanges.push(prev > 0 ? (last80[i].close - prev) / prev : 0);
    }
    const rolling10 = pctChanges.slice(-10).reduce((a, b) => a + b, 0) / 10;
    const meanPct = pctChanges.reduce((a, b) => a + b, 0) / pctChanges.length;
    const volumes = last80.map(k => k.volume);
    const bv = volumes.slice(-20, -10).reduce((a, b) => a + b, 0) / 10;
    const lv = volumes[volumes.length - 1];
    if (trend === 'صاعد') return rolling10 > 0 && rolling10 > meanPct * 1.5 && lv > bv * 1.3;
    return rolling10 < 0 && rolling10 < meanPct * 1.5 && lv > bv * 1.3;
  }

  function candles(klines) {
    if (klines.length < 5) return { pin: false, engulfing: false, doji: false, wick: false };
    const last = klines[klines.length - 1], prev = klines[klines.length - 2];
    const body = Math.abs(last.close - last.open);
    const rng = Math.max(0.0001, last.high - last.low);
    const uw = last.high - Math.max(last.open, last.close);
    const lw = Math.min(last.open, last.close) - last.low;
    return {
      pin: body / rng < 0.3 && (uw / rng > 0.6 || lw / rng > 0.6),
      engulfing: (last.close > last.open && prev.close < prev.open && last.close >= prev.open && last.open <= prev.close) ||
                 (last.close < last.open && prev.close > prev.open && last.close <= prev.open && last.open >= prev.close),
      doji: body / rng < 0.1,
      wick: uw / rng > 0.5 || lw / rng > 0.5
    };
  }

  function checkIrrationalMarket(klines5m, klines15m) {
    if (klines5m.length < 10 || klines15m.length < 10) return false;
    for (const k of klines5m.slice(-2)) {
      if ((k.high - k.low) / k.open > 0.035) return true;
    }
    for (const k of klines15m.slice(-2)) {
      if ((k.high - k.low) / k.open > 0.05) return true;
    }
    const latest5m = klines5m[klines5m.length - 1];
    const prev5m = klines5m.slice(-11, -1);
    if (prev5m.length > 0) {
      const avgVol = prev5m.map(k => k.volume).reduce((a, b) => a + b, 0) / prev5m.length;
      const rangePct = (latest5m.high - latest5m.low) / latest5m.open;
      if (latest5m.volume > avgVol * 5.5 && rangePct > 0.02) return true;
    }
    return false;
  }

  function volumeAnalysis(klines1h, klines4h) {
    if (klines1h.length < 40 || klines4h.length < 20) {
      return { volTrend: 'محايد', volStrength: 'عادي', prediction: 'محايد', description: 'لا توجد بيانات حجم كافية' };
    }
    const v1h = klines1h.slice(-50).map(k => k.volume);
    const c1h = klines1h.slice(-50).map(k => k.close);
    const volAvg = v1h.reduce((a, b) => a + b, 0) / v1h.length;
    const volNow = v1h[v1h.length - 1];
    const volRatio = volAvg > 0 ? volNow / volAvg : 1;
    const volStrength = volRatio >= 3 ? 'ضخم جداً' : volRatio >= 2 ? 'ضخم' : volRatio >= 1.5 ? 'مرتفع' : volRatio < 0.5 ? 'ضعيف جداً' : 'عادي';
    const priceUp = c1h[c1h.length - 1] > c1h[c1h.length - 6];
    const volRising = v1h.slice(-5).reduce((a, b) => a + b, 0) / 5 > v1h.slice(-45, -5).reduce((a, b) => a + b, 0) / 40;
    let prediction = 'محايد';
    if (priceUp && volRising) prediction = 'صاعد';
    else if (!priceUp && volRising) prediction = 'هابط';
    const last20_4h = klines4h.slice(-20);
    const greenVol = last20_4h.filter(k => k.close > k.open).reduce((a, k) => a + k.volume, 0);
    const redVol = last20_4h.filter(k => k.close < k.open).reduce((a, k) => a + k.volume, 0);
    const total4hVol = greenVol + redVol;
    const buyPct = total4hVol > 0 ? Math.round(greenVol / total4hVol * 100) : 50;
    const description = `حجم: ${volRatio.toFixed(1)}x (${volStrength}) | مشتريات 4H: ${buyPct}%`;
    return { volTrend: priceUp ? 'صاعد' : 'هابط', volStrength, prediction, description, buyPct };
  }

  function score(trend, fvgVal, ob, brk, mit, lp, lz, clust, closes15m, stm, vi, mtl, el3, cp, e5m, emaOk, volPred) {
    let s = 0;
    if (trend === 'صاعد' || trend === 'هابط') s += 20;
    if (emaOk) s += 10;
    if (fvgVal) s += 8;
    if (ob) s += 10;
    if (brk) s += 8;
    if (mit) s += 8;
    if (lp.eqH || lp.eqL) s += 6;
    if (lp.swH || lp.swL) s += 12;
    if (lz) s += 6;
    const rv = rsi(closes15m);
    if (rv >= 35 && rv <= 65) s += 6;
    if (rv > 70 || rv < 30) s += 4;
    if (clust) s += 8;
    if (stm) s += 10;
    if (vi) s += 6;
    if (mtl) s += 6;
    if (el3) s += 10;
    if (cp.pin) s += 4;
    if (cp.engulfing) s += 5;
    if (cp.wick) s += 4;
    if (e5m) s += 8;
    if (volPred === trend && trend !== 'محايد') s += 10;
    s = Math.max(0, Math.min(100, s));
    const p = s <= 40 ? 50 + s / 40 * 10 : 60 + (s - 40) / 50 * 35;
    return Math.max(50, Math.min(95, Math.round(p)));
  }

  function quality(prob, conf) {
    if (prob >= 85 && conf >= 8) return 'A';
    if (prob >= 75 && conf >= 5) return 'B';
    return 'C';
  }

  function buildRr(trend, fvgVal, ob, brk, mit, lp, lz, clust, prob, stm, emaOk) {
    let rr = 1.4;
    if (trend !== 'محايد') rr += 0.15;
    if (emaOk) rr += 0.1;
    if (fvgVal) rr += 0.1;
    if (ob) rr += 0.1;
    if (brk || mit) rr += 0.1;
    if (lp.swH || lp.swL) rr += 0.15;
    if (clust) rr += 0.1;
    if (lz) rr += 0.05;
    if (stm) rr += 0.1;
    if (prob >= 85) rr += 0.15; else if (prob >= 80) rr += 0.1;
    return Math.round(Math.max(1.4, Math.min(2.2, rr)) * 10) / 10;
  }

  // Fibonacci Retracement
  function fibonacciRetracement(klines, trend) {
    if (klines.length < 50) return [false, ''];
    const last50 = klines.slice(-50);
    const maxH = Math.max(...last50.map(k => k.high));
    const minL = Math.min(...last50.map(k => k.low));
    const range = maxH - minL;
    if (range <= 0) return [false, ''];
    const lastClose = klines[klines.length - 1].close;
    const retrace = trend === 'صاعد' ? (maxH - lastClose) / range : (lastClose - minL) / range;
    const levels = [0.382, 0.5, 0.618, 0.705, 0.786];
    const matched = levels.some(l => Math.abs(retrace - l) < 0.03);
    const nearestLevel = levels.reduce((best, l) => Math.abs(l - retrace) < Math.abs(best - retrace) ? l : best, levels[0]);
    return [matched, matched ? `Fibonacci ${(nearestLevel * 100).toFixed(1)}% عند ${lastClose.toFixed(4)}` : ''];
  }

  // Supply & Demand
  function supplyDemandAnalysis(klines, trend) {
    if (klines.length < 40) return [false, ''];
    const lookback = klines.slice(-40);
    const zones = [];
    for (let i = 1; i < lookback.length - 1; i++) {
      const prev = lookback[i - 1], cur = lookback[i], next = lookback[i + 1];
      const impulseUp = next.close > cur.high * 1.005;
      const impulseDown = next.close < cur.low * 0.995;
      if (impulseUp) zones.push({ type: 'demand', high: cur.high, low: cur.low });
      if (impulseDown) zones.push({ type: 'supply', high: cur.high, low: cur.low });
    }
    if (zones.length === 0) return [false, ''];
    const lastClose = klines[klines.length - 1].close;
    const activeZone = zones.slice(-5).find(z =>
      (trend === 'صاعد' && z.type === 'demand' && lastClose >= z.low && lastClose <= z.high * 1.01) ||
      (trend === 'هابط' && z.type === 'supply' && lastClose <= z.high && lastClose >= z.low * 0.99)
    );
    return [!!activeZone, activeZone ? `${activeZone.type === 'demand' ? 'منطقة طلب' : 'منطقة عرض'} [${activeZone.low.toFixed(4)} - ${activeZone.high.toFixed(4)}]` : ''];
  }

  // Wyckoff
  function wyckoffAnalysis(klines, trend) {
    if (klines.length < 60) return [false, ''];
    const last60 = klines.slice(-60);
    const closes = last60.map(k => k.close);
    const volumes = last60.map(k => k.volume);
    const avgVol = volumes.slice(0, 40).reduce((a, b) => a + b, 0) / 40;
    const recentVolSpike = volumes.slice(-10).some(v => v > avgVol * 2.5);
    const priceNarrows = () => {
      const recentHigh = Math.max(...closes.slice(-10)), recentLow = Math.min(...closes.slice(-10));
      const prevHigh = Math.max(...closes.slice(-30, -10)), prevLow = Math.min(...closes.slice(-30, -10));
      return (recentHigh - recentLow) < (prevHigh - prevLow) * 0.6;
    };
    const accumulation = trend === 'صاعد' && recentVolSpike && priceNarrows();
    const distribution = trend === 'هابط' && recentVolSpike && priceNarrows();
    return [accumulation || distribution, accumulation ? 'Wyckoff: طور تراكم مع حجم ضخم' : distribution ? 'Wyckoff: طور توزيع مع حجم ضخم' : ''];
  }

  // Gann Square of Nine
  function gannSquareOfNine(price, trend) {
    if (price <= 0) return [false, ''];
    const sqrtPrice = Math.sqrt(price);
    const gannLevels = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1.0];
    const matched = gannLevels.some(l => {
      const level = Math.pow(Math.round(sqrtPrice) + l, 2);
      return Math.abs(price - level) / price < 0.005;
    });
    return [matched, matched ? `Gann Square مستوى قريب: ${price.toFixed(4)}` : ''];
  }

  // Liquidation Analysis
  function liquidationAnalysis(klines15m, trend) {
    if (klines15m.length < 30) return [false, ''];
    const last30 = klines15m.slice(-30);
    const maxHigh = Math.max(...last30.map(k => k.high));
    const minLow = Math.min(...last30.map(k => k.low));
    const lastClose = klines15m[klines15m.length - 1].close;
    const nearHigh = Math.abs(lastClose - maxHigh) / lastClose < 0.008;
    const nearLow = Math.abs(lastClose - minLow) / lastClose < 0.008;
    if (trend === 'صاعد' && nearLow) return [true, `تصفية محتملة عند الدعم ${minLow.toFixed(4)}`];
    if (trend === 'هابط' && nearHigh) return [true, `تصفية محتملة عند المقاومة ${maxHigh.toFixed(4)}`];
    return [false, ''];
  }

  // Smart Liquidity Sweep
  function smartLiquiditySweep(klines4h, klines1h, klines15m) {
    if (klines4h.length < 20 || klines1h.length < 20) return { matched: false, desc: '' };
    const k4h_highs = klines4h.slice(-20).map(k => k.high);
    const k4h_lows = klines4h.slice(-20).map(k => k.low);
    const prevHigh4h = Math.max(...k4h_highs.slice(0, -1));
    const prevLow4h = Math.min(...k4h_lows.slice(0, -1));
    const lastK4h = klines4h[klines4h.length - 1];
    const swept = lastK4h.high > prevHigh4h || lastK4h.low < prevLow4h;
    if (!swept) return { matched: false, desc: '' };
    const lastK15m = klines15m[klines15m.length - 1];
    const prevHighs15m = klines15m.slice(-10, -1).map(k => k.high);
    const prevLows15m = klines15m.slice(-10, -1).map(k => k.low);
    const reversal = (lastK4h.high > prevHigh4h && lastK15m.close < lastK15m.open) ||
                     (lastK4h.low < prevLow4h && lastK15m.close > lastK15m.open);
    if (!reversal) return { matched: false, desc: '' };
    const isBullish = lastK4h.low < prevLow4h;
    return {
      matched: true,
      desc: isBullish ? `كنس سيولة صاعد: تجاوز ${prevLow4h.toFixed(4)} ثم عكس` : `كنس سيولة هابط: تجاوز ${prevHigh4h.toFixed(4)} ثم عكس`,
      isBullish
    };
  }

  // Gann Price Angle
  function gannPriceAngle(klines, trend) {
    if (klines.length < 30) return [false, ''];
    const last30 = klines.slice(-30);
    const rises = [];
    for (let i = 1; i < last30.length; i++) {
      const angle = Math.atan2(last30[i].close - last30[i - 1].close, 1) * (180 / Math.PI);
      rises.push(angle);
    }
    const avgAngle = rises.reduce((a, b) => a + b, 0) / rises.length;
    if (trend === 'صاعد' && avgAngle > 30 && avgAngle < 60) return [true, `زاوية Gann صاعدة: ${avgAngle.toFixed(1)}°`];
    if (trend === 'هابط' && avgAngle < -30 && avgAngle > -60) return [true, `زاوية Gann هابطة: ${avgAngle.toFixed(1)}°`];
    return [false, ''];
  }

  function isMemeCoin(symbol) {
    const memes = ['DOGE', 'SHIB', 'PEPE', 'WIF', 'BONK', 'FLOKI', 'BOME', 'NEIRO', 'MOODENG', 'GOAT', 'PNUT', 'TURBO', 'BRETT', 'MOG', 'POPCAT', 'PONKE', 'SLERF', 'WEN', 'MYRO', 'SAMO', 'FARTCOIN', 'SPX', 'MICHI', 'MEME', 'LADYS', 'BABYDOGE', 'SAITAMA', 'HOGE', 'COQ', 'KISS'];
    const base = symbol.replace('USDT', '').replace('USDC', '').toUpperCase();
    return memes.includes(base);
  }

  // Main analyze function
  function analyze(symbol, klines4h, klines1h, klines15m, klines5m, klinesDaily, isScalping = false, settings = {}, fearGreedValue = 50, marketTrendValue = 50) {
    if (!klines4h.length || !klines1h.length || !klines15m.length || !klines5m.length) return null;
    const lastPrice = klines5m[klines5m.length - 1].close;
    if (lastPrice <= 0) return null;

    const dt = isScalping ? marketStructure(klines4h, klines1h) : dailyTrend(klinesDaily);
    const tr = isScalping ? marketStructure(klines1h, klines15m) : marketStructure(klines4h, klines1h);
    if (tr === 'محايد') return null;

    const lp1h = liqPools(klines1h);
    const lp4h = liqPools(klines4h);
    const lz1h = liqZones(klines1h);
    const lz4h = liqZones(klines4h);
    const mtl = (lp1h.eqH || lp1h.eqL || lz1h) && (lp4h.eqH || lp4h.eqL || lz4h);

    const fvgVal = fvg(klines4h, tr) || fvg(klines1h, tr) || fvg(klines15m, tr);
    const ob = orderBlock(klines1h, tr);
    const brk = breaker(klines1h, tr);
    const mit = mitigation(klines1h, tr);
    const clust = clusterPressure(klines5m);
    const stm = smartTrap(klines1h);
    const vi = volImbalance(klines1h);
    const el3 = elliott3(klines1h, tr);
    const cp = candles(klines15m);
    const cp5m = candles(klines5m);
    const e5m = (cp5m.pin || cp5m.engulfing || cp5m.wick) && (clusterPressure(klines5m) || fvg(klines5m, tr));
    const closes1h = klines1h.map(k => k.close);
    const emaOk = emaConfirmation(closes1h, tr);
    const atrVal = isScalping ? atr(klines15m, 14) : atr(klines1h, 14);
    const va = volumeAnalysis(klines1h, klines4h);

    // News/Irrational market check
    const newsTime = checkIrrationalMarket(klines5m, klines15m);

    // Strategy checks
    const smc = settings.isSmcEnabled !== false ? (ob || fvgVal || brk || mit || stm) : false;
    const smcDesc = smc ? ['ob:OB', 'fvgVal:FVG', 'brk:Breaker', 'mit:Mitigation', 'stm:Smart Trap'].filter(x => ({ ob, fvgVal, brk, mit, stm })[x.split(':')[0]]).map(x => x.split(':')[1]).join('/') : '';

    const [fibMatched, fibDesc] = settings.isFibonacciEnabled !== false ? fibonacciRetracement(klines1h, tr) : [false, ''];
    const [sdMatched, sdDesc] = settings.isSupplyDemandEnabled !== false ? supplyDemandAnalysis(klines1h, tr) : [false, ''];
    const [liqMatched, liqDesc] = settings.isLiquidationEnabled !== false ? liquidationAnalysis(klines15m, tr) : [false, ''];
    const [gannSqMatched, gannSqDesc] = settings.isGannSquareOfNineEnabled !== false ? gannSquareOfNine(lastPrice, tr) : [false, ''];
    const [gannAngleMatched, gannAngleDesc] = settings.isGannPriceAngleEnabled !== false ? gannPriceAngle(klines1h, tr) : [false, ''];
    const [wyckoffMatched, wyckoffDesc] = settings.isWyckoffEnabled !== false ? wyckoffAnalysis(klines1h, tr) : [false, ''];
    const sweepResult = settings.isSmartLiquiditySweepEnabled !== false ? smartLiquiditySweep(klines4h, klines1h, klines15m) : { matched: false };

    // Count matched
    const stratChecks = [
      settings.isSmcEnabled !== false && smc,
      settings.isFibonacciEnabled !== false && fibMatched,
      settings.isSupplyDemandEnabled !== false && sdMatched,
      settings.isLiquidationEnabled !== false && liqMatched,
      settings.isGannSquareOfNineEnabled !== false && gannSqMatched,
      settings.isGannPriceAngleEnabled !== false && gannAngleMatched,
      settings.isWyckoffEnabled !== false && wyckoffMatched,
      settings.isSmartLiquiditySweepEnabled !== false && sweepResult.matched
    ];
    const activeStrategies = stratChecks.filter(x => x !== null).length;
    const matchedCount = stratChecks.filter(Boolean).length;

    // Smart Liquidity Sweep preset override
    if (settings.strategyPreset === 'SMART_LIQUIDITY_SWEEP' && !sweepResult.matched) return null;

    // Require at least 1 matched strategy
    if (activeStrategies > 0 && matchedCount === 0) return null;

    const prob = score(tr, fvgVal, ob, brk, mit, lp1h, lz1h, clust, klines15m.map(k => k.close), stm, vi, mtl, el3, cp, e5m, emaOk, va.prediction);
    const rrVal = buildRr(tr, fvgVal, ob, brk, mit, lp1h, lz1h, clust, prob, stm, emaOk);
    const qual = quality(prob, matchedCount);

    // Determine entry direction
    let side = tr === 'صاعد' ? 'Long' : 'Short';
    if (sweepResult.matched) side = sweepResult.isBullish ? 'Long' : 'Short';

    // Entry & TP/SL calculation
    const entry = lastPrice;
    let tp, sl;
    if (side === 'Long') {
      sl = entry - atrVal * 1.5;
      tp = entry + atrVal * 1.5 * rrVal;
    } else {
      sl = entry + atrVal * 1.5;
      tp = entry - atrVal * 1.5 * rrVal;
    }

    // Build behavior string
    const parts = [];
    if (smc) parts.push(`SMC (${smcDesc})`);
    if (fibMatched) parts.push(fibDesc);
    if (sdMatched) parts.push(sdDesc);
    if (liqMatched) parts.push(liqDesc);
    if (gannSqMatched) parts.push(gannSqDesc);
    if (gannAngleMatched) parts.push(gannAngleDesc);
    if (wyckoffMatched) parts.push(wyckoffDesc);
    if (sweepResult.matched) parts.push(sweepResult.desc);
    parts.push(emaOk ? `EMA تأكيد (${tr})` : '');
    const behavior = [
      `الاتجاه: ${tr} | اليومي: ${dt}`,
      `ATR: ${atrVal.toFixed(4)}`,
      `تحليل الحجم: ${va.description}`,
      ...parts.filter(Boolean),
      fearGreedValue !== 50 ? `الخوف/الطمع: ${fearGreedValue}` : ''
    ].filter(Boolean).join('\n');

    return {
      symbol, side, prob, rr: rrVal, quality: qual,
      entryPrice: entry, takeProfit: tp, stopLoss: sl,
      trend: tr, atr: atrVal, price: lastPrice,
      behavior, volumeAnalysis: va.description,
      newsTime
    };
  }

  return { analyze, rsi, ema, atr, isMemeCoin };
})();
