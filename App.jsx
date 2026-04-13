import { useState, useMemo } from "react";
import {
  Line, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
  Legend, Area, ComposedChart,
} from "recharts";

// ── Historical QQQ Annual Total Returns ──────────────────────────────────────
// 1999 = partial year (QQQ IPO March 10, 1999); 2025 = estimated
const ALL_DATA = [
  { year: 1999, qqq:  1.0230, note: "IPO yr" },
  { year: 2000, qqq: -0.3683 },
  { year: 2001, qqq: -0.3271 },
  { year: 2002, qqq: -0.3760 },
  { year: 2003, qqq:  0.5003 },
  { year: 2004, qqq:  0.1074 },
  { year: 2005, qqq:  0.0152 },
  { year: 2006, qqq:  0.0698 },
  { year: 2007, qqq:  0.1888 },
  { year: 2008, qqq: -0.4173 },
  { year: 2009, qqq:  0.5472 },
  { year: 2010, qqq:  0.1922 },
  { year: 2011, qqq:  0.0269 },
  { year: 2012, qqq:  0.1812 },
  { year: 2013, qqq:  0.3657 },
  { year: 2014, qqq:  0.1918 },
  { year: 2015, qqq:  0.0945 },
  { year: 2016, qqq:  0.0623 },
  { year: 2017, qqq:  0.3266 },
  { year: 2018, qqq: -0.0012 },
  { year: 2019, qqq:  0.3896 },
  { year: 2020, qqq:  0.4758 },
  { year: 2021, qqq:  0.2727 },
  { year: 2022, qqq: -0.3258 },
  { year: 2023, qqq:  0.5485 },
  { year: 2024, qqq:  0.2490 },
  { year: 2025, qqq: -0.0510, note: "est." },
];

const MIN_YEAR = 1999;
const MAX_YEAR = 2025;

// ── Backtest ─────────────────────────────────────────────────────────────────
function runBacktest(startYear, endYear, initialEquity, marginRate, leverageRatio, annualContribution) {
  const data = ALL_DATA.filter(d => d.year >= startYear && d.year <= endYear);
  const levMultiplier = leverageRatio; // e.g. 2.0 means 2× exposure

  let uEquity = initialEquity;
  let lEquity = initialEquity;
  let cumInterest = 0;
  let totalContributed = initialEquity;
  let marginCalled = false;

  const rows = [];
  let peakU = uEquity, peakL = lEquity;
  let maxDdU = 0, maxDdL = 0;
  const uReturns = [], lReturns = [];

  for (const d of data) {
    if (marginCalled) break;

    const borrowed = lEquity * (levMultiplier - 1);
    const portfolioStart = lEquity + borrowed; // = lEquity * levMultiplier
    const interest = borrowed * marginRate;
    cumInterest += interest;

    const uEnd = uEquity * (1 + d.qqq);
    const lEnd = portfolioStart * (1 + d.qqq) - interest - borrowed;

    const uReturn = (uEnd - uEquity) / uEquity;
    const lReturn = (lEnd - lEquity) / lEquity;

    uReturns.push(uReturn);
    lReturns.push(lReturn);

    uEquity = uEnd;
    lEquity = lEnd;

    // Add annual contribution (after returns for that year)
    if (annualContribution > 0 && d.year !== endYear) {
      uEquity += annualContribution;
      lEquity += annualContribution;
      totalContributed += annualContribution;
    }

    if (lEquity <= 0) { marginCalled = true; lEquity = 0; }

    peakU = Math.max(peakU, uEquity);
    peakL = Math.max(peakL, lEquity);
    const ddU = (peakU - uEquity) / peakU;
    const ddL = peakL > 0 ? (peakL - lEquity) / peakL : 1;
    maxDdU = Math.max(maxDdU, ddU);
    maxDdL = Math.max(maxDdL, ddL);

    rows.push({
      year: d.year,
      note: d.note || null,
      qqrReturn: d.qqq,
      annualInterest: interest,
      cumInterest,
      borrowed,
      uEquity: Math.round(uEquity),
      lEquity: Math.round(lEquity),
      uReturn,
      lReturn,
      ddU,
      ddL,
      leverage: lEquity > 0 ? (lEquity + borrowed) / lEquity : Infinity,
      marginCall: lEquity <= 0,
    });
  }

  const years = rows.length || 1;
  const uCAGR = Math.pow(Math.max(uEquity, 1) / initialEquity, 1 / years) - 1;
  const lCAGR = lEquity > 0 ? Math.pow(lEquity / initialEquity, 1 / years) - 1 : -1;

  const rf = 0.025;
  const safe = arr => arr.length ? arr : [0];
  const mean = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std  = arr => { const m = mean(arr); return Math.sqrt(arr.map(r => (r-m)**2).reduce((a,b)=>a+b,0)/arr.length) || 0.001; };
  const uM = mean(safe(uReturns)), lM = mean(safe(lReturns));

  const winningYearsU = uReturns.filter(r => r > 0).length;
  const winningYearsL = lReturns.filter(r => r > 0).length;
  const bestYearU = uReturns.length ? Math.max(...uReturns) : 0;
  const worstYearU = uReturns.length ? Math.min(...uReturns) : 0;
  const bestYearL = lReturns.length ? Math.max(...lReturns) : 0;
  const worstYearL = lReturns.length ? Math.min(...lReturns) : 0;

  return {
    rows,
    finalU: uEquity,
    finalL: lEquity,
    totalContributed,
    uCAGR, lCAGR,
    maxDdU, maxDdL,
    uSharpe: (uM - rf) / std(safe(uReturns)),
    lSharpe: (lM - rf) / std(safe(lReturns)),
    uVolatility: std(safe(uReturns)),
    lVolatility: std(safe(lReturns)),
    marginCalled,
    totalInterest: cumInterest,
    winRateU: winningYearsU / (uReturns.length || 1),
    winRateL: winningYearsL / (lReturns.length || 1),
    bestYearU, worstYearU, bestYearL, worstYearL,
  };
}

