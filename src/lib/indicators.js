/* ══════════════════════════════════════════════════════════════
   SWAMI SIGNAL ENGINE
   Pure functions over OHLCV bars: [{ time, open, high, low, close, volume }]
   Every series returned is aligned to the input bars (null = not enough data).
   ══════════════════════════════════════════════════════════════ */

export function sma(values, len) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= len) sum -= values[i - len];
    if (i >= len - 1) out[i] = sum / len;
  }
  return out;
}

export function ema(values, len) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (len + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    if (prev == null) {
      if (i < len - 1) continue;
      // seed with SMA of the first `len` values
      let s = 0;
      for (let j = i - len + 1; j <= i; j++) s += values[j];
      prev = s / len;
    } else {
      prev = v * k + prev * (1 - k);
    }
    out[i] = prev;
  }
  return out;
}

// Wilder's RMA
export function rma(values, len) {
  const out = new Array(values.length).fill(null);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) continue;
    if (prev == null) {
      let s = 0;
      for (let j = i - len + 1; j <= i; j++) s += values[j];
      prev = s / len;
    } else {
      prev = (prev * (len - 1) + values[i]) / len;
    }
    out[i] = prev;
  }
  return out;
}

export function trueRange(bars) {
  return bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const pc = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  });
}

export function atr(bars, len = 14) {
  return rma(trueRange(bars), len);
}

export function rsi(closes, len = 14) {
  const gains = [0], losses = [0];
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gains.push(Math.max(d, 0));
    losses.push(Math.max(-d, 0));
  }
  const ag = rma(gains, len), al = rma(losses, len);
  return closes.map((_, i) => {
    if (ag[i] == null || i < len) return null;
    if (al[i] === 0) return 100;
    return 100 - 100 / (1 + ag[i] / al[i]);
  });
}

// ADX — trend strength (0–100)
export function adx(bars, len = 14) {
  const n = bars.length;
  const plusDM = new Array(n).fill(0), minusDM = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    plusDM[i] = up > dn && up > 0 ? up : 0;
    minusDM[i] = dn > up && dn > 0 ? dn : 0;
  }
  const tr = rma(trueRange(bars), len);
  const pdm = rma(plusDM, len), mdm = rma(minusDM, len);
  const dx = new Array(n).fill(0);
  const pdi = new Array(n).fill(null), mdi = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (tr[i] == null || tr[i] === 0) continue;
    pdi[i] = (100 * pdm[i]) / tr[i];
    mdi[i] = (100 * mdm[i]) / tr[i];
    const s = pdi[i] + mdi[i];
    dx[i] = s === 0 ? 0 : (100 * Math.abs(pdi[i] - mdi[i])) / s;
  }
  const firstValid = tr.findIndex(v => v != null);
  const adxRaw = rma(dx.slice(Math.max(firstValid, 0)), len);
  const out = new Array(n).fill(null);
  adxRaw.forEach((v, j) => { out[j + Math.max(firstValid, 0)] = v; });
  return { adx: out, plusDI: pdi, minusDI: mdi };
}

/* ATR trailing stop (SuperTrend). dir: 1 bullish, -1 bearish */
export function supertrend(bars, len = 10, mult = 3) {
  const a = atr(bars, len);
  const n = bars.length;
  const line = new Array(n).fill(null), dir = new Array(n).fill(0);
  let upper = null, lower = null, d = 1;
  for (let i = 0; i < n; i++) {
    if (a[i] == null) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    let up = hl2 - mult * a[i];   // support (bull stop)
    let dn = hl2 + mult * a[i];   // resistance (bear stop)
    const pc = i > 0 ? bars[i - 1].close : bars[i].close;
    if (lower != null && pc > lower) up = Math.max(up, lower);
    if (upper != null && pc < upper) dn = Math.min(dn, upper);
    if (upper != null && lower != null) {
      if (d === -1 && bars[i].close > upper) d = 1;
      else if (d === 1 && bars[i].close < lower) d = -1;
    }
    lower = up; upper = dn;
    dir[i] = d;
    line[i] = d === 1 ? up : dn;
  }
  return { line, dir, atr: a };
}

/* Pivot highs / lows → clustered support & resistance zones */
export function srZones(bars, { left = 8, right = 8, maxZones = 3, atrSeries } = {}) {
  const pivots = [];
  for (let i = left; i < bars.length - right; i++) {
    let isH = true, isL = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (bars[j].high >= bars[i].high) isH = false;
      if (bars[j].low <= bars[i].low) isL = false;
    }
    if (isH) pivots.push({ i, price: bars[i].high, kind: "high" });
    if (isL) pivots.push({ i, price: bars[i].low, kind: "low" });
  }
  const last = bars[bars.length - 1];
  const a = atrSeries?.[bars.length - 1] ?? (last.high - last.low);
  const tol = a * 0.6;

  // cluster from most recent backwards so zones anchor on recent structure
  const clusters = [];
  for (const p of [...pivots].reverse()) {
    const c = clusters.find(c => Math.abs(c.price - p.price) <= tol);
    if (c) {
      c.touches++;
      c.start = Math.min(c.start, p.i);
      c.price = (c.price * (c.touches - 1) + p.price) / c.touches;
    } else {
      clusters.push({ price: p.price, touches: 1, start: p.i });
    }
  }
  const px = last.close;
  const half = a * 0.25;
  const toZone = (c, kind) => ({
    kind, touches: c.touches,
    top: c.price + half, bottom: c.price - half, mid: c.price,
    startTime: bars[c.start].time,
  });
  const res = clusters.filter(c => c.price > px).sort((x, y) => x.price - y.price).slice(0, maxZones).map(c => toZone(c, "resistance"));
  const sup = clusters.filter(c => c.price <= px).sort((x, y) => y.price - x.price).slice(0, maxZones).map(c => toZone(c, "support"));
  return [...res, ...sup];
}

