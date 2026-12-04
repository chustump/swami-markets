"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import TradingViewWidget, { toTVSymbol, TV_INTERVAL } from "../../components/TradingViewWidget";

/* ══════════════════════════════════════════════════════════════
   SWAMI CALLOUTS — stock callouts displayed on TradingView charts
   ══════════════════════════════════════════════════════════════ */

const C = {
  bg: "#060710", sf: "#0c0e16", card: "#11131c", hover: "#191c28", border: "#1b1f30",
  text: "#e6e8f0", soft: "#a2a6bc", muted: "#636882", dim: "#3c3f54",
  bull: "#00e5b0", bear: "#ff5274", purple: "#a66dff", blue: "#5890ff", yellow: "#ffc84a", orange: "#ff8c42", gold: "#FFD700",
};
const MONO = "'JetBrains Mono', monospace";
const DEFAULT_WATCH = ["SPY", "QQQ", "AAPL", "NVDA", "TSLA", "MSFT", "AMZN", "META", "AMD", "GOOGL"];
const TFS = [{ k: "1h", l: "1H" }, { k: "4h", l: "4H" }, { k: "1d", l: "1D" }, { k: "1w", l: "1W" }];
const LS_WATCH = "swami.callouts.watchlist";
const LS_MINE = "swami.callouts.mine";

const a = (hex, x) => hex + Math.round(x * 255).toString(16).padStart(2, "0");
const prec = p => (p >= 10 ? 2 : p >= 1 ? 3 : 5);
const f = (v, p = 2) => (v == null || Number.isNaN(v) ? "—" : Number(v).toLocaleString(undefined, { minimumFractionDigits: p, maximumFractionDigits: p }));
const sideCol = s => (s === "buy" ? C.bull : C.bear);

function useIsMobile() {
  const [m, setM] = useState(false);
  useEffect(() => { const h = () => setM(window.innerWidth < 900); h(); window.addEventListener("resize", h); return () => window.removeEventListener("resize", h); }, []);
  return m;
}
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

/* status of a user-entered callout vs the latest price */
function manualStatus(m, price) {
  if (price == null) return { status: "active", tpHit: 0 };
  const s = m.side === "buy" ? 1 : -1;
  if ((price - m.stop) * s <= 0) return { status: "stopped", tpHit: 0 };
  const hit = m.tp.filter(t => t != null && (price - t) * s >= 0).length;
  return { status: hit >= 3 ? "complete" : hit ? `tp${hit}` : "active", tpHit: hit };
}

const STATUS = {
  active: { l: "ACTIVE", c: C.blue }, tp1: { l: "TP1 HIT", c: C.bull }, tp2: { l: "TP2 HIT", c: C.bull },
  complete: { l: "ALL TARGETS", c: C.gold }, stopped: { l: "STOPPED", c: C.bear }, closed: { l: "CLOSED", c: C.muted },
};

