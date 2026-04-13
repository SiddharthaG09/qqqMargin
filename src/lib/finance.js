// ── Hardcoded QQQ fallback (1999–2025) ────────────────────────────────────────
const QQQ_DATA = [
  { year: 1999, ret:  1.0230, note: "IPO yr" },
  { year: 2000, ret: -0.3683 },
  { year: 2001, ret: -0.3271 },
  { year: 2002, ret: -0.3760 },
  { year: 2003, ret:  0.5003 },
  { year: 2004, ret:  0.1074 },
  { year: 2005, ret:  0.0152 },
  { year: 2006, ret:  0.0698 },
  { year: 2007, ret:  0.1888 },
  { year: 2008, ret: -0.4173 },
  { year: 2009, ret:  0.5472 },
  { year: 2010, ret:  0.1922 },
  { year: 2011, ret:  0.0269 },
  { year: 2012, ret:  0.1812 },
  { year: 2013, ret:  0.3657 },
  { year: 2014, ret:  0.1918 },
  { year: 2015, ret:  0.0945 },
  { year: 2016, ret:  0.0623 },
  { year: 2017, ret:  0.3266 },
  { year: 2018, ret: -0.0012 },
  { year: 2019, ret:  0.3896 },
  { year: 2020, ret:  0.4758 },
  { year: 2021, ret:  0.2727 },
  { year: 2022, ret: -0.3258 },
  { year: 2023, ret:  0.5485 },
  { year: 2024, ret:  0.2490 },
  { year: 2025, ret: -0.0510, note: "est." },
];

// ── In-memory cache ──────────────────────────────────────────────────────────
const cache = new Map();
cache.set("QQQ", { ticker: "QQQ", name: "Invesco QQQ Trust", data: QQQ_DATA });

// ── Fetch historical data from Yahoo Finance via Vite proxy ──────────────────
export async function fetchTickerData(ticker) {
  const sym = ticker.toUpperCase().trim();
  if (cache.has(sym)) return cache.get(sym);

  const url = `/api/yahoo/v8/finance/chart/${encodeURIComponent(sym)}?range=max&interval=1mo&includeAdjustedClose=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not fetch data for ${sym} (${res.status})`);

  const json = await res.json();
  const result = json.chart?.result?.[0];
  if (!result) throw new Error(`No data found for "${sym}". Check the ticker symbol.`);

  const timestamps = result.timestamp || [];
  const adjclose = result.indicators?.adjclose?.[0]?.adjclose
    || result.indicators?.quote?.[0]?.close
    || [];

  if (timestamps.length < 2) throw new Error(`Not enough historical data for ${sym}.`);

  // Group adjusted close by year → month
  const byYear = {};
  for (let i = 0; i < timestamps.length; i++) {
    if (adjclose[i] == null) continue;
    const d = new Date(timestamps[i] * 1000);
    const year = d.getFullYear();
    const month = d.getMonth();
    if (!byYear[year]) byYear[year] = {};
    byYear[year][month] = adjclose[i];
  }

  // Annual returns: last available close of each year vs previous year
  const years = Object.keys(byYear).map(Number).sort();
  const data = [];

  for (let i = 1; i < years.length; i++) {
    const prevMonths = Object.keys(byYear[years[i - 1]]).map(Number).sort();
    const currMonths = Object.keys(byYear[years[i]]).map(Number).sort();

    const prevClose = byYear[years[i - 1]][prevMonths[prevMonths.length - 1]];
    const currClose = byYear[years[i]][currMonths[currMonths.length - 1]];

    if (prevClose > 0 && currClose != null) {
      const isPartial = currMonths[currMonths.length - 1] < 11;
      data.push({
        year: years[i],
        ret: (currClose / prevClose) - 1,
        note: isPartial ? "YTD" : null,
      });
    }
  }

  if (data.length === 0) throw new Error(`Could not compute annual returns for ${sym}.`);

  const name = result.meta?.longName || result.meta?.shortName || sym;
  const entry = { ticker: sym, name, data };
  cache.set(sym, entry);
  return entry;
}

// ── Search tickers via Yahoo Finance ─────────────────────────────────────────
export async function searchTickers(query) {
  if (!query || query.length < 1) return [];

  const url = `/api/yahoo/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0&enableFuzzyQuery=false`;
  const res = await fetch(url);
  if (!res.ok) return [];

  const json = await res.json();
  return (json.quotes || [])
    .filter(q => ["EQUITY", "ETF"].includes(q.quoteType))
    .slice(0, 8)
    .map(q => ({
      symbol: q.symbol,
      name: q.shortname || q.longname || q.symbol,
      type: q.quoteType,
      exchange: q.exchDisp || q.exchange,
    }));
}

// ── Defaults ─────────────────────────────────────────────────────────────────
export function getDefaultData() {
  return cache.get("QQQ");
}

export const POPULAR = {
  "Index ETFs": ["SPY", "QQQ", "DIA", "IWM", "VTI", "VOO"],
  "Sector ETFs": ["XLK", "XLF", "XLE", "XLV", "XLC", "XLRE"],
  "Leveraged": ["TQQQ", "SQQQ", "SPXL", "UPRO", "SOXL"],
  "Mega-Cap": ["AAPL", "MSFT", "GOOGL", "AMZN", "NVDA", "META", "TSLA"],
  "Blue Chips": ["BRK-B", "JPM", "V", "JNJ", "WMT", "PG", "UNH", "HD"],
};
