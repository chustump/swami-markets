"use client";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  createChart, CandlestickSeries, LineSeries, HistogramSeries,
  createSeriesMarkers, CrosshairMode, LineStyle,
} from "lightweight-charts";
import { runEngine } from "../lib/indicators";

/* ══════════════════════════════════════════════════════════════
   SWAMI CHARTS — candlesticks + the Swami Signal Engine
   ══════════════════════════════════════════════════════════════ */

const C = {
  bg: "#060710", sf: "#0c0e16", card: "#11131c", hover: "#191c28", border: "#1b1f30",
  text: "#e6e8f0", soft: "#a2a6bc", muted: "#636882", dim: "#3c3f54",
  bull: "#00e5b0", bear: "#ff5274", mixed: "#a66dff", blue: "#5890ff",
  yellow: "#ffc84a", orange: "#ff8c42", gold: "#FFD700",
};

const PRESETS = [
  { g: "Crypto", s: ["BTC-USD", "ETH-USD", "SOL-USD"] },
  { g: "Stocks", s: ["SPY", "QQQ", "AAPL", "NVDA", "TSLA"] },
  { g: "Futures", s: ["ES=F", "NQ=F", "GC=F", "CL=F"] },
  { g: "Forex", s: ["EURUSD=X", "GBPUSD=X", "JPY=X"] },
];
const TFS = [{ k: "15m", l: "15m" }, { k: "1h", l: "1H" }, { k: "4h", l: "4H" }, { k: "1d", l: "1D" }, { k: "1w", l: "1W" }];
const LAYERS = [
  { k: "signals", l: "Signals" },
  { k: "cloud", l: "Trend Cloud" },
  { k: "trail", l: "Trailing Stop" },
  { k: "zones", l: "S/R Zones" },
  { k: "tpsl", l: "TP / SL" },
  { k: "paint", l: "Trend Candles" },
  { k: "trend", l: "200 EMA" },
  { k: "volume", l: "Volume" },
];

const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, "0");
const precisionFor = p => (p >= 1000 ? 2 : p >= 10 ? 2 : p >= 1 ? 4 : 5);
const fmt = (v, p) => (v == null || Number.isNaN(v) ? "—" : v.toLocaleString(undefined, { minimumFractionDigits: p, maximumFractionDigits: p }));

