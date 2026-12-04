import { NextResponse } from 'next/server';
import { TF, getBars, validSymbol } from '../../../lib/marketData';
import { runEngine } from '../../../lib/indicators';

export const dynamic = 'force-dynamic';

const DEFAULT_LIST = ['SPY', 'QQQ', 'AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN', 'META', 'AMD', 'GOOGL'];

/* Score 0–100: how compelling the active callout is right now */
function confidence(sig, s) {
  let score = 40;
  if (sig.strong) score += 20;
  if (s.strength === 'Strong') score += 15; else if (s.strength === 'Moderate') score += 8;
  if (s.winRate != null) score += Math.round((s.winRate - 50) / 5);
  if (sig.side === 'buy' && s.rsiState === 'Overbought') score -= 10;
  if (sig.side === 'sell' && s.rsiState === 'Oversold') score -= 10;
  if (s.barsSince > 10) score -= Math.min(15, s.barsSince - 10);  // stale callout
  return Math.max(5, Math.min(95, score));
}

async function scan(symbol, tf, sensitivity) {
  const data = await getBars(symbol, tf);
  const eng = runEngine(data.bars, { sensitivity });
  const s = eng.summary;
  const sig = s.lastSignal;
  if (!sig) return { symbol, source: data.source, name: data.meta.name, price: s.price, changePct: s.changePct, callout: null };

  const status = sig.stopped ? 'stopped' : sig.tpHit >= 3 ? 'complete' : sig.tpHit > 0 ? `tp${sig.tpHit}` : sig.open ? 'active' : 'closed';
  const riskPct = (Math.abs(sig.entry - sig.stop) / sig.entry) * 100;
  return {
    symbol, source: data.source, name: data.meta.name, currency: data.meta.currency,
    price: s.price, changePct: s.changePct,
    callout: {
      side: sig.side, strong: sig.strong, time: sig.time, barsAgo: s.barsSince,
      entry: sig.entry, stop: sig.stop, tp: sig.tp, tpHit: sig.tpHit, status, riskPct,
      pnlPct: ((s.price - sig.entry) / sig.entry) * 100 * (sig.side === 'buy' ? 1 : -1),
      confidence: confidence(sig, s),
    },
    state: { regime: s.regime, strength: s.strength, adx: s.adx, rsi: s.rsi, rsiState: s.rsiState, volatility: s.volatility, winRate: s.winRate, totalSignals: s.totalSignals },
    // compact series for a sparkline
    spark: data.bars.slice(-60).map(b => b.close),
  };
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const tf = TF[searchParams.get('tf')] ? searchParams.get('tf') : '1d';
  const sensitivity = Math.min(6, Math.max(1, Number(searchParams.get('sens')) || 3));
  const symbols = (searchParams.get('symbols') || DEFAULT_LIST.join(','))
    .split(',').map(s => s.trim().toUpperCase()).filter(validSymbol);
  const list = [...new Set(symbols)].slice(0, 25);

  const results = await Promise.all(list.map(s => scan(s, tf, sensitivity).catch(e => ({ symbol: s, error: e.message }))));
  return NextResponse.json({ tf, sensitivity, generatedAt: Date.now(), results });
}
