import { NextResponse } from 'next/server';
import { TF, getBars, validSymbol } from '../../../lib/marketData';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const symbol = (searchParams.get('symbol') || 'BTC-USD').trim().toUpperCase().slice(0, 20);
  const tf = TF[searchParams.get('tf')] ? searchParams.get('tf') : '1h';
  if (!validSymbol(symbol)) return NextResponse.json({ error: 'Invalid symbol' }, { status: 400 });
  return NextResponse.json({ symbol, tf, ...(await getBars(symbol, tf)) });
}