// Run backtest at multiple leverage levels for comparison
function runLeverageComparison(startYear, endYear, initialEquity, marginRate, annualContribution) {
  const levels = [1.0, 1.5, 2.0, 2.5, 3.0];
  const results = levels.map(lev => ({
    leverage: lev,
    ...runBacktest(startYear, endYear, initialEquity, marginRate, lev, annualContribution),
  }));

  // Build year-by-year chart data
  const baseRows = results[0].rows;
  const comparisonData = baseRows.map((_, i) => {
    const point = { year: baseRows[i].year };
    for (const r of results) {
      if (r.rows[i]) {
        const label = r.leverage === 1.0 ? "1× (no margin)" : `${r.leverage}×`;
        point[label] = r.rows[i] ? r.rows[i].lEquity : 0;
      }
    }
    return point;
  });

  return { results, comparisonData };
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmt$ = n => {
  if (n < 0) return `-${fmt$(-n)}`;
  if (n >= 1_000_000) return `$${(n/1_000_000).toFixed(2)}M`;
  if (n >= 1_000)     return `$${(n/1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
};
const pct  = (n, d=1) => `${n>=0?"+":""}${(n*100).toFixed(d)}%`;
const pctA = (n, d=1) => `${(n*100).toFixed(d)}%`;

// ── Tooltip ───────────────────────────────────────────────────────────────────
function Tip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background:"#0d1117", border:"1px solid #30363d", padding:"10px 14px", borderRadius:6, fontSize:11, fontFamily:"monospace", zIndex:999 }}>
      <div style={{ color:"#8b949e", marginBottom:5 }}>{label}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ color:p.color||p.stroke, marginBottom:2 }}>
          {p.name}: {Math.abs(p.value) > 500 ? fmt$(p.value) : `${p.value>=0?"+":""}${Number(p.value).toFixed(1)}%`}
        </div>
      ))}
    </div>
  );
}

// ── Slider ────────────────────────────────────────────────────────────────────
function Slider({ label, value, min, max, step=1, onChange, fmt: fmtFn, color }) {
  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", marginBottom:5 }}>
        <span style={{ color:"#8b949e", fontSize:9, textTransform:"uppercase", letterSpacing:1 }}>{label}</span>
        <span style={{ color: color || "#f0f6fc", fontSize:13, fontWeight:700 }}>{fmtFn ? fmtFn(value) : value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        style={{ width:"100%", accentColor: color || "#3fb950", cursor:"pointer" }} />
      <div style={{ display:"flex", justifyContent:"space-between", marginTop:2 }}>
        <span style={{ color:"#4a505a", fontSize:9 }}>{fmtFn ? fmtFn(min) : min}</span>
        <span style={{ color:"#4a505a", fontSize:9 }}>{fmtFn ? fmtFn(max) : max}</span>
      </div>
    </div>
  );
}

// ── Stat Card ─────────────────────────────────────────────────────────────────
function Card({ label, val, sub, color, wide }) {
  return (
    <div style={{ background:"#0d1117", border:"1px solid #21262d", borderRadius:7, padding:"10px 13px", gridColumn: wide ? "span 2" : undefined }}>
      <div style={{ color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:1, marginBottom:4 }}>{label}</div>
      <div style={{ color, fontSize:15, fontWeight:700 }}>{val}</div>
      {sub && <div style={{ color:"#4a505a", fontSize:9, marginTop:2 }}>{sub}</div>}
    </div>
  );
}

// ── Leverage comparison colors ───────────────────────────────────────────────
const LEV_COLORS = {
  "1× (no margin)": "#58a6ff",
  "1.5×": "#a371f7",
  "2×": "#3fb950",
  "2.5×": "#e3b341",
  "3×": "#f85149",
};

// ── App ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [startYear,   setStartYear]   = useState(1999);
  const [endYear,     setEndYear]     = useState(2025);
  const [equity,      setEquity]      = useState(50000);
  const [marginRate,  setMarginRate]  = useState(4.5);
  const [leverage,    setLeverage]    = useState(2.0);
  const [contribution, setContribution] = useState(0);
  const [tab,         setTab]         = useState("growth");

  const sy = startYear;
  const ey = Math.max(sy + 1, endYear);
  const rate = marginRate / 100;
  const levLabel = leverage === 1 ? "1× (no margin)" : `${leverage}×`;

  const bt = useMemo(
    () => runBacktest(sy, ey, equity, rate, leverage, contribution),
    [sy, ey, equity, rate, leverage, contribution]
  );

  const levComp = useMemo(
    () => runLeverageComparison(sy, ey, equity, rate, contribution),
    [sy, ey, equity, rate, contribution]
  );

  // ── Chart data ──
  const growthData = bt.rows.map(r => ({
    year: r.year,
    "Unleveraged (1×)": r.uEquity,
    [`${levLabel} Leveraged`]: r.lEquity,
    "Cumul. Interest":  Math.round(r.cumInterest),
  }));

  const returnData = bt.rows.map(r => ({
    year: `${r.year}${r.note ? " *" : ""}`,
    "QQQ":       +(r.qqrReturn * 100).toFixed(1),
    [`${levLabel} Net`]: +(r.lReturn * 100).toFixed(1),
  }));

  const ddData = bt.rows.map(r => ({
    year: r.year,
    "Unleveraged DD": +(-r.ddU * 100).toFixed(1),
    [`${levLabel} DD`]: +(-r.ddL * 100).toFixed(1),
  }));

  const interestData = bt.rows.map(r => ({
    year: r.year,
    "Annual Interest": Math.round(r.annualInterest),
    "Cumulative Interest": Math.round(r.cumInterest),
  }));

  const TABS = ["growth", "returns", "drawdown", "interest", "compare", "table"];

  const levFinal = bt.marginCalled ? 0 : bt.finalL;
  const levColor = levFinal >= equity ? "#3fb950" : "#f85149";
  const gainMultiple = bt.finalU > 0 ? (levFinal / bt.finalU) : 0;
  const excessReturn = bt.lCAGR - bt.uCAGR;

  return (
    <div style={{ background:"#0d1117", minHeight:"100vh", color:"#e6edf3", fontFamily:"'Inter','SF Pro Display',-apple-system,sans-serif", padding:"24px 28px", fontSize:13 }}>

      {/* ── Header ── */}
      <div style={{ marginBottom:20 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:4 }}>
          <div style={{ width:8, height:8, borderRadius:"50%", background: bt.marginCalled ? "#f85149" : "#3fb950", boxShadow: `0 0 10px ${bt.marginCalled ? "#f85149" : "#3fb950"}` }}/>
          <span style={{ color:"#3fb950", letterSpacing:3, fontSize:9, textTransform:"uppercase", fontFamily:"monospace" }}>QQQ MARGIN BACKTEST</span>
          {bt.marginCalled && <span style={{ background:"#f8514920", color:"#f85149", fontSize:9, padding:"2px 8px", borderRadius:3, fontWeight:600 }}>MARGIN CALL</span>}
        </div>
        <h1 style={{ margin:0, fontSize:24, fontWeight:700, color:"#f0f6fc", letterSpacing:-0.5 }}>
          QQQ — {levLabel} Leveraged Strategy
        </h1>
        <p style={{ margin:"4px 0 0", color:"#8b949e", fontSize:11 }}>
          {leverage > 1 ? `Borrow ${pctA(leverage-1, 0)} of equity at ${marginRate}% · ` : "No leverage · "}
          {contribution > 0 ? `${fmt$(contribution)}/yr contributions · ` : ""}
          {sy}–{ey} · * = partial/estimated year
        </p>
      </div>

      {/* ── Controls ── */}
      <div style={{ background:"#161b22", border:"1px solid #21262d", borderRadius:10, padding:"18px 22px", marginBottom:16 }}>
        <div style={{ color:"#3fb950", fontSize:9, textTransform:"uppercase", letterSpacing:2, marginBottom:16, fontFamily:"monospace" }}>Parameters</div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:24 }}>
          <Slider label="Start Year" value={sy} min={MIN_YEAR} max={MAX_YEAR-1}
            onChange={v => { setStartYear(v); if (v >= endYear) setEndYear(Math.min(v+1, MAX_YEAR)); }}
            color="#58a6ff" />
          <Slider label="End Year" value={ey} min={MIN_YEAR+1} max={MAX_YEAR}
            onChange={v => setEndYear(Math.max(v, sy+1))}
            color="#58a6ff" />
          <Slider label="Initial Investment" value={equity} min={1000} max={1000000} step={1000}
            onChange={setEquity} fmt={fmt$}
            color="#3fb950" />
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:24, marginTop:18 }}>
          <Slider label="Leverage Ratio" value={leverage} min={1.0} max={3.0} step={0.5}
            onChange={setLeverage} fmt={v => `${v}×`}
            color="#a371f7" />
          <Slider label="Margin Interest Rate" value={marginRate} min={0} max={12} step={0.5}
            onChange={setMarginRate} fmt={v => `${v.toFixed(1)}%`}
            color="#e3b341" />
          <Slider label="Annual Contribution" value={contribution} min={0} max={100000} step={1000}
            onChange={setContribution} fmt={fmt$}
            color="#3fb950" />
        </div>

        {leverage > 1 && (
          <div style={{ marginTop:16, paddingTop:14, borderTop:"1px solid #21262d", display:"flex", gap:12, flexWrap:"wrap" }}>
            <div style={{ background:"#1c2a1c", border:"1px solid #2d4a2d", borderRadius:6, padding:"8px 14px", fontSize:10, color:"#3fb950", flex:1 }}>
              Borrowing <strong>{fmt$(equity * (leverage - 1))}</strong> at <strong>{marginRate}%</strong> = <strong>{fmt$(equity * (leverage - 1) * rate)}/yr</strong> interest on initial loan.
              Total exposure: <strong>{fmt$(equity * leverage)}</strong>.
            </div>
            {marginRate > 6 && (
              <div style={{ background:"#2a1c1c", border:"1px solid #4a2d2d", borderRadius:6, padding:"8px 14px", fontSize:10, color:"#f85149", flex:1 }}>
                High rate warning: at {marginRate}%, interest drag is significant. QQQ's long-term CAGR is ~13% — your hurdle rate is {pctA(rate * (leverage - 1))}.
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── KPI Strip ── */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:10, marginBottom:16 }}>
        <Card label="Period"
              val={`${sy}–${ey}`}
              sub={`${ey-sy} year${ey-sy!==1?"s":""} · ${bt.rows.length} data points`}
              color="#58a6ff"/>
        <Card label="Total Invested"
              val={fmt$(bt.totalContributed)}
              sub={contribution > 0 ? `${fmt$(equity)} initial + ${fmt$(contribution)}/yr` : "lump sum"}
              color="#58a6ff"/>
        <Card label="1× Final Value"
              val={fmt$(bt.finalU)}
              sub={`${pct(bt.uCAGR)} CAGR · ${pctA(bt.winRateU,0)} win rate`}
              color="#3fb950"/>
        <Card label={bt.marginCalled ? "MARGIN CALL" : `${levLabel} Final`}
              val={bt.marginCalled ? "WIPED OUT" : fmt$(levFinal)}
              sub={bt.marginCalled ? "Equity hit $0 — position liquidated" : `${pct(bt.lCAGR)} CAGR · ${pctA(bt.winRateL,0)} win rate`}
              color={bt.marginCalled ? "#f85149" : levColor}/>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:10, marginBottom:16 }}>
        <Card label="Total Interest Paid"
              val={fmt$(bt.totalInterest)}
              sub={`${pctA(bt.totalInterest / bt.totalContributed)} of invested capital`}
              color="#e3b341"/>
        <Card label="Leverage Gain/Drag"
              val={bt.marginCalled ? "N/A" : pct(excessReturn) + " CAGR"}
              sub={bt.marginCalled ? "—" : `${levLabel} vs 1× · ${gainMultiple.toFixed(2)}× final value ratio`}
              color={excessReturn >= 0 ? "#3fb950" : "#f85149"}/>
        <Card label="Max Drawdown"
              val={pctA(bt.maxDdL)}
              sub={`vs ${pctA(bt.maxDdU)} unleveraged`}
              color="#f85149"/>
        <Card label="Sharpe Ratio"
              val={bt.lSharpe.toFixed(2)}
              sub={`vs ${bt.uSharpe.toFixed(2)} unleveraged · vol ${pctA(bt.lVolatility)}`}
              color="#a371f7"/>
      </div>

      {/* Best / Worst callout */}
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:16 }}>
        <div style={{ background:"#0d1117", border:"1px solid #21262d", borderRadius:7, padding:"10px 14px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <div style={{ color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:1 }}>Best Year ({levLabel})</div>
            <div style={{ color:"#3fb950", fontSize:15, fontWeight:700, marginTop:3 }}>{pct(bt.bestYearL)}</div>
          </div>
          <div style={{ textAlign:"right" }}>
            <div style={{ color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:1 }}>Best Year (1×)</div>
            <div style={{ color:"#58a6ff", fontSize:15, fontWeight:700, marginTop:3 }}>{pct(bt.bestYearU)}</div>
          </div>
        </div>
        <div style={{ background:"#0d1117", border:"1px solid #21262d", borderRadius:7, padding:"10px 14px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <div style={{ color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:1 }}>Worst Year ({levLabel})</div>
            <div style={{ color:"#f85149", fontSize:15, fontWeight:700, marginTop:3 }}>{pct(bt.worstYearL)}</div>
          </div>
          <div style={{ textAlign:"right" }}>
            <div style={{ color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:1 }}>Worst Year (1×)</div>
            <div style={{ color:"#f85149", fontSize:15, fontWeight:700, marginTop:3 }}>{pct(bt.worstYearU)}</div>
          </div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display:"flex", gap:2, borderBottom:"1px solid #21262d" }}>
        {TABS.map(t => (
          <button key={t} onClick={() => setTab(t)} style={{
            background:"none", border:"none", cursor:"pointer", padding:"9px 16px",
            color: tab===t ? "#f0f6fc" : "#8b949e", fontSize:10, fontFamily:"inherit",
            textTransform:"uppercase", letterSpacing:1, fontWeight: tab===t ? 600 : 400,
            borderBottom: tab===t ? "2px solid #3fb950" : "2px solid transparent", marginBottom:-1,
            transition:"all 0.15s ease",
          }}>{t}</button>
        ))}
      </div>

      <div style={{ background:"#161b22", border:"1px solid #21262d", borderTop:"none", borderRadius:"0 0 10px 10px", padding:"18px 6px 14px" }}>

        {/* GROWTH */}
        {tab==="growth" && (
          <>
            <div style={{ padding:"0 14px 12px", color:"#8b949e", fontSize:10 }}>
              Equity value over time. Orange area = cumulative interest paid — capital lost to borrowing costs.
            </div>
            <ResponsiveContainer width="100%" height={360}>
              <ComposedChart data={growthData} margin={{ left:14, right:14, top:4, bottom:4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#21262d"/>
                <XAxis dataKey="year" tick={{ fill:"#8b949e", fontSize:10 }}/>
                <YAxis tickFormatter={v=>fmt$(v)} tick={{ fill:"#8b949e", fontSize:10 }} width={72}/>
                <Tooltip content={<Tip/>}/>
                <Legend wrapperStyle={{ fontSize:11 }}/>
                <Area type="monotone" dataKey="Cumul. Interest" fill="#e3b34130" stroke="#e3b341" strokeWidth={1.5} dot={false}/>
                <Line type="monotone" dataKey="Unleveraged (1×)" stroke="#58a6ff" strokeWidth={2} dot={{ r:2.5 }}/>
                <Line type="monotone" dataKey={`${levLabel} Leveraged`} stroke="#3fb950" strokeWidth={2} dot={{ r:2.5 }}/>
              </ComposedChart>
            </ResponsiveContainer>
          </>
        )}

        {/* RETURNS */}
        {tab==="returns" && (
          <>
            <div style={{ padding:"0 14px 12px", color:"#8b949e", fontSize:10 }}>
              Annual returns comparison. {levLabel} net = ({leverage}× QQQ return) minus {marginRate}% interest on borrowed capital. * = partial/estimated year.
            </div>
            <ResponsiveContainer width="100%" height={360}>
              <BarChart data={returnData} margin={{ left:10, right:14, top:4, bottom:4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#21262d"/>
                <XAxis dataKey="year" tick={{ fill:"#8b949e", fontSize:9 }} angle={-45} textAnchor="end" height={45}/>
                <YAxis tickFormatter={v=>`${v}%`} tick={{ fill:"#8b949e", fontSize:10 }} width={46}/>
                <Tooltip formatter={v=>`${v>=0?"+":""}${v}%`} contentStyle={{ background:"#0d1117", border:"1px solid #30363d", fontSize:11 }}/>
                <ReferenceLine y={0} stroke="#30363d"/>
                <Legend wrapperStyle={{ fontSize:11 }}/>
                <Bar dataKey="QQQ" fill="#58a6ff" opacity={0.75} radius={[2,2,0,0]}/>
                <Bar dataKey={`${levLabel} Net`} fill="#3fb950" opacity={0.85} radius={[2,2,0,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </>
        )}

        {/* DRAWDOWN */}
        {tab==="drawdown" && (
          <>
            <div style={{ padding:"0 14px 12px", color:"#8b949e", fontSize:10 }}>
              Peak-to-trough drawdown from all-time equity high. Leverage amplifies drawdowns — {leverage}× leverage can turn a -40% crash into -{(40*leverage).toFixed(0)}%+ after interest.
            </div>
            <ResponsiveContainer width="100%" height={360}>
              <BarChart data={ddData} margin={{ left:10, right:14, top:4, bottom:4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#21262d"/>
                <XAxis dataKey="year" tick={{ fill:"#8b949e", fontSize:10 }}/>
                <YAxis tickFormatter={v=>`${v}%`} tick={{ fill:"#8b949e", fontSize:10 }} width={46}/>
                <Tooltip formatter={v=>`${v}%`} contentStyle={{ background:"#0d1117", border:"1px solid #30363d", fontSize:11 }}/>
                <Legend wrapperStyle={{ fontSize:11 }}/>
                <Bar dataKey="Unleveraged DD" fill="#58a6ff" opacity={0.75} radius={[2,2,0,0]}/>
                <Bar dataKey={`${levLabel} DD`} fill="#f85149" opacity={0.85} radius={[2,2,0,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </>
        )}

        {/* INTEREST */}
        {tab==="interest" && (
          <>
            <div style={{ padding:"0 14px 12px", color:"#8b949e", fontSize:10 }}>
              Interest cost breakdown. Annual payments (bars) and cumulative drag (line). Rate: {marginRate}%.
            </div>
            <ResponsiveContainer width="100%" height={360}>
              <ComposedChart data={interestData} margin={{ left:14, right:14, top:4, bottom:4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#21262d"/>
                <XAxis dataKey="year" tick={{ fill:"#8b949e", fontSize:10 }}/>
                <YAxis yAxisId="left" tickFormatter={v=>fmt$(v)} tick={{ fill:"#8b949e", fontSize:10 }} width={72}/>
                <YAxis yAxisId="right" orientation="right" tickFormatter={v=>fmt$(v)} tick={{ fill:"#8b949e", fontSize:10 }} width={72}/>
                <Tooltip content={<Tip/>}/>
                <Legend wrapperStyle={{ fontSize:11 }}/>
                <Bar yAxisId="left" dataKey="Annual Interest" fill="#e3b341" opacity={0.85} radius={[3,3,0,0]}/>
                <Line yAxisId="right" type="monotone" dataKey="Cumulative Interest" stroke="#f85149" strokeWidth={2} dot={false}/>
              </ComposedChart>
            </ResponsiveContainer>
            <div style={{ padding:"14px 14px 0", display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10 }}>
              <Card label="Year-1 Interest Cost" val={fmt$(equity * (leverage-1) * rate)} sub={`on ${fmt$(equity*(leverage-1))} borrowed`} color="#e3b341"/>
              <Card label="Total Interest Paid"  val={fmt$(bt.totalInterest)} sub={`over ${ey-sy} years`} color="#e3b341"/>
              <Card label="Interest / Final Value" val={bt.marginCalled ? "N/A" : pctA(bt.totalInterest / levFinal)} sub="cost as % of ending equity" color="#f85149"/>
            </div>
          </>
        )}

        {/* COMPARE */}
        {tab==="compare" && (
          <>
            <div style={{ padding:"0 14px 12px", color:"#8b949e", fontSize:10 }}>
              Side-by-side comparison of leverage levels (1×–3×) at {marginRate}% margin rate. Same start capital, same period.
            </div>
            <ResponsiveContainer width="100%" height={360}>
              <ComposedChart data={levComp.comparisonData} margin={{ left:14, right:14, top:4, bottom:4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#21262d"/>
                <XAxis dataKey="year" tick={{ fill:"#8b949e", fontSize:10 }}/>
                <YAxis tickFormatter={v=>fmt$(v)} tick={{ fill:"#8b949e", fontSize:10 }} width={72}/>
                <Tooltip content={<Tip/>}/>
                <Legend wrapperStyle={{ fontSize:11 }}/>
                {Object.entries(LEV_COLORS).map(([key, color]) => (
                  <Line key={key} type="monotone" dataKey={key} stroke={color} strokeWidth={key === `${leverage}×` || (leverage===1 && key==="1× (no margin)") ? 3 : 1.5} dot={false} strokeDasharray={key === `${leverage}×` || (leverage===1 && key==="1× (no margin)") ? undefined : "4 3"}/>
                ))}
              </ComposedChart>
            </ResponsiveContainer>
            <div style={{ padding:"14px 14px 0" }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:11 }}>
                <thead>
                  <tr style={{ borderBottom:"1px solid #21262d" }}>
                    {["Leverage","Final Value","CAGR","Max DD","Sharpe","Interest Paid","Margin Call?"].map(h=>(
                      <th key={h} style={{ textAlign:"right", padding:"7px 9px", color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:0.5 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {levComp.results.map((r, i) => {
                    const isSelected = r.leverage === leverage;
                    return (
                      <tr key={r.leverage} style={{ background: isSelected ? "#1c2a1c" : i%2===0 ? "transparent" : "#0d1117", borderBottom:"1px solid #161b22" }}>
                        <td style={{ padding:"6px 9px", color: LEV_COLORS[r.leverage === 1 ? "1× (no margin)" : `${r.leverage}×`], fontWeight: isSelected ? 700 : 400 }}>
                          {r.leverage}× {isSelected ? " <" : ""}
                        </td>
                        <td style={{ textAlign:"right", padding:"6px 9px", color: r.marginCalled ? "#f85149" : "#f0f6fc" }}>
                          {r.marginCalled ? "WIPED" : fmt$(r.finalL)}
                        </td>
                        <td style={{ textAlign:"right", padding:"6px 9px", color: r.lCAGR >= 0 ? "#3fb950" : "#f85149" }}>{pct(r.lCAGR)}</td>
                        <td style={{ textAlign:"right", padding:"6px 9px", color:"#f85149" }}>{pctA(r.maxDdL)}</td>
                        <td style={{ textAlign:"right", padding:"6px 9px", color:"#a371f7" }}>{r.lSharpe.toFixed(2)}</td>
                        <td style={{ textAlign:"right", padding:"6px 9px", color:"#e3b341" }}>{fmt$(r.totalInterest)}</td>
                        <td style={{ textAlign:"right", padding:"6px 9px", color: r.marginCalled ? "#f85149" : "#3fb950" }}>{r.marginCalled ? "YES" : "No"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* TABLE */}
        {tab==="table" && (
          <div style={{ overflowX:"auto" }}>
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:11 }}>
              <thead>
                <tr style={{ borderBottom:"1px solid #21262d" }}>
                  {["Year","QQQ","Borrowed","Interest","Cumul. Int.","1× Value",`${levLabel} Equity`,`${levLabel} Return`,"Eff. Lev."].map(h=>(
                    <th key={h} style={{ textAlign:"right", padding:"7px 9px", color:"#8b949e", fontSize:8, textTransform:"uppercase", letterSpacing:0.5, whiteSpace:"nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bt.rows.map((r,i)=>(
                  <tr key={r.year} style={{ background: r.marginCall ? "#1c1117" : i%2===0 ? "transparent" : "#0d1117", borderBottom:"1px solid #161b22" }}>
                    <td style={{ padding:"6px 9px", color: r.note ? "#8b949e" : "#f0f6fc" }}>{r.year}{r.note ? ` *` : ""}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color: r.qqrReturn>=0 ? "#3fb950" : "#f85149" }}>{pct(r.qqrReturn)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color:"#a371f7" }}>{fmt$(r.borrowed)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color:"#e3b341" }}>{fmt$(r.annualInterest)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color:"#c9843a" }}>{fmt$(r.cumInterest)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color:"#58a6ff" }}>{fmt$(r.uEquity)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color: r.marginCall ? "#f85149" : "#3fb950" }}>{r.marginCall ? "MARGIN CALL" : fmt$(r.lEquity)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color: r.lReturn>=0 ? "#3fb950" : "#f85149" }}>{pct(r.lReturn)}</td>
                    <td style={{ textAlign:"right", padding:"6px 9px", color:"#8b949e" }}>{r.leverage > 99 ? "---" : `${r.leverage.toFixed(2)}×`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={{ marginTop:12, color:"#4a505a", fontSize:9, textAlign:"center", lineHeight:1.6 }}>
        QQQ annual total returns (dividends reinvested) · 1999 = partial IPO year (Mar 10 launch) · 2025 = estimated<br/>
        Margin interest is calculated annually on borrowed amount · Rebalanced to target leverage each year · Not financial advice
      </div>
    </div>
  );
}
