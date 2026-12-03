import { NextResponse } from 'next/server';
import { aggregate } from '../../../lib/indicators';

export const dynamic = 'force-dynamic';

// timeframe → Yahoo interval/range (+ optional local aggregation)
const TF = {
  '15m': { interval: '15m', range: '30d', step: 900 },
  '1h': { interval: '60m', range: '90d', step: 3600 },
  '4h': { interval: '60m', range: '360d', step: 14400, agg: 14400 },
  '1d': { interval: '1d', range: '3y', step: 86400 },
  '1w': { interval: '1wk', range: '15y', step: 604800 },
};

const MAX_BARS = 700;

async function fromYahoo(symbol, tf) {
  const cfg = TF[tf];
  const qs = `interval=${cfg.interval}&range=${cfg.range}&includePrePost=false`;
  let lastErr;
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SwamiMarkets/1.0)', Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(`Yahoo ${r.status}`);
      const j = await r.json();
      const res = j?.chart?.result?.[0];
      if (!res?.timestamp) throw new Error(j?.chart?.error?.description || 'No data for symbol');
      const q = res.indicators.quote[0];
      let bars = [];
      res.timestamp.forEach((t, i) => {
        const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
        if ([o, h, l, c].some(v => v == null || Number.isNaN(v))) return;
        bars.push({ time: t, open: o, high: h, low: l, close: c, volume: q.volume?.[i] || 0 });
      });
      if (cfg.agg) bars = aggregate(bars, cfg.agg);
      // de-dupe / sort (Yahoo sometimes repeats the live bar)
      const seen = new Map();
      bars.forEach(b => seen.set(b.time, b));
      bars = [...seen.values()].sort((a, b) => a.time - b.time);
      return {
        bars: bars.slice(-MAX_BARS),
        meta: { name: res.meta?.shortName || res.meta?.longName || symbol, currency: res.meta?.currency || '', exchange: res.meta?.exchangeName || '' },
      };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

/* Deterministic synthetic market (used when the live feed is unreachable) */
function demoBars(symbol, tf) {
  const step = TF[tf].step;
  let seed = [...(symbol + tf)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const base = symbol.includes('BTC') ? 60000 : symbol.includes('ETH') ? 3000 : symbol.includes('=X') ? 1.1 : 150;
  const n = 500;
  const end = Math.floor(Date.now() / 1000 / step) * step;
  let price = base, drift = 0;
  const bars = [];
  for (let i = 0; i < n; i++) {
    if (i % 60 === 0) drift = (rand() - 0.5) * 0.004;           // regime shifts
    const vol = 0.008 + 0.006 * Math.abs(Math.sin(i / 40));
    const open = price;
    const close = open * (1 + drift + gauss() * vol);
    const high = Math.max(open, close) * (1 + Math.abs(gauss()) * vol * 0.5);
    const low = Math.min(open, close) * (1 - Math.abs(gauss()) * vol * 0.5);
    bars.push({ time: end - (n - 1 - i) * step, open, high, low, close, volume: Math.round(1e5 * (0.5 + rand()) * (1 + Math.abs(close - open) / open * 80)) });
    price = close;
  }
  return bars;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get('symbol') || 'BTC-USD').trim().toUpperCase().slice(0, 20);
  const tf = TF[searchParams.get('tf')] ? searchParams.get('tf') : '1h';

  if (!/^[A-Z0-9.^=\-]+$/.test(symbol)) {
    return NextResponse.json({ error: 'Invalid symbol' }, { status: 400 });
  }

  try {
    const { bars, meta } = await fromYahoo(symbol, tf);
    if (bars.length < 60) throw new Error('Not enough history for this symbol/timeframe');
    return NextResponse.json({ symbol, tf, source: 'live', meta, bars });
  } catch (e) {
    return NextResponse.json({
      symbol, tf, source: 'demo',
      warning: `Live feed unavailable (${e.message}). Showing simulated data.`,
      meta: { name: symbol, currency: '', exchange: 'DEMO' },
      bars: demoBars(symbol, tf),
    });
  }
}