/* ── Canvas overlay: trend cloud fill, S/R zones, TP/SL boxes ── */
class SwamiOverlay {
  constructor() { this.cloud = []; this.zones = []; this.box = null; this._chart = null; this._series = null; this._req = null; }
  attached({ chart, series, requestUpdate }) { this._chart = chart; this._series = series; this._req = requestUpdate; }
  detached() { this._chart = this._series = this._req = null; }
  set(data) { Object.assign(this, data); this._req && this._req(); }
  updateAllViews() {}
  paneViews() {
    const self = this;
    return [{
      zOrder: () => "bottom",
      renderer: () => ({
        draw(target) {
          if (!self._chart || !self._series) return;
          const ts = self._chart.timeScale(), s = self._series;
          target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
            const X = t => { const x = ts.timeToCoordinate(t); return x == null ? null : x * hr; };
            const Y = p => { const y = s.priceToCoordinate(p); return y == null ? null : y * vr; };

            // trend cloud between fast & slow EMA
            for (let i = 1; i < self.cloud.length; i++) {
              const a = self.cloud[i - 1], b = self.cloud[i];
              const x1 = X(a.time), x2 = X(b.time);
              if (x1 == null || x2 == null || x2 < 0 || x1 > bitmapSize.width) continue;
              const ya1 = Y(a.fast), yb1 = Y(a.slow), ya2 = Y(b.fast), yb2 = Y(b.slow);
              if ([ya1, yb1, ya2, yb2].some(v => v == null)) continue;
              ctx.fillStyle = b.fast >= b.slow ? alpha(C.bull, 0.13) : alpha(C.bear, 0.13);
              ctx.beginPath();
              ctx.moveTo(x1, ya1); ctx.lineTo(x2, ya2); ctx.lineTo(x2, yb2); ctx.lineTo(x1, yb1);
              ctx.closePath(); ctx.fill();
            }

            // support / resistance zones
            ctx.font = `${Math.round(10 * vr)}px 'JetBrains Mono', monospace`;
            for (const z of self.zones) {
              const x1 = Math.max(X(z.startTime) ?? 0, 0);
              const yt = Y(z.top), yb = Y(z.bottom);
              if (yt == null || yb == null) continue;
              const col = z.kind === "resistance" ? C.bear : C.bull;
              ctx.fillStyle = alpha(col, 0.10);
              ctx.fillRect(x1, yt, bitmapSize.width - x1, yb - yt);
              ctx.fillStyle = alpha(col, 0.55);
              ctx.fillRect(x1, yt, bitmapSize.width - x1, Math.max(1, hr));
              ctx.fillRect(x1, yb, bitmapSize.width - x1, Math.max(1, hr));
              ctx.fillStyle = alpha(col, 0.9);
              ctx.fillText(`${z.kind === "resistance" ? "R" : "S"} ×${z.touches}`, x1 + 6 * hr, yt - 3 * vr);
            }

            // TP / SL boxes for the active signal
            const bx = self.box;
            if (bx) {
              const x1 = X(bx.time);
              if (x1 != null) {
                const w = bitmapSize.width - x1;
                const ye = Y(bx.entry), ys = Y(bx.stop), yt = Y(bx.tp[2]);
                if (ye != null && ys != null && yt != null) {
                  ctx.fillStyle = alpha(C.bull, 0.08);
                  ctx.fillRect(x1, Math.min(ye, yt), w, Math.abs(yt - ye));
                  ctx.fillStyle = alpha(C.bear, 0.10);
                  ctx.fillRect(x1, Math.min(ye, ys), w, Math.abs(ys - ye));
                }
              }
            }
          });
        },
      }),
    }];
  }
}

