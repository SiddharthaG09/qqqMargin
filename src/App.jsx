import { useState, useMemo, useEffect, useCallback } from "react";
import {
  Line, BarChart, Bar, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
  Legend, Area, ComposedChart,
} from "recharts";
import { TrendingUp, TrendingDown, DollarSign, Percent, Activity, AlertTriangle, BarChart3, LineChart, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import TickerSearch from "@/components/TickerSearch";
import { fetchTickerData, getDefaultData } from "@/lib/finance";

// ── Backtest engine ──────────────────────────────────────────────────────────
function runBacktest(tickerData, startYear, endYear, initialEquity, marginRate, leverageRatio, annualContribution) {
  const data = tickerData.filter(d => d.year >= startYear && d.year <= endYear);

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

    const borrowed = lEquity * (leverageRatio - 1);
    const portfolioStart = lEquity + borrowed;
    const interest = borrowed * marginRate;
    cumInterest += interest;

    const uEnd = uEquity * (1 + d.ret);
    const lEnd = portfolioStart * (1 + d.ret) - interest - borrowed;

    const uReturn = (uEnd - uEquity) / uEquity;
    const lReturn = (lEnd - lEquity) / lEquity;
    uReturns.push(uReturn);
    lReturns.push(lReturn);

    uEquity = uEnd;
    lEquity = lEnd;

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
      year: d.year, note: d.note || null, annualReturn: d.ret,
      annualInterest: interest, cumInterest, borrowed,
      uEquity: Math.round(uEquity), lEquity: Math.round(lEquity),
      uReturn, lReturn, ddU, ddL,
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
  const std = arr => { const m = mean(arr); return Math.sqrt(arr.map(r => (r - m) ** 2).reduce((a, b) => a + b, 0) / arr.length) || 0.001; };
  const uM = mean(safe(uReturns)), lM = mean(safe(lReturns));

  return {
    rows, finalU: uEquity, finalL: lEquity, totalContributed,
    uCAGR, lCAGR, maxDdU, maxDdL,
    uSharpe: (uM - rf) / std(safe(uReturns)),
    lSharpe: (lM - rf) / std(safe(lReturns)),
    uVol: std(safe(uReturns)), lVol: std(safe(lReturns)),
    marginCalled, totalInterest: cumInterest,
    winRateU: uReturns.filter(r => r > 0).length / (uReturns.length || 1),
    winRateL: lReturns.filter(r => r > 0).length / (lReturns.length || 1),
    bestYearU: uReturns.length ? Math.max(...uReturns) : 0,
    worstYearU: uReturns.length ? Math.min(...uReturns) : 0,
    bestYearL: lReturns.length ? Math.max(...lReturns) : 0,
    worstYearL: lReturns.length ? Math.min(...lReturns) : 0,
  };
}

function runLeverageComparison(tickerData, startYear, endYear, initialEquity, marginRate, annualContribution) {
  const levels = [1.0, 1.5, 2.0, 2.5, 3.0];
  const results = levels.map(lev => ({
    leverage: lev,
    ...runBacktest(tickerData, startYear, endYear, initialEquity, marginRate, lev, annualContribution),
  }));
  const baseRows = results[0].rows;
  const comparisonData = baseRows.map((_, i) => {
    const point = { year: baseRows[i].year };
    for (const r of results) {
      if (r.rows[i]) {
        point[r.leverage === 1 ? "1x" : `${r.leverage}x`] = r.rows[i].lEquity;
      }
    }
    return point;
  });
  return { results, comparisonData };
}

// ── Formatters ───────────────────────────────────────────────────────────────
const fmt$ = n => {
  if (n < 0) return `-${fmt$(-n)}`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
};
const pct = (n, d = 1) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(d)}%`;
const pctA = (n, d = 1) => `${(n * 100).toFixed(d)}%`;

// ── Chart tooltip ────────────────────────────────────────────────────────────
function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-xl">
      <p className="text-xs text-muted-foreground mb-1.5 font-medium">{label}</p>
      {payload.map((p, i) => (
        <div key={i} className="flex items-center gap-2 text-xs" style={{ color: p.color || p.stroke }}>
          <span className="inline-block w-2 h-2 rounded-full" style={{ background: p.color || p.stroke }} />
          <span className="text-muted-foreground">{p.name}:</span>
          <span className="font-semibold">
            {Math.abs(p.value) > 500 ? fmt$(p.value) : `${p.value >= 0 ? "+" : ""}${Number(p.value).toFixed(1)}%`}
          </span>
        </div>
      ))}
    </div>
  );
}

// ── Stat card ────────────────────────────────────────────────────────────────
function StatCard({ icon: Icon, label, value, sub, color = "text-foreground" }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 mb-2">
          {Icon && <Icon className="h-3.5 w-3.5 text-muted-foreground" />}
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">{label}</span>
        </div>
        <div className={`text-lg font-bold tracking-tight ${color}`}>{value}</div>
        {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
      </CardContent>
    </Card>
  );
}

// ── Parameter slider ─────────────────────────────────────────────────────────
function ParamSlider({ label, value, min, max, step = 1, onChange, fmt: fmtFn }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground font-medium">{label}</span>
        <span className="text-sm font-bold tabular-nums">{fmtFn ? fmtFn(value) : value}</span>
      </div>
      <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
      <div className="flex justify-between">
        <span className="text-[10px] text-muted-foreground/60">{fmtFn ? fmtFn(min) : min}</span>
        <span className="text-[10px] text-muted-foreground/60">{fmtFn ? fmtFn(max) : max}</span>
      </div>
    </div>
  );
}

// ── Colors ───────────────────────────────────────────────────────────────────
const C = {
  green: "hsl(142, 71%, 45%)",
  blue: "hsl(217, 91%, 60%)",
  amber: "hsl(47, 96%, 53%)",
  red: "hsl(0, 84%, 60%)",
  purple: "hsl(270, 70%, 60%)",
  grid: "hsl(240, 3.7%, 15.9%)",
  tick: "hsl(240, 5%, 64.9%)",
};
const LEV_COLORS = { "1x": C.blue, "1.5x": C.purple, "2x": C.green, "2.5x": C.amber, "3x": C.red };

// ── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const defaultData = getDefaultData();

  const [tickerInfo, setTickerInfo] = useState(defaultData);
  const [fetchLoading, setFetchLoading] = useState(false);
  const [fetchError, setFetchError] = useState(null);

  const [startYear, setStartYear] = useState(defaultData.data[0].year);
  const [endYear, setEndYear] = useState(defaultData.data[defaultData.data.length - 1].year);
  const [equity, setEquity] = useState(50000);
  const [marginRate, setMarginRate] = useState(4.5);
  const [leverage, setLeverage] = useState(2.0);
  const [contribution, setContribution] = useState(0);

  const td = tickerInfo.data;
  const minYear = td[0].year;
  const maxYear = td[td.length - 1].year;
  const sy = Math.max(startYear, minYear);
  const ey = Math.min(Math.max(sy + 1, endYear), maxYear);
  const rate = marginRate / 100;
  const levLabel = leverage === 1 ? "1x" : `${leverage}x`;

  // When ticker data changes, reset year range to full available range
  useEffect(() => {
    setStartYear(minYear);
    setEndYear(maxYear);
  }, [minYear, maxYear]);

  const handleSelectTicker = useCallback(async (ticker) => {
    setFetchError(null);
    setFetchLoading(true);
    try {
      const result = await fetchTickerData(ticker);
      setTickerInfo(result);
    } catch (err) {
      setFetchError(err.message);
    }
    setFetchLoading(false);
  }, []);

  const bt = useMemo(() => runBacktest(td, sy, ey, equity, rate, leverage, contribution), [td, sy, ey, equity, rate, leverage, contribution]);
  const levComp = useMemo(() => runLeverageComparison(td, sy, ey, equity, rate, contribution), [td, sy, ey, equity, rate, contribution]);

  const growthData = bt.rows.map(r => ({
    year: r.year,
    [`1x ${tickerInfo.ticker}`]: r.uEquity,
    [`${levLabel} Leveraged`]: r.lEquity,
    "Interest Paid": Math.round(r.cumInterest),
  }));
  const returnData = bt.rows.map(r => ({
    year: `${r.year}${r.note ? "*" : ""}`,
    [tickerInfo.ticker]: +(r.annualReturn * 100).toFixed(1),
    [`${levLabel} Net`]: +(r.lReturn * 100).toFixed(1),
  }));
  const ddData = bt.rows.map(r => ({
    year: r.year,
    "1x Drawdown": +(-r.ddU * 100).toFixed(1),
    [`${levLabel} Drawdown`]: +(-r.ddL * 100).toFixed(1),
  }));
  const interestData = bt.rows.map(r => ({
    year: r.year,
    "Annual": Math.round(r.annualInterest),
    "Cumulative": Math.round(r.cumInterest),
  }));

  const levFinal = bt.marginCalled ? 0 : bt.finalL;
  const excessReturn = bt.lCAGR - bt.uCAGR;
  const axisStyle = { fill: C.tick, fontSize: 10 };

  return (
    <div className="dark min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">

        {/* Header */}
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-2 h-2 rounded-full ${bt.marginCalled ? "bg-red-500 shadow-[0_0_8px_hsl(0,84%,60%)]" : "bg-green-500 shadow-[0_0_8px_hsl(142,71%,45%)]"}`} />
            <span className="text-xs font-mono uppercase tracking-[0.2em] text-muted-foreground">Margin Leverage Backtest</span>
            {bt.marginCalled && <Badge variant="destructive" className="text-[10px]">Margin Call</Badge>}
          </div>
          <h1 className="text-3xl font-bold tracking-tight">
            {tickerInfo.ticker} — {levLabel} Leveraged
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {tickerInfo.name}
            {leverage > 1 ? ` · Borrow ${pctA(leverage - 1, 0)} at ${marginRate}%` : " · No leverage"} · {sy}--{ey}
            {contribution > 0 && ` · ${fmt$(contribution)}/yr`}
          </p>
        </div>

        {/* Ticker Search */}
        <TickerSearch current={tickerInfo} onSelect={handleSelectTicker} loading={fetchLoading} />

        {fetchError && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-400 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {fetchError}
          </div>
        )}

        {/* Loading overlay info */}
        {fetchLoading && (
          <div className="rounded-lg bg-blue-500/10 border border-blue-500/30 px-4 py-3 text-sm text-blue-400 flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            Loading historical data...
          </div>
        )}

        {/* Controls */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="text-sm font-semibold">Parameters</CardTitle>
            <CardDescription>
              Data available: {minYear}--{maxYear} ({maxYear - minYear} years)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <ParamSlider label="Start Year" value={sy} min={minYear} max={maxYear - 1}
                onChange={v => { setStartYear(v); if (v >= endYear) setEndYear(Math.min(v + 1, maxYear)); }} />
              <ParamSlider label="End Year" value={ey} min={minYear + 1} max={maxYear}
                onChange={v => setEndYear(Math.max(v, sy + 1))} />
              <ParamSlider label="Initial Investment" value={equity} min={1000} max={1000000} step={1000} fmt={fmt$} onChange={setEquity} />
            </div>
            <Separator />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <ParamSlider label="Leverage Ratio" value={leverage} min={1.0} max={3.0} step={0.5} fmt={v => `${v}x`} onChange={setLeverage} />
              <ParamSlider label="Margin Rate" value={marginRate} min={0} max={12} step={0.5} fmt={v => `${v.toFixed(1)}%`} onChange={setMarginRate} />
              <ParamSlider label="Annual Contribution" value={contribution} min={0} max={100000} step={1000} fmt={fmt$} onChange={setContribution} />
            </div>
            {leverage > 1 && (
              <>
                <Separator />
                <div className="flex gap-3 flex-wrap">
                  <div className="flex-1 rounded-lg bg-green-500/5 border border-green-500/20 px-4 py-3 text-xs text-green-400">
                    Borrowing <strong>{fmt$(equity * (leverage - 1))}</strong> at <strong>{marginRate}%</strong> = <strong>{fmt$(equity * (leverage - 1) * rate)}/yr</strong> initial interest.
                    Total exposure: <strong>{fmt$(equity * leverage)}</strong>.
                  </div>
                  {marginRate > 6 && (
                    <div className="flex-1 rounded-lg bg-red-500/5 border border-red-500/20 px-4 py-3 text-xs text-red-400 flex items-start gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>High rate: at {marginRate}%, your hurdle rate is {pctA(rate * (leverage - 1))} before breaking even vs 1x.</span>
                    </div>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon={Activity} label="Period" value={`${sy} -- ${ey}`}
            sub={`${ey - sy} year${ey - sy !== 1 ? "s" : ""}`} color="text-blue-400" />
          <StatCard icon={DollarSign} label="Total Invested" value={fmt$(bt.totalContributed)}
            sub={contribution > 0 ? `${fmt$(equity)} + ${fmt$(contribution)}/yr` : "Lump sum"} color="text-blue-400" />
          <StatCard icon={TrendingUp} label="1x Final" value={fmt$(bt.finalU)}
            sub={`${pct(bt.uCAGR)} CAGR`} color="text-green-400" />
          <StatCard
            icon={bt.marginCalled ? AlertTriangle : TrendingUp}
            label={bt.marginCalled ? "Margin Call" : `${levLabel} Final`}
            value={bt.marginCalled ? "Wiped Out" : fmt$(levFinal)}
            sub={bt.marginCalled ? "Equity reached $0" : `${pct(bt.lCAGR)} CAGR`}
            color={bt.marginCalled ? "text-red-400" : levFinal >= equity ? "text-green-400" : "text-red-400"} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard icon={DollarSign} label="Total Interest" value={fmt$(bt.totalInterest)}
            sub={`${pctA(bt.totalInterest / bt.totalContributed)} of invested`} color="text-amber-400" />
          <StatCard icon={Percent} label="Leverage Edge" value={bt.marginCalled ? "N/A" : pct(excessReturn)}
            sub={bt.marginCalled ? "---" : `${levLabel} vs 1x CAGR`}
            color={excessReturn >= 0 ? "text-green-400" : "text-red-400"} />
          <StatCard icon={TrendingDown} label="Max Drawdown" value={pctA(bt.maxDdL)}
            sub={`vs ${pctA(bt.maxDdU)} at 1x`} color="text-red-400" />
          <StatCard icon={BarChart3} label="Sharpe Ratio" value={bt.lSharpe.toFixed(2)}
            sub={`vs ${bt.uSharpe.toFixed(2)} at 1x`} color="text-purple-400" />
        </div>

        {/* Best / Worst */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Card>
            <CardContent className="p-4 flex justify-between items-center">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-1">Best Year ({levLabel})</p>
                <p className="text-xl font-bold text-green-400">{pct(bt.bestYearL)}</p>
              </div>
              <Separator orientation="vertical" className="h-10" />
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-1">Best Year (1x)</p>
                <p className="text-xl font-bold text-blue-400">{pct(bt.bestYearU)}</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex justify-between items-center">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-1">Worst Year ({levLabel})</p>
                <p className="text-xl font-bold text-red-400">{pct(bt.worstYearL)}</p>
              </div>
              <Separator orientation="vertical" className="h-10" />
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-1">Worst Year (1x)</p>
                <p className="text-xl font-bold text-red-400">{pct(bt.worstYearU)}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Charts */}
        <Tabs defaultValue="growth">
          <TabsList className="w-full justify-start">
            <TabsTrigger value="growth">Growth</TabsTrigger>
            <TabsTrigger value="returns">Returns</TabsTrigger>
            <TabsTrigger value="drawdown">Drawdown</TabsTrigger>
            <TabsTrigger value="interest">Interest</TabsTrigger>
            <TabsTrigger value="compare">Compare</TabsTrigger>
            <TabsTrigger value="table">Table</TabsTrigger>
          </TabsList>

          <Card className="mt-3">

            {/* Growth */}
            <TabsContent value="growth">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><LineChart className="h-4 w-4" /> Equity Growth</CardTitle>
                <CardDescription>Portfolio value over time. Orange area = cumulative interest paid.</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={380}>
                  <ComposedChart data={growthData} margin={{ left: 10, right: 10, top: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                    <XAxis dataKey="year" tick={axisStyle} />
                    <YAxis tickFormatter={v => fmt$(v)} tick={axisStyle} width={70} />
                    <Tooltip content={<ChartTip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area type="monotone" dataKey="Interest Paid" fill="hsl(47, 96%, 53%, 0.12)" stroke={C.amber} strokeWidth={1.5} dot={false} />
                    <Line type="monotone" dataKey={`1x ${tickerInfo.ticker}`} stroke={C.blue} strokeWidth={2} dot={{ r: 2 }} />
                    <Line type="monotone" dataKey={`${levLabel} Leveraged`} stroke={C.green} strokeWidth={2} dot={{ r: 2 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </TabsContent>

            {/* Returns */}
            <TabsContent value="returns">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><BarChart3 className="h-4 w-4" /> Annual Returns</CardTitle>
                <CardDescription>{levLabel} net = ({leverage}x return) minus {marginRate}% interest. * = partial/estimated year.</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={380}>
                  <BarChart data={returnData} margin={{ left: 6, right: 10, top: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                    <XAxis dataKey="year" tick={{ ...axisStyle, fontSize: 9 }} angle={-45} textAnchor="end" height={45} />
                    <YAxis tickFormatter={v => `${v}%`} tick={axisStyle} width={44} />
                    <Tooltip formatter={v => `${v >= 0 ? "+" : ""}${v}%`} contentStyle={{ background: "hsl(240, 10%, 3.9%)", border: "1px solid hsl(240, 3.7%, 15.9%)", borderRadius: 8, fontSize: 11 }} />
                    <ReferenceLine y={0} stroke={C.grid} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey={tickerInfo.ticker} fill={C.blue} opacity={0.75} radius={[3, 3, 0, 0]} />
                    <Bar dataKey={`${levLabel} Net`} fill={C.green} opacity={0.85} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </TabsContent>

            {/* Drawdown */}
            <TabsContent value="drawdown">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><TrendingDown className="h-4 w-4" /> Drawdown</CardTitle>
                <CardDescription>Peak-to-trough decline. Leverage amplifies drawdowns significantly.</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={380}>
                  <BarChart data={ddData} margin={{ left: 6, right: 10, top: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                    <XAxis dataKey="year" tick={axisStyle} />
                    <YAxis tickFormatter={v => `${v}%`} tick={axisStyle} width={44} />
                    <Tooltip formatter={v => `${v}%`} contentStyle={{ background: "hsl(240, 10%, 3.9%)", border: "1px solid hsl(240, 3.7%, 15.9%)", borderRadius: 8, fontSize: 11 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="1x Drawdown" fill={C.blue} opacity={0.75} radius={[3, 3, 0, 0]} />
                    <Bar dataKey={`${levLabel} Drawdown`} fill={C.red} opacity={0.85} radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </TabsContent>

            {/* Interest */}
            <TabsContent value="interest">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><DollarSign className="h-4 w-4" /> Interest Costs</CardTitle>
                <CardDescription>Annual payments and cumulative drag at {marginRate}%.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ResponsiveContainer width="100%" height={380}>
                  <ComposedChart data={interestData} margin={{ left: 10, right: 10, top: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                    <XAxis dataKey="year" tick={axisStyle} />
                    <YAxis yAxisId="left" tickFormatter={v => fmt$(v)} tick={axisStyle} width={70} />
                    <YAxis yAxisId="right" orientation="right" tickFormatter={v => fmt$(v)} tick={axisStyle} width={70} />
                    <Tooltip content={<ChartTip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar yAxisId="left" dataKey="Annual" fill={C.amber} opacity={0.85} radius={[3, 3, 0, 0]} />
                    <Line yAxisId="right" type="monotone" dataKey="Cumulative" stroke={C.red} strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
                <div className="grid grid-cols-3 gap-3">
                  <StatCard label="Year-1 Interest" value={fmt$(equity * (leverage - 1) * rate)} sub={`on ${fmt$(equity * (leverage - 1))} borrowed`} color="text-amber-400" />
                  <StatCard label="Total Interest" value={fmt$(bt.totalInterest)} sub={`over ${ey - sy} years`} color="text-amber-400" />
                  <StatCard label="Interest / Final" value={bt.marginCalled ? "N/A" : pctA(bt.totalInterest / levFinal)} sub="cost as % of ending equity" color="text-red-400" />
                </div>
              </CardContent>
            </TabsContent>

            {/* Compare */}
            <TabsContent value="compare">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><Activity className="h-4 w-4" /> Leverage Comparison</CardTitle>
                <CardDescription>All leverage levels (1x--3x) for {tickerInfo.ticker} at {marginRate}%. Your {levLabel} selection is highlighted.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ResponsiveContainer width="100%" height={380}>
                  <ComposedChart data={levComp.comparisonData} margin={{ left: 10, right: 10, top: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={C.grid} />
                    <XAxis dataKey="year" tick={axisStyle} />
                    <YAxis tickFormatter={v => fmt$(v)} tick={axisStyle} width={70} />
                    <Tooltip content={<ChartTip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {Object.entries(LEV_COLORS).map(([key, color]) => {
                      const isSelected = key === levLabel || (leverage === 1 && key === "1x");
                      return (
                        <Line key={key} type="monotone" dataKey={key} stroke={color}
                          strokeWidth={isSelected ? 3 : 1.5} dot={false}
                          strokeDasharray={isSelected ? undefined : "5 3"} strokeOpacity={isSelected ? 1 : 0.6} />
                      );
                    })}
                  </ComposedChart>
                </ResponsiveContainer>
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Leverage", "Final Value", "CAGR", "Max DD", "Sharpe", "Interest", "Status"].map(h => (
                        <TableHead key={h} className="text-right text-xs first:text-left">{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {levComp.results.map(r => {
                      const key = r.leverage === 1 ? "1x" : `${r.leverage}x`;
                      const isSelected = r.leverage === leverage;
                      return (
                        <TableRow key={r.leverage} className={isSelected ? "bg-green-500/5" : ""}>
                          <TableCell className="font-medium" style={{ color: LEV_COLORS[key] }}>
                            {key} {isSelected && <Badge variant="secondary" className="ml-1 text-[9px] py-0 px-1.5">selected</Badge>}
                          </TableCell>
                          <TableCell className={`text-right ${r.marginCalled ? "text-red-400" : ""}`}>{r.marginCalled ? "Wiped" : fmt$(r.finalL)}</TableCell>
                          <TableCell className={`text-right ${r.lCAGR >= 0 ? "text-green-400" : "text-red-400"}`}>{pct(r.lCAGR)}</TableCell>
                          <TableCell className="text-right text-red-400">{pctA(r.maxDdL)}</TableCell>
                          <TableCell className="text-right text-purple-400">{r.lSharpe.toFixed(2)}</TableCell>
                          <TableCell className="text-right text-amber-400">{fmt$(r.totalInterest)}</TableCell>
                          <TableCell className="text-right">
                            {r.marginCalled
                              ? <Badge variant="destructive" className="text-[10px]">Margin Call</Badge>
                              : <Badge variant="secondary" className="text-[10px] text-green-400">OK</Badge>}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </TabsContent>

            {/* Table */}
            <TabsContent value="table">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Year-by-Year Data</CardTitle>
                <CardDescription>Full backtest output for {tickerInfo.ticker} across the selected period.</CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      {["Year", tickerInfo.ticker, "Borrowed", "Interest", "Cumul. Int.", "1x Value", `${levLabel} Equity`, `${levLabel} Return`, "Eff. Lev."].map(h => (
                        <TableHead key={h} className="text-right text-xs first:text-left whitespace-nowrap">{h}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bt.rows.map(r => (
                      <TableRow key={r.year} className={r.marginCall ? "bg-red-500/5" : ""}>
                        <TableCell className={r.note ? "text-muted-foreground" : "font-medium"}>{r.year}{r.note ? "*" : ""}</TableCell>
                        <TableCell className={`text-right tabular-nums ${r.annualReturn >= 0 ? "text-green-400" : "text-red-400"}`}>{pct(r.annualReturn)}</TableCell>
                        <TableCell className="text-right tabular-nums text-purple-400">{fmt$(r.borrowed)}</TableCell>
                        <TableCell className="text-right tabular-nums text-amber-400">{fmt$(r.annualInterest)}</TableCell>
                        <TableCell className="text-right tabular-nums text-amber-400/70">{fmt$(r.cumInterest)}</TableCell>
                        <TableCell className="text-right tabular-nums text-blue-400">{fmt$(r.uEquity)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${r.marginCall ? "text-red-400 font-semibold" : "text-green-400"}`}>
                          {r.marginCall ? "MARGIN CALL" : fmt$(r.lEquity)}
                        </TableCell>
                        <TableCell className={`text-right tabular-nums ${r.lReturn >= 0 ? "text-green-400" : "text-red-400"}`}>{pct(r.lReturn)}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{r.leverage > 99 ? "---" : `${r.leverage.toFixed(2)}x`}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </TabsContent>

          </Card>
        </Tabs>

        {/* Footer */}
        <p className="text-center text-xs text-muted-foreground/60 pb-4">
          Data from Yahoo Finance (adjusted close, dividends reinvested) · Annual returns computed Dec-to-Dec · * = partial year ·
          Interest calculated annually on borrowed amount · Rebalanced to target leverage each year · Not financial advice
        </p>
      </div>
    </div>
  );
}