export default function CalloutsApp() {
  const mob = useIsMobile();
  const [tf, setTf] = useState("1d");
  const [sens, setSens] = useState(3);
  const [watch, setWatch] = useState(DEFAULT_WATCH);
  const [mine, setMine] = useState([]);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(null);           // { kind: "engine"|"mine", symbol, id? }
  const [filter, setFilter] = useState("all");
  const [showForm, setShowForm] = useState(false);
  const [editWatch, setEditWatch] = useState(false);
  const [copied, setCopied] = useState(false);

  // restore saved state + deep link (?s=NVDA&tf=1d)
  useEffect(() => {
    setWatch(load(LS_WATCH, DEFAULT_WATCH));
    setMine(load(LS_MINE, []));
    const q = new URLSearchParams(window.location.search);
    if (q.get("tf") && TV_INTERVAL[q.get("tf")]) setTf(q.get("tf"));
    if (q.get("s")) setSel({ kind: "engine", symbol: q.get("s").toUpperCase() });
  }, []);
  useEffect(() => { localStorage.setItem(LS_WATCH, JSON.stringify(watch)); }, [watch]);
  useEffect(() => { localStorage.setItem(LS_MINE, JSON.stringify(mine)); }, [mine]);

  const symbols = useMemo(() => [...new Set([...watch, ...mine.map(m => m.symbol), ...(sel ? [sel.symbol] : [])])], [watch, mine, sel]);

  const scan = useCallback(async (quiet) => {
    if (!symbols.length) return;
    if (!quiet) setLoading(true);
    try {
      const r = await fetch(`/api/callouts?tf=${tf}&sens=${sens}&symbols=${encodeURIComponent(symbols.join(","))}`);
      setData(await r.json());
    } catch { /* keep last data */ }
    if (!quiet) setLoading(false);
  }, [symbols, tf, sens]);

  useEffect(() => { scan(); const id = setInterval(() => scan(true), 120000); return () => clearInterval(id); }, [scan]);

  const bySym = useMemo(() => Object.fromEntries((data?.results || []).map(r => [r.symbol, r])), [data]);
  const demo = data?.results?.some(r => r.source === "demo");

  // engine callouts for the watchlist, best first
  const feed = useMemo(() => watch.map(s => bySym[s]).filter(r => r?.callout)
    .filter(r => filter === "all" || (filter === "buys" ? r.callout.side === "buy" : filter === "sells" ? r.callout.side === "sell" : ["active", "tp1", "tp2"].includes(r.callout.status)))
    .sort((x, y) => (x.callout.barsAgo - y.callout.barsAgo) || (y.callout.confidence - x.callout.confidence)), [watch, bySym, filter]);

  const mineView = mine.map(m => ({ ...m, price: bySym[m.symbol]?.price, ...manualStatus(m, bySym[m.symbol]?.price) }));

  useEffect(() => { if (!sel && feed.length) setSel({ kind: "engine", symbol: feed[0].symbol }); }, [feed, sel]);

  // the callout currently on the TradingView chart
  const active = useMemo(() => {
    if (!sel) return null;
    if (sel.kind === "mine") {
      const m = mineView.find(x => x.id === sel.id);
      return m && { symbol: m.symbol, name: m.symbol, price: m.price, author: "You", note: m.note, ...m, strong: false, confidence: null };
    }
    const r = bySym[sel.symbol];
    return r && { symbol: r.symbol, name: r.name, price: r.price, changePct: r.changePct, author: "Swami Engine", state: r.state, ...r.callout };
  }, [sel, bySym, mineView]);

  const p = active?.price ? prec(active.price) : 2;

  const shareText = active && active.side ? [
    `🔮 SWAMI CALLOUT: $${active.symbol} ${active.side === "buy" ? "LONG ▲" : "SHORT ▼"}${active.strong ? " (strong)" : ""}`,
    `Entry ${f(active.entry, p)} | SL ${f(active.stop, p)}`,
    `TP1 ${f(active.tp[0], p)} | TP2 ${f(active.tp[1], p)} | TP3 ${f(active.tp[2], p)}`,
    active.confidence != null ? `Confidence ${active.confidence}% · ${TFS.find(t => t.k === tf)?.l} chart` : null,
    active.note ? `Note: ${active.note}` : null,
    `Not financial advice.`,
  ].filter(Boolean).join("\n") : "";

  const copy = async () => { try { await navigator.clipboard.writeText(shareText); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {} };

  const chip = (on, col = C.orange) => ({ background: on ? a(col, 0.15) : "transparent", border: `1px solid ${on ? a(col, 0.5) : C.border}`, color: on ? C.text : C.muted, borderRadius: 7, padding: "5px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" });

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "'DM Sans','Segoe UI',system-ui,sans-serif" }}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet" />

      {/* Header */}
      <div style={{ position: "sticky", top: 0, zIndex: 50, background: a(C.sf, 0.93), backdropFilter: "blur(14px)", borderBottom: `1px solid ${C.border}` }}>
        <div style={{ maxWidth: 1440, margin: "0 auto", padding: mob ? "10px 14px" : "10px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 10, background: `linear-gradient(135deg, ${C.purple}, ${C.orange})`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>🔮</div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>Swami Callouts</div>
              <div style={{ fontSize: 10, color: C.muted }}>Stock callouts · charts by <span style={{ color: C.blue }}>TradingView</span></div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 3, background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: 3 }}>
              {TFS.map(t => <button key={t.k} onClick={() => setTf(t.k)} style={{ background: tf === t.k ? C.hover : "transparent", border: "none", borderRadius: 6, padding: "4px 10px", color: tf === t.k ? C.text : C.muted, fontSize: 11, fontWeight: 700, cursor: "pointer" }}>{t.l}</button>)}
            </div>
            <label title="Lower = more callouts" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: C.muted, background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: "5px 10px" }}>
              Sens <input type="range" min={1} max={6} step={0.5} value={sens} onChange={e => setSens(+e.target.value)} style={{ accentColor: C.orange, width: 70 }} />
              <span style={{ fontFamily: MONO, color: C.text }}>{sens.toFixed(1)}</span>
            </label>
            <button onClick={() => scan()} style={chip(false)}>{loading ? "Scanning…" : "↻ Rescan"}</button>
            <a href="/" style={{ ...chip(false), textDecoration: "none" }}>← Swami Markets</a>
          </div>
        </div>
      </div>

      {/* TradingView ticker tape for the watchlist */}
      <div style={{ borderBottom: `1px solid ${C.border}`, height: 46, overflow: "hidden" }}>
        <TradingViewWidget type="ticker-tape" height={46} config={{
          symbols: watch.map(s => ({ proName: toTVSymbol(s), title: s })),
          showSymbolLogo: true, isTransparent: true, displayMode: "adaptive", colorTheme: "dark", locale: "en",
        }} />
      </div>

      <div style={{ maxWidth: 1440, margin: "0 auto", padding: mob ? "12px 14px 80px" : "16px 24px 60px", display: "flex", flexDirection: mob ? "column-reverse" : "row", gap: 16, alignItems: "flex-start" }}>

        {/* ── Callout feed ── */}
        <div style={{ width: mob ? "100%" : 360, flexShrink: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {demo && <div style={{ fontSize: 11, color: C.yellow, background: a(C.yellow, 0.08), border: `1px solid ${a(C.yellow, 0.3)}`, borderRadius: 10, padding: "8px 10px" }}>⚠️ Live prices are unreachable, so callouts are using simulated data. TradingView charts still show real prices.</div>}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.orange, letterSpacing: 1.2 }}>⚡ ENGINE CALLOUTS</div>
            <button onClick={() => setEditWatch(v => !v)} style={{ background: "none", border: "none", color: C.muted, fontSize: 11, cursor: "pointer" }}>{editWatch ? "Done" : "✎ Watchlist"}</button>
          </div>
          {editWatch && <WatchEditor watch={watch} setWatch={setWatch} />}
          <div style={{ display: "flex", gap: 5 }}>
            {[["all", "All"], ["live", "Live"], ["buys", "Longs"], ["sells", "Shorts"]].map(([k, l]) => <button key={k} onClick={() => setFilter(k)} style={chip(filter === k, C.purple)}>{l}</button>)}
          </div>

          {loading && !data && <div style={{ color: C.muted, fontSize: 12, padding: 20, textAlign: "center" }}>🔮 Scanning {watch.length} symbols…</div>}
          {feed.map(r => <CalloutCard key={r.symbol} r={r} selected={sel?.kind === "engine" && sel.symbol === r.symbol} onClick={() => setSel({ kind: "engine", symbol: r.symbol })} />)}
          {data && !feed.length && <div style={{ color: C.muted, fontSize: 12 }}>No callouts match this filter.</div>}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: C.purple, letterSpacing: 1.2 }}>✍️ MY CALLOUTS</div>
            <button onClick={() => setShowForm(v => !v)} style={chip(showForm, C.purple)}>{showForm ? "Cancel" : "+ New"}</button>
          </div>
          {showForm && <CalloutForm onSave={m => { setMine(x => [m, ...x]); setShowForm(false); setSel({ kind: "mine", symbol: m.symbol, id: m.id }); }} />}
          {mineView.map(m => (
            <div key={m.id} onClick={() => setSel({ kind: "mine", symbol: m.symbol, id: m.id })} style={{ background: C.card, border: `1px solid ${sel?.id === m.id ? a(C.purple, 0.7) : C.border}`, borderRadius: 12, padding: "10px 12px", cursor: "pointer" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontWeight: 800 }}>${m.symbol} <span style={{ color: sideCol(m.side), fontSize: 12 }}>{m.side === "buy" ? "LONG ▲" : "SHORT ▼"}</span></span>
                <StatusChip s={m.status} />
              </div>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.soft, marginTop: 4 }}>@ {f(m.entry, prec(m.entry))} · SL {f(m.stop, prec(m.entry))}</div>
              {m.note && <div style={{ fontSize: 11, color: C.muted, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.note}</div>}
              <button onClick={e => { e.stopPropagation(); setMine(x => x.filter(y => y.id !== m.id)); if (sel?.id === m.id) setSel(null); }} style={{ background: "none", border: "none", color: C.dim, fontSize: 10, cursor: "pointer", padding: 0, marginTop: 4 }}>Delete</button>
            </div>
          ))}
          {!mine.length && !showForm && <div style={{ fontSize: 11, color: C.dim }}>Post your own callouts and track them against live TradingView charts.</div>}
        </div>

        {/* ── Selected callout on TradingView ── */}
        <div style={{ flex: 1, minWidth: 0, width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
          {active ? <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
              <div>
                <div style={{ fontSize: 10, color: C.muted, letterSpacing: 1 }}>{active.author === "You" ? "YOUR CALLOUT" : "SWAMI ENGINE CALLOUT"} · {TFS.find(t => t.k === tf)?.l}</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ fontSize: mob ? 24 : 30, fontWeight: 800 }}>${active.symbol}</span>
                  {active.side && <span style={{ fontSize: mob ? 16 : 20, fontWeight: 800, color: sideCol(active.side) }}>{active.side === "buy" ? "▲ LONG" : "▼ SHORT"}{active.strong ? "+" : ""}</span>}
                  {active.name && active.name !== active.symbol && <span style={{ fontSize: 12, color: C.muted }}>{active.name}</span>}
                  {active.status && <StatusChip s={active.status} />}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={copy} disabled={!shareText} style={{ background: `linear-gradient(135deg, ${C.orange}, ${C.purple})`, border: "none", borderRadius: 9, padding: "8px 14px", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer" }}>{copied ? "✓ Copied" : "📋 Copy callout"}</button>
                <a href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(toTVSymbol(active.symbol))}`} target="_blank" rel="noreferrer" style={{ ...chip(false, C.blue), textDecoration: "none", padding: "8px 12px", fontSize: 12 }}>Open in TradingView ↗</a>
              </div>
            </div>

            {/* Levels strip */}
            {active.side && <div style={{ display: "grid", gridTemplateColumns: mob ? "repeat(3, 1fr)" : "repeat(6, 1fr)", gap: 8 }}>
              <Level k="Last" v={f(active.price, p)} c={C.text} sub={active.pnlPct != null ? `${active.pnlPct >= 0 ? "+" : ""}${f(active.pnlPct, 2)}% since call` : active.price != null ? (x => `${x >= 0 ? "+" : ""}${f(x, 2)}% since call`)(((active.price - active.entry) / active.entry) * 100 * (active.side === "buy" ? 1 : -1)) : ""} />
              <Level k="Entry" v={f(active.entry, p)} c={C.soft} sub={active.barsAgo != null ? `${active.barsAgo} bars ago` : "your entry"} />
              <Level k="Stop loss" v={f(active.stop, p)} c={C.bear} sub={`${f((Math.abs(active.entry - active.stop) / active.entry) * 100, 2)}% risk`} />
              {active.tp.map((t, i) => <Level key={i} k={`TP${i + 1}`} v={t == null ? "—" : f(t, p)} c={C.bull} sub={i < active.tpHit ? "✓ hit" : t == null ? "" : `${f((Math.abs(t - active.entry) / active.entry) * 100, 2)}%`} done={i < active.tpHit} />)}
            </div>}

            <div style={{ display: "flex", flexDirection: mob ? "column" : "row", gap: 12 }}>
              {/* TradingView advanced chart */}
              <div style={{ flex: 1, minWidth: 0, height: mob ? 440 : 620, background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden" }}>
                <TradingViewWidget type="advanced-chart" config={{
                  autosize: true, symbol: toTVSymbol(active.symbol), interval: TV_INTERVAL[tf], timezone: "Etc/UTC",
                  theme: "dark", style: "1", locale: "en", backgroundColor: C.card, gridColor: "rgba(27,31,48,0.6)",
                  allow_symbol_change: false, hide_side_toolbar: mob, calendar: false,
                  studies: ["STD;Supertrend", "STD;RSI"], support_host: "https://www.tradingview.com",
                }} />
              </div>
              {/* Level ladder + TradingView rating */}
              <div style={{ width: mob ? "100%" : 250, flexShrink: 0, display: "flex", flexDirection: "column", gap: 12 }}>
                {active.side && <Ladder c={active} p={p} />}
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, overflow: "hidden", height: 400 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: C.muted, letterSpacing: 1, padding: "10px 12px 0" }}>TRADINGVIEW SECOND OPINION</div>
                  <TradingViewWidget type="technical-analysis" height={370} config={{
                    interval: { "1h": "1h", "4h": "4h", "1d": "1D", "1w": "1W" }[tf], width: "100%", height: 370, isTransparent: true,
                    symbol: toTVSymbol(active.symbol), showIntervalTabs: false, displayMode: "single", locale: "en", colorTheme: "dark",
                  }} />
                </div>
              </div>
            </div>

            {active.state && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Pill k="Trend" v={active.state.regime === 1 ? "Bullish" : active.state.regime === -1 ? "Bearish" : "Mixed"} c={active.state.regime === 1 ? C.bull : active.state.regime === -1 ? C.bear : C.purple} />
              <Pill k="Strength" v={`${active.state.strength} (${f(active.state.adx, 0)})`} />
              <Pill k="RSI" v={`${active.state.rsiState} (${f(active.state.rsi, 0)})`} />
              <Pill k="Volatility" v={active.state.volatility} />
              <Pill k="Confidence" v={`${active.confidence}%`} c={active.confidence >= 65 ? C.bull : active.confidence >= 45 ? C.yellow : C.bear} />
              {active.state.winRate != null && <Pill k="Hit TP1 historically" v={`${f(active.state.winRate, 0)}% of ${active.state.totalSignals}`} />}
            </div>}
            {active.note && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: "10px 12px", fontSize: 13, color: C.soft }}>📝 {active.note}</div>}

            <div style={{ fontSize: 10, color: C.dim, lineHeight: 1.5 }}>
              The chart is TradingView's live chart with its built-in Supertrend and RSI. Callout levels come from the Swami Signal Engine (ATR trailing-stop flips; "+" means it agrees with the trend cloud and 200 EMA). To see Swami signals drawn on your own TradingView charts, add the <b style={{ color: C.soft }}>Swami Signals</b> indicator from your TradingView account. Educational tool, not financial advice.
            </div>
          </> : <div style={{ color: C.muted, padding: 40, textAlign: "center" }}>Pick a callout to view it on TradingView.</div>}
        </div>
      </div>
    </div>
  );
}

/* ── pieces ── */
function StatusChip({ s }) {
  const st = STATUS[s] || STATUS.active;
  return <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: 0.8, color: st.c, background: a(st.c, 0.12), padding: "3px 7px", borderRadius: 5 }}>{st.l}</span>;
}

function Spark({ data, col }) {
  if (!data?.length) return null;
  const mn = Math.min(...data), mx = Math.max(...data), w = 80, h = 26;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - ((v - mn) / (mx - mn || 1)) * h}`).join(" ");
  return <svg width={w} height={h}><polyline points={pts} fill="none" stroke={col} strokeWidth="1.5" /></svg>;
}

