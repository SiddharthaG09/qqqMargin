import { useState, useRef, useEffect, useCallback } from "react";
import { Search, Loader2, X, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { searchTickers, POPULAR } from "@/lib/finance";

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export default function TickerSearch({ current, onSelect, loading }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);

  const doSearch = useCallback(
    debounce(async (q) => {
      if (!q.trim()) { setResults([]); setSearching(false); return; }
      setSearching(true);
      try {
        const r = await searchTickers(q);
        setResults(r);
      } catch {
        setResults([]);
      }
      setSearching(false);
    }, 300),
    []
  );

  useEffect(() => {
    doSearch(query);
  }, [query, doSearch]);

  // Close dropdown on click outside
  useEffect(() => {
    function handleClick(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target) &&
          inputRef.current && !inputRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  function handleSelect(ticker) {
    setQuery("");
    setResults([]);
    setOpen(false);
    onSelect(ticker);
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="h-4 w-4" /> Select Ticker
            </CardTitle>
            <CardDescription>Search any US stock or ETF, or pick from popular choices below</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <Badge variant="outline" className="text-sm font-bold">
              {current.ticker}
            </Badge>
            <span className="text-xs text-muted-foreground hidden sm:inline max-w-48 truncate">{current.name}</span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Search input */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            placeholder="Search by ticker or company name..."
            className="w-full rounded-lg border bg-background px-10 py-2.5 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus:ring-2 focus:ring-ring focus:ring-offset-2"
          />
          {query && (
            <button onClick={() => { setQuery(""); setResults([]); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
          {searching && (
            <Loader2 className="absolute right-9 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />
          )}

          {/* Dropdown results */}
          {open && results.length > 0 && (
            <div ref={dropdownRef} className="absolute z-50 mt-1 w-full rounded-lg border bg-popover shadow-xl max-h-64 overflow-auto">
              {results.map(r => (
                <button
                  key={r.symbol}
                  onClick={() => handleSelect(r.symbol)}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-sm hover:bg-muted transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-semibold text-foreground shrink-0">{r.symbol}</span>
                    <span className="text-muted-foreground truncate text-xs">{r.name}</span>
                  </div>
                  <Badge variant="secondary" className="text-[10px] shrink-0 ml-2">{r.type}</Badge>
                </button>
              ))}
            </div>
          )}
        </div>

        <Separator />

        {/* Popular presets */}
        <div className="space-y-3">
          {Object.entries(POPULAR).map(([category, tickers]) => (
            <div key={category}>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium mb-2">{category}</p>
              <div className="flex flex-wrap gap-1.5">
                {tickers.map(t => (
                  <button
                    key={t}
                    onClick={() => handleSelect(t)}
                    disabled={loading}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer
                      ${t === current.ticker
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground"
                      } disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