/* ══ Main engine ═══════════════════════════════════════════════ */
export const DEFAULTS = {
  sensitivity: 3,     // SuperTrend ATR multiplier (lower = more signals)
  atrLen: 10,
  fastLen: 21,
  slowLen: 55,
  trendLen: 200,
  rsiLen: 14,
  riskMult: 1,        // SL buffer in ATR beyond the trailing stop
};

export function runEngine(bars, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const n = bars.length;
  const closes = bars.map(b => b.close);
  const st = supertrend(bars, o.atrLen, o.sensitivity);
  const fast = ema(closes, o.fastLen);
  const slow = ema(closes, o.slowLen);
  const trend = ema(closes, o.trendLen);
  const r = rsi(closes, o.rsiLen);
  const { adx: adxS } = adx(bars, 14);
  const a14 = atr(bars, 14);

  // regime per bar: 1 bull, -1 bear, 0 mixed
  const regime = bars.map((_, i) => {
    if (fast[i] == null || slow[i] == null) return 0;
    const cloud = fast[i] > slow[i] ? 1 : -1;
    return cloud === st.dir[i] ? cloud : 0;
  });

  // signals on trailing-stop flips
  const signals = [];
  for (let i = 1; i < n; i++) {
    if (!st.dir[i] || !st.dir[i - 1] || st.dir[i] === st.dir[i - 1]) continue;
    if (st.atr[i] == null) continue;
    const side = st.dir[i] === 1 ? "buy" : "sell";
    const withCloud = fast[i] != null && slow[i] != null && (side === "buy" ? fast[i] > slow[i] : fast[i] < slow[i]);
    const withTrend = trend[i] != null && (side === "buy" ? closes[i] > trend[i] : closes[i] < trend[i]);
    const strong = withCloud && withTrend;
    const entry = closes[i];
    const stop = side === "buy"
      ? Math.min(st.line[i], bars[i].low) - o.riskMult * 0.25 * st.atr[i]
      : Math.max(st.line[i], bars[i].high) + o.riskMult * 0.25 * st.atr[i];
    const risk = Math.abs(entry - stop);
    const s = side === "buy" ? 1 : -1;
    signals.push({
      i, time: bars[i].time, side, strong, entry, stop,
      tp: [entry + s * risk, entry + s * risk * 2, entry + s * risk * 3],
    });
  }

  // outcome of each signal: which TP got hit before the stop (or the next signal)
  signals.forEach((sig, k) => {
    const end = k + 1 < signals.length ? signals[k + 1].i : n;
    let hit = 0, stopped = false;
    for (let j = sig.i + 1; j < end; j++) {
      const b = bars[j];
      if (sig.side === "buy") {
        if (b.low <= sig.stop) { stopped = true; break; }
        while (hit < 3 && b.high >= sig.tp[hit]) hit++;
      } else {
        if (b.high >= sig.stop) { stopped = true; break; }
        while (hit < 3 && b.low <= sig.tp[hit]) hit++;
      }
      if (hit === 3) break;
    }
    sig.tpHit = hit;
    sig.stopped = stopped && hit === 0;
    sig.open = end === n && !stopped && hit < 3;
  });

  const zones = srZones(bars, { atrSeries: a14 });

  // dashboard summary
  const L = n - 1;
  const last = bars[L];
  const prev = bars[L - 1] || last;
  const closed = signals.filter(s => !s.open);
  const wins = closed.filter(s => s.tpHit >= 1).length;
  const adxV = adxS[L] ?? 0;
  const atrPct = a14[L] != null ? (a14[L] / last.close) * 100 : 0;
  // volatility vs its own recent history
  const atrPctHist = a14.slice(-100).filter(v => v != null);
  const avgAtr = atrPctHist.length ? atrPctHist.reduce((x, y) => x + y, 0) / atrPctHist.length : a14[L];
  const volRatio = a14[L] && avgAtr ? a14[L] / avgAtr : 1;

  const summary = {
    price: last.close,
    change: last.close - prev.close,
    changePct: prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0,
    regime: regime[L],
    stDir: st.dir[L],
    adx: adxV,
    strength: adxV >= 35 ? "Strong" : adxV >= 20 ? "Moderate" : "Weak",
    rsi: r[L],
    rsiState: r[L] == null ? "—" : r[L] >= 70 ? "Overbought" : r[L] <= 30 ? "Oversold" : "Neutral",
    atrPct,
    volatility: volRatio >= 1.3 ? "High" : volRatio <= 0.75 ? "Low" : "Normal",
    lastSignal: signals[signals.length - 1] || null,
    barsSince: signals.length ? L - signals[signals.length - 1].i : null,
    totalSignals: closed.length,
    winRate: closed.length ? (wins / closed.length) * 100 : null,
    avgTpHit: closed.length ? closed.reduce((x, s) => x + s.tpHit, 0) / closed.length : null,
    aboveTrend: trend[L] != null ? last.close > trend[L] : null,
  };

  return { st, fast, slow, trend, rsi: r, adx: adxS, atr: a14, regime, signals, zones, summary };
}

/* Aggregate bars into larger buckets (e.g. 1h → 4h) */
export function aggregate(bars, seconds) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const bucket = Math.floor(b.time / seconds) * seconds;
    if (!cur || cur.time !== bucket) {
      cur && out.push(cur);
      cur = { time: bucket, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 };
    } else {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume || 0;
    }
  }
  cur && out.push(cur);
  return out;
}