function CalloutCard({ r, selected, onClick }) {
  const c = r.callout, col = sideCol(c.side), p = prec(r.price);
  return (
    <div onClick={onClick} style={{ background: selected ? C.hover : C.card, border: `1px solid ${selected ? a(col, 0.7) : C.border}`, borderLeft: `3px solid ${col}`, borderRadius: 12, padding: "10px 12px", cursor: "pointer" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontWeight: 800, fontSize: 15 }}>${r.symbol}</span>
            <span style={{ fontWeight: 800, fontSize: 12, color: col }}>{c.side === "buy" ? "LONG ▲" : "SHORT ▼"}{c.strong ? "+" : ""}</span>
          </div>
          <div style={{ fontSize: 10, color: C.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name !== r.symbol ? r.name + " · " : ""}{c.barsAgo === 0 ? "new this bar" : `${c.barsAgo} bars ago`}</div>
        </div>
        <Spark data={r.spark} col={col} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, fontFamily: MONO, fontSize: 11 }}>
        <span style={{ color: C.soft }}>@ {f(c.entry, p)}</span>
        <span style={{ color: c.pnlPct >= 0 ? C.bull : C.bear, fontWeight: 700 }}>{c.pnlPct >= 0 ? "+" : ""}{f(c.pnlPct, 2)}%</span>
        <StatusChip s={c.status} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 7 }}>
        <div style={{ flex: 1, height: 4, background: C.border, borderRadius: 2, overflow: "hidden" }}>
          <div style={{ width: `${c.confidence}%`, height: "100%", background: c.confidence >= 65 ? C.bull : c.confidence >= 45 ? C.yellow : C.bear }} />
        </div>
        <span style={{ fontSize: 10, color: C.muted, fontFamily: MONO }}>{c.confidence}%</span>
      </div>
    </div>
  );
}