/* ══ Component ══════════════════════════════════════════════════ */
export default function SwamiChart({ mobile = false }) {
  const [symbol, setSymbol] = useState("BTC-USD");
  const [input, setInput] = useState("BTC-USD");
  const [tf, setTf] = useState("1h");
  const [sens, setSens] = useState(3);
  const [layers, setLayers] = useState({ signals: true, cloud: true, trail: true, zones: true, tpsl: true, paint: true, trend: false, volume: true });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [legend, setLegend] = useState(null);

  const boxRef = useRef(null);
  const api = useRef({});

  /* ── fetch candles ── */
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const r = await fetch(`/api/candles?symbol=${encodeURIComponent(symbol)}&tf=${tf}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load");
      setData(j); setErr("");
    } catch (e) { setErr(e.message); }
    if (!quiet) setLoading(false);
  }, [symbol, tf]);

  useEffect(() => { load(); const id = setInterval(() => load(true), 60000); return () => clearInterval(id); }, [load]);

  const eng = useMemo(() => (data?.bars?.length ? runEngine(data.bars, { sensitivity: sens }) : null), [data, sens]);
  const prec = data?.bars?.length ? precisionFor(data.bars[data.bars.length - 1].close) : 2;

  /* ── build chart once ── */
  useEffect(() => {
    const el = boxRef.current;
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { color: C.card }, textColor: C.muted, fontFamily: "'JetBrains Mono', monospace", fontSize: 11, panes: { separatorColor: C.border, separatorHoverColor: C.hover } },
      grid: { vertLines: { color: alpha(C.border, 0.6) }, horzLines: { color: alpha(C.border, 0.6) } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: C.dim, labelBackgroundColor: C.hover }, horzLine: { color: C.dim, labelBackgroundColor: C.hover } },
      rightPriceScale: { borderColor: C.border },
      timeScale: { borderColor: C.border, timeVisible: true, secondsVisible: false, rightOffset: 8 },
      localization: { timeFormatter: t => new Date(t * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) },
    });

    const volume = chart.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: C.bull, downColor: C.bear, borderUpColor: C.bull, borderDownColor: C.bear, wickUpColor: C.bull, wickDownColor: C.bear,
    });
    const line = (o, pane = 0) => chart.addSeries(LineSeries, { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, ...o }, pane);
    const fast = line({ lineWidth: 1, color: alpha(C.bull, 0.7) });
    const slow = line({ lineWidth: 1, color: alpha(C.bear, 0.7) });
    const trend = line({ lineWidth: 2, color: C.yellow, lineStyle: LineStyle.Solid });
    const trail = line({ lineWidth: 2, lineType: 1 });

    // oscillator pane: momentum histogram + RSI
    const mom = chart.addSeries(HistogramSeries, { priceScaleId: "mom", lastValueVisible: false, priceLineVisible: false }, 1);
    chart.priceScale("mom", 1).applyOptions({ visible: false, scaleMargins: { top: 0.1, bottom: 0.1 } });
    const rsiS = line({ lineWidth: 2, color: C.blue, lastValueVisible: true, priceFormat: { type: "price", precision: 1, minMove: 0.1 } }, 1);
    [70, 50, 30].forEach(v => rsiS.createPriceLine({ price: v, color: v === 50 ? C.dim : alpha(v === 70 ? C.bear : C.bull, 0.6), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false }));
    chart.panes()[1]?.setStretchFactor(0.28);

    const overlay = new SwamiOverlay();
    candles.attachPrimitive(overlay);
    const markers = createSeriesMarkers(candles, []);

    chart.subscribeCrosshairMove(p => {
      const b = p?.seriesData?.get(candles);
      setLegend(b ? { ...b, rsi: p.seriesData.get(rsiS)?.value } : null);
    });

    api.current = { chart, candles, volume, fast, slow, trend, trail, mom, rsiS, overlay, markers, priceLines: [], key: null };
    return () => { chart.remove(); api.current = {}; };
  }, []);

  /* ── push data into the chart ── */
  useEffect(() => {
    const a = api.current;
    if (!a.chart || !eng || !data) return;
    const bars = data.bars;
    const regimeCol = r => (r === 1 ? C.bull : r === -1 ? C.bear : C.mixed);

    a.candles.applyOptions({ priceFormat: { type: "price", precision: prec, minMove: Math.pow(10, -prec) } });
    a.candles.setData(bars.map((b, i) => layers.paint
      ? { ...b, color: regimeCol(eng.regime[i]), borderColor: regimeCol(eng.regime[i]), wickColor: regimeCol(eng.regime[i]) }
      : b));

    a.volume.setData(layers.volume ? bars.map(b => ({ time: b.time, value: b.volume, color: alpha(b.close >= b.open ? C.bull : C.bear, 0.25) })) : []);

    const ser = (arr, colorFn) => bars.map((b, i) => (arr[i] == null ? { time: b.time } : { time: b.time, value: arr[i], ...(colorFn ? { color: colorFn(i) } : {}) }));
    a.fast.setData(layers.cloud ? ser(eng.fast) : []);
    a.slow.setData(layers.cloud ? ser(eng.slow) : []);
    a.trend.setData(layers.trend ? ser(eng.trend) : []);
    a.trail.setData(layers.trail ? ser(eng.st.line, i => (eng.st.dir[i] === 1 ? alpha(C.bull, 0.85) : alpha(C.bear, 0.85))) : []);

    // momentum = EMA spread normalised by ATR
    a.mom.setData(bars.map((b, i) => {
      if (eng.fast[i] == null || eng.slow[i] == null || !eng.atr[i]) return { time: b.time };
      const v = (eng.fast[i] - eng.slow[i]) / eng.atr[i];
      const prev = i > 0 && eng.fast[i - 1] != null && eng.atr[i - 1] ? (eng.fast[i - 1] - eng.slow[i - 1]) / eng.atr[i - 1] : v;
      const rising = Math.abs(v) >= Math.abs(prev);
      return { time: b.time, value: v, color: alpha(v >= 0 ? C.bull : C.bear, rising ? 0.55 : 0.25) };
    }));
    a.rsiS.setData(ser(eng.rsi));

    a.markers.setMarkers(layers.signals ? eng.signals.map(s => ({
      time: s.time,
      position: s.side === "buy" ? "belowBar" : "aboveBar",
      shape: s.side === "buy" ? "arrowUp" : "arrowDown",
      color: s.side === "buy" ? C.bull : C.bear,
      text: (s.side === "buy" ? "BUY" : "SELL") + (s.strong ? "+" : ""),
      size: s.strong ? 2 : 1,
    })) : []);

    const last = eng.summary.lastSignal;
    a.overlay.set({
      cloud: layers.cloud ? bars.map((b, i) => ({ time: b.time, fast: eng.fast[i], slow: eng.slow[i] })).filter(p => p.fast != null && p.slow != null) : [],
      zones: layers.zones ? eng.zones : [],
      box: layers.tpsl && last && last.open ? last : null,
    });

    a.priceLines.forEach(pl => a.candles.removePriceLine(pl));
    a.priceLines = [];
    if (layers.tpsl && last && last.open) {
      const mk = (price, color, title, style = LineStyle.Dashed) => a.priceLines.push(a.candles.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: style, axisLabelVisible: true }));
      mk(last.entry, C.soft, "ENTRY", LineStyle.Solid);
      mk(last.stop, C.bear, "SL");
      last.tp.forEach((p, k) => mk(p, k < last.tpHit ? alpha(C.bull, 0.45) : C.bull, `TP${k + 1}${k < last.tpHit ? " ✓" : ""}`));
    }

    // reset zoom only when the instrument / timeframe changes
    const key = `${data.symbol}|${data.tf}`;
    if (a.key !== key) {
      a.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - (mobile ? 90 : 160)), to: bars.length + 6 });
      a.key = key;
    }
  }, [eng, data, layers, prec, mobile]);

  const submit = e => { e.preventDefault(); const s = input.trim().toUpperCase(); if (s) setSymbol(s); };
  const pick = s => { setInput(s); setSymbol(s); };
  const S = eng?.summary;

  /* ── UI ── */
  const chip = (active, color = C.orange) => ({
    background: active ? alpha(color, 0.14) : "transparent", border: `1px solid ${active ? alpha(color, 0.5) : C.border}`,
    color: active ? C.text : C.muted, borderRadius: 7, padding: "4px 9px", fontSize: 11, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
  });

  return (
    <div style={{ padding: mobile ? "0 16px" : 0 }}>
      {/* Header row */}
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: C.orange, letterSpacing: 1.2 }}>📈 SWAMI CHARTS</div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: mobile ? 20 : 24, fontWeight: 800 }}>{data?.symbol || symbol}</span>
            {data?.meta?.name && data.meta.name !== data.symbol && <span style={{ fontSize: 12, color: C.muted }}>{data.meta.name}</span>}
            {S && <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: mobile ? 16 : 18, fontWeight: 700 }}>{fmt(S.price, prec)}</span>}
            {S && <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 700, color: S.change >= 0 ? C.bull : C.bear }}>{S.change >= 0 ? "+" : ""}{fmt(S.changePct, 2)}%</span>}
            {data?.source === "demo" && <span title={data.warning} style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.8, color: C.yellow, background: alpha(C.yellow, 0.12), padding: "2px 6px", borderRadius: 4 }}>DEMO DATA</span>}
            {data?.source === "live" && <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.8, color: C.bull, background: alpha(C.bull, 0.12), padding: "2px 6px", borderRadius: 4 }}>● LIVE</span>}
          </div>
        </div>
        <form onSubmit={submit} style={{ display: "flex", gap: 6 }}>
          <input value={input} onChange={e => setInput(e.target.value)} placeholder="Symbol (e.g. AAPL, BTC-USD, ES=F)" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 10px", color: C.text, fontSize: 12, width: mobile ? 170 : 220, outline: "none", fontFamily: "'JetBrains Mono',monospace" }} />
          <button type="submit" style={{ background: `linear-gradient(135deg, ${C.orange}, ${C.mixed})`, border: "none", borderRadius: 8, padding: "7px 14px", color: "#fff", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Load</button>
        </form>
      </div>

      {/* Presets + timeframe */}
      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4, marginBottom: 8 }}>
        {PRESETS.flatMap(g => g.s).map(s => <button key={s} onClick={() => pick(s)} style={chip(symbol === s, C.blue)}>{s}</button>)}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ display: "flex", gap: 3, background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: 3 }}>
          {TFS.map(t => <button key={t.k} onClick={() => setTf(t.k)} style={{ background: tf === t.k ? C.hover : "transparent", border: "none", borderRadius: 6, padding: "4px 10px", color: tf === t.k ? C.text : C.muted, fontSize: 11, fontWeight: 700, cursor: "pointer" }}>{t.l}</button>)}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: C.muted, background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: "5px 10px" }}>
          Sensitivity
          <input type="range" min={1} max={6} step={0.5} value={sens} onChange={e => setSens(+e.target.value)} style={{ accentColor: C.orange, width: 90 }} />
          <span style={{ fontFamily: "'JetBrains Mono',monospace", color: C.text, minWidth: 24 }}>{sens.toFixed(1)}</span>
          <span style={{ fontSize: 10, color: C.dim }}>{sens <= 2 ? "scalp" : sens <= 3.5 ? "swing" : "position"}</span>
        </label>
        <button onClick={() => load()} style={chip(false)}>{loading ? "Loading…" : "↻ Refresh"}</button>
        <a href={`/callouts?s=${encodeURIComponent(symbol)}&tf=${tf === "15m" ? "1h" : tf}`} style={{ ...chip(false, C.blue), textDecoration: "none" }}>📣 View as callout on TradingView</a>
      </div>
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", marginBottom: 12 }}>
        {LAYERS.map(l => <button key={l.k} onClick={() => setLayers(x => ({ ...x, [l.k]: !x[l.k] }))} style={chip(layers[l.k], C.mixed)}>{layers[l.k] ? "◉" : "○"} {l.l}</button>)}
      </div>

      {err && <div style={{ background: alpha(C.bear, 0.1), border: `1px solid ${alpha(C.bear, 0.4)}`, color: C.bear, borderRadius: 10, padding: "8px 12px", fontSize: 12, marginBottom: 10 }}>⚠️ {err}</div>}

      <div style={{ display: "flex", flexDirection: mobile ? "column" : "row", gap: 12, alignItems: "stretch" }}>
        {/* Chart */}
        <div style={{ flex: 1, minWidth: 0, position: "relative", background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden" }}>
          <div style={{ position: "absolute", top: 8, left: 10, zIndex: 5, pointerEvents: "none", fontFamily: "'JetBrains Mono',monospace", fontSize: 11, color: C.soft, display: "flex", gap: 10, flexWrap: "wrap" }}>
            {legend ? <>
              <span>O <b style={{ color: C.text }}>{fmt(legend.open, prec)}</b></span>
              <span>H <b style={{ color: C.text }}>{fmt(legend.high, prec)}</b></span>
              <span>L <b style={{ color: C.text }}>{fmt(legend.low, prec)}</b></span>
              <span>C <b style={{ color: legend.close >= legend.open ? C.bull : C.bear }}>{fmt(legend.close, prec)}</b></span>
              {legend.rsi != null && <span>RSI <b style={{ color: C.blue }}>{legend.rsi.toFixed(1)}</b></span>}
            </> : <span style={{ color: C.dim }}>{TFS.find(t => t.k === tf)?.l} · Swami Signal Engine · sens {sens.toFixed(1)}</span>}
          </div>
          <div ref={boxRef} style={{ width: "100%", height: mobile ? 460 : 600 }} />
          {loading && !data && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: 13 }}>🔮 Reading the charts…</div>}
        </div>

        {/* Dashboard */}
        <div style={{ width: mobile ? "auto" : 270, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <Panel title="MARKET STATE">
            <Row k="Trend" v={!S ? "—" : S.regime === 1 ? "Bullish" : S.regime === -1 ? "Bearish" : "Mixed"} c={!S ? C.muted : S.regime === 1 ? C.bull : S.regime === -1 ? C.bear : C.mixed} />
            <Row k="Strength (ADX)" v={S ? `${S.strength} · ${S.adx.toFixed(0)}` : "—"} c={S?.strength === "Strong" ? C.gold : S?.strength === "Moderate" ? C.text : C.muted} />
            <Row k="Volatility" v={S ? `${S.volatility} · ${S.atrPct.toFixed(2)}%` : "—"} c={S?.volatility === "High" ? C.orange : C.text} />
            <Row k="RSI" v={S?.rsi != null ? `${S.rsiState} · ${S.rsi.toFixed(0)}` : "—"} c={S?.rsiState === "Overbought" ? C.bear : S?.rsiState === "Oversold" ? C.bull : C.text} />
            <Row k="vs 200 EMA" v={S?.aboveTrend == null ? "—" : S.aboveTrend ? "Above" : "Below"} c={S?.aboveTrend ? C.bull : S?.aboveTrend === false ? C.bear : C.muted} />
          </Panel>

          <Panel title="ACTIVE SIGNAL">
            {S?.lastSignal ? <>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: 18, fontWeight: 800, color: S.lastSignal.side === "buy" ? C.bull : C.bear }}>{S.lastSignal.side === "buy" ? "▲ BUY" : "▼ SELL"}{S.lastSignal.strong ? "+" : ""}</span>
                <span style={{ fontSize: 10, color: C.muted }}>{S.barsSince} bar{S.barsSince === 1 ? "" : "s"} ago</span>
              </div>
              <Row k="Entry" v={fmt(S.lastSignal.entry, prec)} />
              <Row k="Stop loss" v={fmt(S.lastSignal.stop, prec)} c={C.bear} />
              {S.lastSignal.tp.map((p, k) => <Row key={k} k={`TP${k + 1} (${k + 1}R)`} v={`${fmt(p, prec)}${k < S.lastSignal.tpHit ? " ✓" : ""}`} c={C.bull} />)}
              <div style={{ fontSize: 10, color: C.dim, marginTop: 6 }}>
                {S.lastSignal.strong ? "Strong: aligned with trend cloud and 200 EMA." : "Standard: counter to the larger trend, so size accordingly."}
                {!S.lastSignal.open && " Signal closed."}
              </div>
            </> : <div style={{ fontSize: 12, color: C.muted }}>No signals yet.</div>}
          </Panel>

          <Panel title="SIGNAL HISTORY (THIS CHART)">
            <Row k="Closed signals" v={S?.totalSignals ?? "—"} />
            <Row k="Reached TP1" v={S?.winRate != null ? `${S.winRate.toFixed(0)}%` : "—"} c={S?.winRate >= 50 ? C.bull : C.yellow} />
            <Row k="Avg targets hit" v={S?.avgTpHit != null ? `${S.avgTpHit.toFixed(2)} / 3` : "—"} />
            <div style={{ fontSize: 10, color: C.dim, marginTop: 6, lineHeight: 1.4 }}>Measured on the bars loaded. Past behaviour is not a guarantee. Educational tool, not financial advice.</div>
          </Panel>
        </div>
      </div>

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 10, color: C.muted, marginTop: 10 }}>
        <span><b style={{ color: C.bull }}>▲ BUY</b> / <b style={{ color: C.bear }}>▼ SELL</b>: ATR trailing-stop flip</span>
        <span><b style={{ color: C.text }}>+</b>: confirmed by trend cloud and 200 EMA</span>
        <span><b style={{ color: C.mixed }}>■</b> purple candles: trend and cloud disagree (chop)</span>
        <span>Lower pane: momentum histogram + RSI</span>
      </div>
    </div>
  );
}

function Panel({ title, children }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: "12px 14px" }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: C.muted, letterSpacing: 1, marginBottom: 8 }}>{title}</div>
      {children}
    </div>
  );
}
function Row({ k, v, c = C.text }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "3px 0", fontSize: 12 }}>
      <span style={{ color: C.muted }}>{k}</span>
      <span style={{ color: c, fontWeight: 700, fontFamily: "'JetBrains Mono',monospace" }}>{v}</span>
    </div>
  );
}
