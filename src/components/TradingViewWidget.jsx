"use client";
import { useEffect, useRef, memo } from "react";

/* Embeds an official TradingView widget (https://www.tradingview.com/widget-docs/).
   type: "advanced-chart" | "technical-analysis" | "ticker-tape" | "symbol-info" ... */
function TradingViewWidget({ type, config, height = "100%", className }) {
  const ref = useRef(null);
  const key = JSON.stringify(config);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.innerHTML = "";
    const widget = document.createElement("div");
    widget.className = "tradingview-widget-container__widget";
    widget.style.height = "100%";
    widget.style.width = "100%";
    host.appendChild(widget);
    const script = document.createElement("script");
    script.src = `https://s3.tradingview.com/external-embedding/embed-widget-${type}.js`;
    script.type = "text/javascript";
    script.async = true;
    script.innerHTML = key;
    host.appendChild(script);
    return () => { host.innerHTML = ""; };
  }, [type, key]);

  return <div ref={ref} className={`tradingview-widget-container ${className || ""}`} style={{ height, width: "100%" }} />;
}

export default memo(TradingViewWidget);

/* Yahoo-style symbol → TradingView symbol */
const FUTURES = { ES: "CME_MINI:ES1!", NQ: "CME_MINI:NQ1!", YM: "CBOT_MINI:YM1!", RTY: "CME_MINI:RTY1!", GC: "COMEX:GC1!", SI: "COMEX:SI1!", CL: "NYMEX:CL1!", NG: "NYMEX:NG1!" };
const INDICES = { "^GSPC": "SP:SPX", "^IXIC": "NASDAQ:IXIC", "^DJI": "DJ:DJI", "^RUT": "TVC:RUT", "^VIX": "TVC:VIX" };

export function toTVSymbol(s) {
  if (!s) return "SPY";
  if (INDICES[s]) return INDICES[s];
  if (s.endsWith("-USD")) return `COINBASE:${s.replace("-USD", "")}USD`;
  if (s.endsWith("=F")) { const root = s.slice(0, -2); return FUTURES[root] || `${root}1!`; }
  if (s.endsWith("=X")) { const p = s.slice(0, -2); return `FX:${p.length === 3 ? "USD" + p : p}`; }
  return s.replace("-", ".");   // BRK-B → BRK.B
}

export const TV_INTERVAL = { "15m": "15", "1h": "60", "4h": "240", "1d": "D", "1w": "W" };