function Level({ k, v, c, sub, done }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${done ? a(c, 0.5) : C.border}`, borderRadius: 10, padding: "8px 10px" }}>
      <div style={{ fontSize: 10, color: C.muted, fontWeight: 700 }}>{k}</div>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 14, color: c }}>{v}</div>
      <div style={{ fontSize: 10, color: done ? c : C.dim }}>{sub}</div>
    </div>
  );
}

/* vertical price ladder: SL → entry → TP1..3 with the live price marker */
function Ladder({ c, p }) {
  const levels = [{ k: "SL", v: c.stop, col: C.bear }, { k: "ENTRY", v: c.entry, col: C.soft }, ...c.tp.map((t, i) => ({ k: `TP${i + 1}`, v: t, col: C.bull }))].filter(l => l.v != null);
  const vals = [...levels.map(l => l.v), c.price].filter(v => v != null);
  const mn = Math.min(...vals), mx = Math.max(...vals), H = 220;
  const y = v => H - ((v - mn) / (mx - mn || 1)) * H;
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: "10px 12px" }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: C.muted, letterSpacing: 1, marginBottom: 10 }}>CALLOUT LADDER</div>
      <div style={{ position: "relative", height: H + 14, marginTop: 4 }}>
        <div style={{ position: "absolute", left: 52, top: Math.min(y(c.entry), y(c.tp[c.tp.length - 1] ?? c.entry)) + 7, height: Math.abs(y(c.entry) - y(c.tp[c.tp.length - 1] ?? c.entry)), width: 8, background: a(C.bull, 0.25), borderRadius: 2 }} />
        <div style={{ position: "absolute", left: 52, top: Math.min(y(c.entry), y(c.stop)) + 7, height: Math.abs(y(c.entry) - y(c.stop)), width: 8, background: a(C.bear, 0.3), borderRadius: 2 }} />
        {levels.map(l => (
          <div key={l.k} style={{ position: "absolute", top: y(l.v), left: 0, right: 0, display: "flex", alignItems: "center", gap: 6, fontSize: 10, fontFamily: MONO }}>
            <span style={{ width: 44, color: l.col, fontWeight: 700 }}>{l.k}</span>
            <span style={{ flex: 1, borderTop: `1px dashed ${a(l.col, 0.5)}` }} />
            <span style={{ color: l.col }}>{f(l.v, p)}</span>
          </div>
        ))}
        {c.price != null && <div style={{ position: "absolute", top: y(c.price) - 1, left: 40, right: 0, display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ width: 0, height: 0, borderTop: "5px solid transparent", borderBottom: "5px solid transparent", borderLeft: `8px solid ${C.gold}` }} />
          <span style={{ fontSize: 9, fontWeight: 800, color: C.gold, background: C.card, padding: "0 3px" }}>NOW {f(c.price, p)}</span>
        </div>}
      </div>
    </div>
  );
}

function Pill({ k, v, c = C.text }) {
  return <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: "6px 10px", fontSize: 11 }}><span style={{ color: C.muted }}>{k} </span><b style={{ color: c, fontFamily: MONO }}>{v}</b></div>;
}

function WatchEditor({ watch, setWatch }) {
  const [v, setV] = useState("");
  const add = e => {
    e.preventDefault();
    const s = v.trim().toUpperCase();
    if (/^[A-Z0-9.^=\-]{1,20}$/.test(s) && !watch.includes(s) && watch.length < 25) setWatch([...watch, s]);
    setV("");
  };
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
        {watch.map(s => <span key={s} style={{ fontSize: 11, fontFamily: MONO, background: C.hover, borderRadius: 6, padding: "3px 4px 3px 8px" }}>{s} <button onClick={() => setWatch(watch.filter(x => x !== s))} style={{ background: "none", border: "none", color: C.muted, cursor: "pointer" }}>✕</button></span>)}
      </div>
      <form onSubmit={add} style={{ display: "flex", gap: 6 }}>
        <input value={v} onChange={e => setV(e.target.value)} placeholder="Add ticker (max 25)" style={inp} />
        <button type="submit" style={{ ...btn, background: C.hover }}>Add</button>
      </form>
    </div>
  );
}

const inp = { flex: 1, minWidth: 0, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 9px", color: C.text, fontSize: 12, fontFamily: MONO, outline: "none" };
const btn = { border: "none", borderRadius: 8, padding: "7px 12px", color: C.text, fontSize: 12, fontWeight: 700, cursor: "pointer" };

function CalloutForm({ onSave }) {
  const [m, setM] = useState({ symbol: "", side: "buy", entry: "", stop: "", tp1: "", tp2: "", tp3: "", note: "" });
  const [err, setErr] = useState("");
  const set = k => e => setM({ ...m, [k]: e.target.value });
  const save = e => {
    e.preventDefault();
    const symbol = m.symbol.trim().toUpperCase().replace(/^\$/, "");
    const entry = +m.entry, stop = +m.stop;
    if (!/^[A-Z0-9.^=\-]{1,20}$/.test(symbol)) return setErr("Enter a valid ticker.");
    if (!(entry > 0) || !(stop > 0)) return setErr("Entry and stop are required.");
    if (m.side === "buy" ? stop >= entry : stop <= entry) return setErr(m.side === "buy" ? "For a long, the stop must be below entry." : "For a short, the stop must be above entry.");
    const r = entry - stop;  // signed risk; targets default to 1R/2R/3R
    const tp = [m.tp1, m.tp2, m.tp3].map((t, i) => (t === "" ? entry + r * (i + 1) : +t));
    onSave({ id: Date.now().toString(36), symbol, side: m.side, entry, stop, tp, note: m.note.trim().slice(0, 280), createdAt: Date.now() });
  };
  return (
    <form onSubmit={save} style={{ background: C.card, border: `1px solid ${a(C.purple, 0.5)}`, borderRadius: 12, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <input value={m.symbol} onChange={set("symbol")} placeholder="$TICKER" style={inp} />
        {["buy", "sell"].map(s => <button type="button" key={s} onClick={() => setM({ ...m, side: s })} style={{ ...btn, background: m.side === s ? a(sideCol(s), 0.2) : C.bg, color: m.side === s ? sideCol(s) : C.muted }}>{s === "buy" ? "Long" : "Short"}</button>)}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <input value={m.entry} onChange={set("entry")} placeholder="Entry" inputMode="decimal" style={inp} />
        <input value={m.stop} onChange={set("stop")} placeholder="Stop" inputMode="decimal" style={inp} />
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {["tp1", "tp2", "tp3"].map((k, i) => <input key={k} value={m[k]} onChange={set(k)} placeholder={`TP${i + 1} (${i + 1}R)`} inputMode="decimal" style={inp} />)}
      </div>
      <input value={m.note} onChange={set("note")} placeholder="Thesis / note (optional)" style={{ ...inp, fontFamily: "inherit" }} />
      {err && <div style={{ fontSize: 11, color: C.bear }}>{err}</div>}
      <button type="submit" style={{ ...btn, background: `linear-gradient(135deg, ${C.purple}, ${C.orange})`, color: "#fff" }}>Post callout</button>
    </form>
  );
}
