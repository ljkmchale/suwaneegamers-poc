"use client";

import { ChartNoAxesCombined, Search, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { AuctionCandle, AuctionHistory, PriceTiming, TimingSide } from "@/lib/foreverAuctionHistory";
import { auctionDateLabel, averagePrice, dailyChange, latestQuote, movingAverage, type AuctionItem, type AuctionMarketData } from "./auctionMarketData";
import type { SampleCandle } from "./sampleMarket";
import styles from "./economy.module.css";

function Coins({ copper }: { copper: number }) {
  const gold = Math.floor(copper / 10000);
  const silver = Math.floor(copper / 100) % 100;
  const remainder = copper % 100;
  return <span className={styles.coins}>
    {gold > 0 && <span>{gold}<abbr title="gold">g</abbr></span>}
    {(gold > 0 || silver > 0) && <span>{silver}<abbr title="silver">s</abbr></span>}
    <span>{remainder}<abbr title="copper">c</abbr></span>
  </span>;
}

// The scheduled pull runs at :31 past every hour (Blizzard publishes its snapshot at about :26), so an
// open page re-reads the market at :32, plus up to 45 seconds of spread so tabs do not all arrive at once.
const REFRESH_MINUTE = 32;
const REFRESH_SPREAD_SECONDS = 45;
// A tab that was hidden catches up on return if its data is older than this.
const STALE_MS = 30 * 60_000;

/** Milliseconds until the next :32 past the hour. */
export function msUntilNextRefresh(now = new Date(), random = Math.random()) {
  const next = new Date(now);
  next.setMinutes(REFRESH_MINUTE, Math.floor(random * REFRESH_SPREAD_SECONDS), 0);
  if (next <= now) next.setHours(next.getHours() + 1);
  return next.getTime() - now.getTime();
}

const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 ? "am" : "pm"}`;
const windowLabel = (start: number) => `${hourLabel(start)}–${hourLabel((start + 3) % 24)}`;
const signed = (pct: number) => `${pct > 0 ? "+" : ""}${Math.round(pct)}%`;

function timingLine(kind: "Buy" | "Sell", side: TimingSide | undefined) {
  if (!side) return <p><strong data-side={kind.toLowerCase()}>{kind}</strong> <span className={styles.timingNone}>no steady time</span></p>;
  const when = [side.day?.slice(0, 3), side.hour === undefined ? undefined : windowLabel(side.hour)].filter(Boolean).join(" · ");
  const detail = [
    side.hour === undefined ? undefined : `around ${windowLabel(side.hour)} ET it usually sits ${Math.abs(Math.round(side.hourPct ?? 0))}% ${(side.hourPct ?? 0) < 0 ? "below" : "above"} that day's typical price`,
    side.day === undefined ? undefined : `${side.day}s usually sit ${Math.abs(Math.round(side.dayPct ?? 0))}% ${(side.dayPct ?? 0) < 0 ? "below" : "above"} the surrounding week`,
  ].filter(Boolean).join("; ");
  return <p title={detail}><strong data-side={kind.toLowerCase()}>{kind}</strong> {when}</p>;
}

function Timing({ timing }: { timing: PriceTiming }) {
  if (!timing.buy && !timing.sell) {
    return <div className={styles.timing} aria-label="Buy and sell timing">
      <span className={styles.timingNote}>No reliable best time to buy or sell — this price doesn&apos;t follow a steady daily pattern in the last {timing.spanDays} days.</span>
    </div>;
  }
  return <div className={styles.timing} aria-label="Buy and sell timing">
    {timingLine("Buy", timing.buy)}
    {timingLine("Sell", timing.sell)}
    <small>Eastern time · last {timing.spanDays} days, each hour compared with its own day · only patterns that held up</small>
  </div>;
}

function Change({ value }: { value: number | null | undefined }) {
  if (value == null) return <span aria-label="Daily change unavailable">—</span>;
  return <span className={styles.change} data-direction={value >= 0 ? "up" : "down"}>
    {value > 0 && "+"}{value.toFixed(1)}%
  </span>;
}

function Buyout({ item, days, showDate = false, lowest = false }: { item: AuctionItem; days: readonly string[]; showDate?: boolean; lowest?: boolean }) {
  const quote = latestQuote(item);
  if (!quote) return <span>—</span>;
  const stale = quote.index < days.length - 1;
  const date = auctionDateLabel(days[quote.index]);
  return <span className={styles.buyout} title={stale ? `Last observed ${date}` : undefined}>
    <Coins copper={lowest ? item.lowestBuyout ?? quote.price : quote.price} />
    {stale && showDate && <small>Last seen {date}</small>}
  </span>;
}

function priceScale(low: number, high: number) {
  if (low > 0 && high / low >= 5) {
    const start = Math.floor(Math.log10(low));
    const end = Math.ceil(Math.log10(high));
    const levels = Array.from({ length: end - start + 1 }, (_, index) => 10 ** (start + index))
      .flatMap(unit => [unit, unit * 2, unit * 5]);
    const ticks = levels.slice(levels.findLastIndex(level => level <= low), levels.findIndex(level => level >= high) + 1).reverse();
    const ceiling = Math.log(ticks[0]);
    const floor = Math.log(ticks[ticks.length - 1]);
    return { ticks, logarithmic: true, yPosition: (price: number) => (ceiling - Math.log(price)) * 100 / (ceiling - floor) };
  }
  const targetStep = Math.max(1, (high - low) / 4);
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = ([1, 2, 5, 10].find(value => value * magnitude >= targetStep) ?? 10) * magnitude;
  const floor = Math.max(0, Math.floor((low - step / 2) / step) * step);
  const ceiling = Math.ceil((high + step / 2) / step) * step;
  const ticks = Array.from({ length: (ceiling - floor) / step + 1 }, (_, index) => ceiling - index * step);
  return { ticks, logarithmic: false, yPosition: (price: number) => (ceiling - price) * 100 / (ceiling - floor) };
}

const averagePeriods = [5, 10] as const;
type AveragePeriod = typeof averagePeriods[number];
type ChartRange = 3 | 7 | 30;

function PriceGrid({ scale }: { scale: ReturnType<typeof priceScale> }) {
  return scale.ticks.map(tick => <div key={tick} className={styles.gridLine} aria-hidden="true" style={{ top: `${scale.yPosition(tick)}%` }}>
    <span><Coins copper={tick} /></span>
  </div>);
}

function PriceTrace({ values, scale, kind }: {
  values: readonly (number | null)[];
  scale: ReturnType<typeof priceScale>;
  kind: AveragePeriod | "median";
}) {
  return values.map((value, index) => {
    const previous = values[index - 1];
    if (value == null || previous == null) return null;
    const fromX = `${(index - .5) * 100 / values.length}%`;
    const toX = `${(index + .5) * 100 / values.length}%`;
    const fromY = `${scale.yPosition(previous)}%`;
    const toY = `${scale.yPosition(value)}%`;
    return <span key={index} className={styles.trace} data-trace={kind} aria-hidden="true"
      style={{ clipPath: `polygon(${fromX} calc(${fromY} - 1px), ${toX} calc(${toY} - 1px), ${toX} calc(${toY} + 1px), ${fromX} calc(${fromY} + 1px))` }} />;
  });
}

function ChartDates({ labels, active }: { labels: readonly string[]; active: number }) {
  const last = labels.length - 1;
  const mid = Math.round(last / 2);
  return <div className={styles.dates} aria-hidden="true">
    {labels.map((label, index) => {
      if (last > 7 && index !== last && index !== mid && index % 6 !== 0) return null;
      return <span key={label} data-active={index === active}
        data-minor={index !== 0 && index !== last && index !== mid}
        data-edge={last > 7 ? index === 0 ? "start" : index === last ? "end" : undefined : undefined}
        style={{ left: `${(index + .5) * 100 / labels.length}%` }}>{label}</span>;
    })}
  </div>;
}

function CandlePriceHistory({ series, dates, days, averages }: {
  series: readonly (AuctionCandle | null)[];
  dates: readonly string[];
  days: ChartRange;
  averages: ReadonlyMap<AveragePeriod, readonly (number | null)[]>;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number>();
  const [focusedIndex, setFocusedIndex] = useState<number>();
  const [pinnedIndex, setPinnedIndex] = useState<number>();
  const candleButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const range = series.slice(-days);
  const first = Math.max(0, range.findIndex(candle => candle !== null));
  const candles = range.slice(first);
  const labels = dates.slice(-candles.length).map(auctionDateLabel);
  const count = candles.length;
  const mostRecent = candles.findLastIndex(candle => candle !== null);
  const activeIndex = pinnedIndex ?? hoveredIndex ?? focusedIndex ?? mostRecent;
  const active = candles[activeIndex];
  const visibleAverages = Array.from(averages, ([period, values]) => [period, values.slice(-count)] as const);
  const averageValues = visibleAverages.flatMap(([, values]) => values.filter(value => value !== null));
  const observed = candles.filter(candle => candle !== null);
  if (!observed.length) return <p className={styles.empty}>No prices were recorded in this range.</p>;
  const low = Math.min(...observed.map(candle => candle.low), ...averageValues);
  const high = Math.max(...observed.map(candle => candle.high), ...averageValues);
  const scale = priceScale(low, high);
  const { yPosition } = scale;
  const xPosition = (index: number) => (index + .5) * 100 / count;
  const closeChange = active ? (active.close / active.open - 1) * 100 : null;
  // Today's candle is still forming: its last reading is the current price, not a close. Earlier days keep "close".
  const closeName = (index: number) => index === count - 1 ? "now" : "close";

  return <>
    <div className={styles.chart}>
      <div className={styles.chartReadout}>
        <div className={styles.chartDate}>
          <strong>{labels[activeIndex]}</strong>
          {closeChange === null ? <span>No price recorded</span> : <span className={styles.change} data-direction={closeChange < 0 ? "down" : "up"}>
            {closeChange > 0 ? "+" : ""}{closeChange.toFixed(1)}%
          </span>}
          {pinnedIndex !== undefined && <button type="button" className={styles.unpin} onClick={() => setPinnedIndex(undefined)}>Unpin date</button>}
        </div>
        {active && <dl className={styles.ohlc}>{(["open", "high", "low", "close"] as const).map(field => <div key={field}>
          <dt>{field === "close" ? closeName(activeIndex) : field}</dt><dd><Coins copper={active[field]} /></dd>
        </div>)}</dl>}
      </div>
      <div className={styles.plot} role="group" aria-label="Daily buyout candles. Use arrow keys to inspect and Enter to pin a date."
        onPointerLeave={() => setHoveredIndex(undefined)}>
        <PriceGrid scale={scale} />
        {visibleAverages.map(([period, values]) => <PriceTrace key={period} values={values} scale={scale} kind={period} />)}
        <div className={styles.crosshair} aria-hidden="true" style={{ left: `${xPosition(activeIndex)}%` }} />
        {active && <div className={styles.crosshairPrice} aria-hidden="true" style={{ top: `${yPosition(active.close)}%` }}>
          <span className={styles.priceMarker}><Coins copper={active.close} /></span>
        </div>}
        {candles.map((candle, index) => {
          const date = labels[index];
          const top = candle ? yPosition(Math.max(candle.open, candle.close)) : 0;
          const bottom = candle ? yPosition(Math.min(candle.open, candle.close)) : 0;
          return <button key={date} ref={node => { candleButtons.current[index] = node; }} type="button"
            className={styles.candle} style={{ left: `${index * 100 / count}%`, width: `${100 / count}%` }}
            data-direction={candle && candle.close < candle.open ? "down" : candle && candle.close > candle.open ? "up" : "flat"} data-active={index === activeIndex}
            aria-label={candle ? `${date}, open ${candle.open}, high ${candle.high}, low ${candle.low}, ${closeName(index)} ${candle.close} copper per unit` : `${date}, no price recorded`}
            aria-pressed={pinnedIndex === index}
            tabIndex={index === (focusedIndex ?? mostRecent) ? 0 : -1}
            onPointerEnter={event => { if (event.pointerType === "mouse") setHoveredIndex(index); }}
            onClick={() => setPinnedIndex(current => current === index ? undefined : index)}
            onFocus={() => setFocusedIndex(index)} onBlur={() => setFocusedIndex(undefined)}
            onKeyDown={event => {
              const offsets: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: count - 1 };
              if (event.key === "Escape") setPinnedIndex(undefined);
              const destination = offsets[event.key];
              if (typeof destination !== "number") return;
              event.preventDefault();
              setPinnedIndex(undefined);
              setHoveredIndex(undefined);
              candleButtons.current[Math.max(0, Math.min(count - 1, destination))]?.focus();
            }}
          >
            {candle && <>
              <span className={styles.wick} aria-hidden="true" style={{ top: `${yPosition(candle.high)}%`, bottom: `${100 - yPosition(candle.low)}%` }} />
              <span className={styles.candleBody} aria-hidden="true" style={{ top: `${top}%`, height: `${bottom - top}%` }} />
            </>}
          </button>;
        })}
      </div>
      <ChartDates labels={labels} active={activeIndex} />
      <div className={styles.chartCaption}>
        <span>{observed.length} {observed.length === 1 ? "day" : "days"} with prices · Hover or tap a candle to inspect</span>
        {scale.logarithmic && <span>Log price scale</span>}
      </div>
    </div>
    <details className={styles.historyValues}>
      <summary>View daily prices</summary>
      <dl>{candles.map((candle, index) => <div key={labels[index]}><dt>{labels[index]}</dt>
        <dd>{candle ? <Coins copper={candle.close} /> : "No price"}</dd></div>)}</dl>
    </details>
  </>;
}

function ScanPriceHistory({ item, dates, averages }: {
  item: AuctionItem;
  dates: readonly string[];
  averages: ReadonlyMap<AveragePeriod, readonly (number | null)[]>;
}) {
  const [inspected, setInspected] = useState<number>();
  const prices = item.prices.slice(-dates.length);
  const available = prices.filter(price => price !== null);
  if (!available.length) return <p className={styles.empty}>No prices were recorded in this range.</p>;

  const index = inspected ?? prices.findLastIndex(price => price !== null);
  const active = prices[index];
  const visibleAverages = Array.from(averages, ([period, values]) => [period, values.slice(-dates.length)] as const);
  const averageValues = visibleAverages.flatMap(([, values]) => values.filter(value => value !== null));
  const scale = priceScale(Math.min(...available, ...averageValues), Math.max(...available, ...averageValues));
  const { yPosition } = scale;

  return <>
    <div className={`${styles.chart} ${styles.scanChart}`}>
      <div className={styles.chartReadout}>
        <div className={styles.chartDate}>
          <strong>{auctionDateLabel(dates[index])}</strong>
          <span>{active == null ? "No price recorded" : <Coins copper={active} />}</span>
        </div>
      </div>
      <div className={styles.plot} role="group" aria-label="Daily scanned median buyout" onPointerLeave={() => setInspected(undefined)}>
        <PriceGrid scale={scale} />
        <PriceTrace values={prices} scale={scale} kind="median" />
        {visibleAverages.map(([period, values]) => <PriceTrace key={period} values={values} scale={scale} kind={period} />)}
        {active != null && <div className={styles.crosshairPrice} aria-hidden="true" style={{ top: `${yPosition(active)}%` }}>
          <span className={styles.priceMarker}><Coins copper={active} /></span>
        </div>}
        {prices.map((price, day) => <button key={dates[day]} type="button" className={styles.candle} data-active={day === index}
          style={{ left: `${day * 100 / dates.length}%`, width: `${100 / dates.length}%` }}
          aria-label={`${auctionDateLabel(dates[day])}, ${price == null ? "no price recorded" : `${price} copper per unit`}`}
          onClick={() => setInspected(day)} onFocus={() => setInspected(day)}
          onPointerEnter={event => { if (event.pointerType === "mouse") setInspected(day); }}>
          {price != null && <span className={styles.scanPoint} aria-hidden="true" style={{ top: `${yPosition(price)}%` }} />}
        </button>)}
      </div>
      <ChartDates labels={dates.map(auctionDateLabel)} active={index} />
      {scale.logarithmic && <div className={styles.chartCaption}>Log price scale</div>}
    </div>
    <details className={styles.historyValues}>
      <summary>View daily prices</summary>
      <dl>{dates.map((date, day) => <div key={date}><dt>{auctionDateLabel(date)}</dt>
        <dd>{prices[day] == null ? "No price" : <Coins copper={prices[day]} />}</dd></div>)}</dl>
    </details>
  </>;
}

type Sort = "catalog" | "price-low" | "price-high" | "rising";
const catalogPageSize = 25;
const marketTabs = [{ id: "chart", label: "Price chart", icon: ChartNoAxesCombined }, { id: "catalog", label: "Find items", icon: Search }] as const;
type MarketTab = typeof marketTabs[number]["id"];

export function AuctionMarket({ storageKey, watchlistEndpoint, changesEndpoint, market, sampleCandles, historyEndpoint, initialHistory }: {
  storageKey: string;
  /** Server-side watchlist so the list follows the member across devices; local storage is the fallback. */
  watchlistEndpoint?: string;
  /** Median 24-hour change for the ticker and the selected item, from each item's own price history. */
  changesEndpoint?: string;
  market: AuctionMarketData;
  sampleCandles?: Readonly<Record<string, readonly SampleCandle[]>>;
  historyEndpoint?: string;
  initialHistory?: { itemId: string; data: AuctionHistory };
}) {
  const [saved, setSaved] = useState<string[]>([]);
  const [medianChanges, setMedianChanges] = useState<Record<string, number | null>>({});
  const [storageReady, setStorageReady] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [synced, setSynced] = useState(false);
  const router = useRouter();
  const isLive = market.source !== "sample";

  // Keep an open tab current: re-read the server data just after each scheduled pull while the tab is
  // visible, and catch up right away when a long-hidden tab becomes visible again.
  useEffect(() => {
    if (!isLive) return;
    let last = Date.now();
    let timer: number;
    const refresh = () => {
      if (document.visibilityState === "visible") { last = Date.now(); router.refresh(); }
    };
    const arm = () => {
      timer = window.setTimeout(() => { refresh(); arm(); }, msUntilNextRefresh());
    };
    arm();
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - last >= STALE_MS) refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [isLive, router]);
  const [watchOnly, setWatchOnly] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<Sort>("catalog");
  const [catalogPage, setCatalogPage] = useState(0);
  const [days, setDays] = useState<ChartRange>(30);
  const [shownAverages, setShownAverages] = useState<readonly AveragePeriod[]>(averagePeriods);
  const [archive, setArchive] = useState<{ itemId: string; data: AuctionHistory }>();
  const [tab, setTab] = useState<MarketTab>("chart");
  const tabButtons = useRef<Partial<Record<MarketTab, HTMLButtonElement | null>>>({});
  const tableScroll = useRef<HTMLDivElement>(null);
  const quotesView = useRef<HTMLDivElement>(null);
  const quotesCopy = useRef<HTMLDivElement>(null);
  // How many repeats of the watched list the marquee track holds (at least two, more for short lists).
  const [tickerCopies, setTickerCopies] = useState(2);

  useEffect(() => {
    const syncedKey = `${storageKey}:synced`;
    let local: string[] = [];
    let wasSynced = false;
    try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(value)) local = [...new Set(value.filter((id): id is string => typeof id === "string"))];
      wasSynced = localStorage.getItem(syncedKey) === "1";
    } catch {
      // Storage unavailable or unreadable: start empty and rely on the server list.
      setStorageAvailable(false);
    }
    setSaved(local);
    if (!watchlistEndpoint) { setStorageReady(true); return; }

    const controller = new AbortController();
    fetch(watchlistEndpoint, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ ids: string[] | null }> : Promise.reject(new Error("watchlist unavailable")))
      .then(async ({ ids }) => {
        // Once this browser has synced, the server copy is the truth (so removals on another
        // device stick). The first time, merge this browser's older list into the account's.
        const merged = ids && wasSynced ? ids : [...new Set([...(ids ?? []), ...local])];
        setSaved(merged);
        try { localStorage.setItem(storageKey, JSON.stringify(merged)); } catch { /* keep going without local copy */ }
        if (!ids || merged.length !== ids.length) {
          const saved = await fetch(watchlistEndpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: merged }), signal: controller.signal });
          if (!saved.ok) throw new Error("watchlist save failed");
        }
        try { localStorage.setItem(syncedKey, "1"); } catch { /* optional */ }
        setSynced(true);
      })
      .catch(() => { /* Offline or signed out: the local list keeps working. */ })
      .finally(() => { if (!controller.signal.aborted) setStorageReady(true); });
    return () => controller.abort();
  }, [storageKey, watchlistEndpoint]);

  function showHistory(item: AuctionItem) {
    setSelectedId(item.id);
    if (tab === "catalog") {
      setTab("chart");
      tabButtons.current.chart?.focus();
    }
  }

  function showCatalog() {
    // Start from the whole catalog: a leftover search, category or sort would otherwise keep filtering it.
    setWatchOnly(false);
    setQuery("");
    setCategory("");
    setSort("catalog");
    setCatalogPage(0);
    setTab("catalog");
    tabButtons.current.catalog?.focus();
  }

  function toggleWatch(id: string) {
    const next = saved.includes(id) ? saved.filter(entry => entry !== id) : [...saved, id];
    setSaved(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setStorageAvailable(true);
    } catch {
      setStorageAvailable(false);
    }
    if (watchlistEndpoint) {
      fetch(watchlistEndpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: next }) })
        .then(response => setSynced(response.ok)).catch(() => setSynced(false));
    }
  }

  function watchButton(item: AuctionItem, labeled = false) {
    const watched = saved.includes(item.id);
    return <button type="button" className={styles.watchButton} aria-label={`Watch ${item.name}`} aria-pressed={watched} disabled={!storageReady} onClick={() => toggleWatch(item.id)}>
      <Star size={17} fill={watched ? "currentColor" : "none"} aria-hidden="true" />
      {labeled && <span>{watched ? "Watching" : "Watch item"}</span>}
    </button>;
  }

  const search = query.trim().toLowerCase();
  const isSample = market.source === "sample";
  // Until an item is picked, show the first one being watched; Medium Leather is only the fallback.
  const firstWatched = saved.map(id => market.items.find(item => item.id === id)).find(item => item);
  const featured = firstWatched ?? market.items.find(item => item.id === "2319") ?? market.items[0];
  const selected = market.items.find(item => item.id === selectedId) ?? featured;
  const activeItemId = selected?.id;
  const hasInitialHistory = activeItemId === initialHistory?.itemId;
  useEffect(() => {
    if (!historyEndpoint || !activeItemId || hasInitialHistory) return;
    const controller = new AbortController();
    fetch(`${historyEndpoint}?item=${encodeURIComponent(activeItemId)}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() as Promise<{ history?: AuctionHistory }> : null)
      .then(response => {
        if (!controller.signal.aborted && response?.history) setArchive({ itemId: activeItemId, data: response.history });
      }).catch(() => { /* The local snapshots remain available when the public archive is unreachable. */ });
    return () => controller.abort();
  }, [activeItemId, hasInitialHistory, historyEndpoint]);
  const archiveHistory = archive?.itemId === activeItemId ? archive?.data : undefined;
  const history = hasInitialHistory ? initialHistory?.data : archiveHistory;
  const current = selected && latestQuote(selected);
  const archivedCandles = history && market.days.map((day, index) => {
    const candle = history.candles[day];
    const close = selected?.prices[index];
    if (candle && close != null && current?.index === index && (selected?.observedAt ?? 0) > history.latestAt) {
      return { ...candle, high: Math.max(candle.high, close), low: Math.min(candle.low, close), close };
    }
    return candle ?? (close == null ? null : { open: close, high: close, low: close, close });
  });
  const candleSeries = (selected && sampleCandles?.[selected.id]) || archivedCandles;
  const categories = [...new Set(market.items.map(item => item.category))].sort();
  const savedIds = new Set(saved);
  const items = market.items.filter(item => (!watchOnly || savedIds.has(item.id)) && (!categories.includes(category) || category === item.category) && item.name.toLowerCase().includes(search));
  const quotePrice = (item: AuctionItem) => item.lowestBuyout ?? latestQuote(item)?.price;
  if (sort === "price-low") items.sort((a, b) => (quotePrice(a) ?? Infinity) - (quotePrice(b) ?? Infinity));
  if (sort === "price-high") items.sort((a, b) => (quotePrice(b) ?? 0) - (quotePrice(a) ?? 0));
  if (sort === "rising") items.sort((a, b) => (dailyChange(b) ?? -Infinity) - (dailyChange(a) ?? -Infinity));
  const dailyPrices = candleSeries?.map(candle => candle?.close ?? null) ?? selected?.prices ?? [];
  const average = averagePrice(dailyPrices.slice(-7));
  const averages = new Map(shownAverages.map(period => [period, movingAverage(dailyPrices, period)]));
  const watchedItems = new Map(market.items.filter(item => savedIds.has(item.id)).map(item => [item.id, item]));
  const tickerItems = saved.flatMap(id => watchedItems.get(id) ?? []);

  // The ticker and the panel show the median, so their change is the median's change over 24 hours.
  const changeIds = [...new Set([...tickerItems.map(item => item.id), ...(selected ? [selected.id] : [])])].filter(id => /^\d+$/.test(id)).slice(0, 40);
  const changeKey = changeIds.join(",");
  useEffect(() => {
    if (!changesEndpoint || !changeKey) return;
    const controller = new AbortController();
    fetch(`${changesEndpoint}?items=${changeKey}`, { signal: controller.signal, cache: "no-store" })
      .then(response => response.ok ? response.json() as Promise<{ changes?: Record<string, number | null> }> : null)
      .then(response => { if (!controller.signal.aborted && response?.changes) setMedianChanges(previous => ({ ...previous, ...response.changes })); })
      .catch(() => { /* The change shows a dash until the next try. */ });
    return () => controller.abort();
  }, [changesEndpoint, changeKey, market]);
  const medianChange = (item: AuctionItem) => changesEndpoint ? medianChanges[item.id] ?? null : dailyChange(item);
  const pageCount = Math.ceil(items.length / catalogPageSize);
  const visiblePage = Math.max(0, Math.min(catalogPage, pageCount - 1));
  const firstRow = visiblePage * catalogPageSize;
  const visibleItems = items.slice(firstRow, firstRow + catalogPageSize);
  // A new page (or a new search/sort) should start at the top of the scrolling list.
  useEffect(() => { tableScroll.current?.scrollTo?.({ top: 0 }); }, [visiblePage, search, category, sort, watchOnly]);
  // The ticker always scrolls. Repeat the list enough times that the track is at least one view-width
  // longer than the distance it travels, so a short list still loops seamlessly with no gap.
  const watchedCount = tickerItems.length;
  useEffect(() => {
    const view = quotesView.current;
    const copy = quotesCopy.current;
    if (!view || !copy || typeof ResizeObserver === "undefined") return;
    const measure = new ResizeObserver(() => {
      const width = copy.scrollWidth;
      setTickerCopies(width > 0 ? Math.min(40, Math.max(2, Math.ceil(view.clientWidth / width) + 1)) : 2);
    });
    measure.observe(view);
    measure.observe(copy);
    return () => measure.disconnect();
  }, [watchedCount]);
  const priceLabel = isSample ? "Lowest listed buyout" : "Latest scanned median / unit";
  const tickerQuotes = (duplicate: boolean) => tickerItems.map(item => <button key={item.id} type="button" tabIndex={duplicate ? -1 : undefined}
    aria-pressed={duplicate ? undefined : selected?.id === item.id} data-selected={selected?.id === item.id} onClick={() => showHistory(item)}>
    <span className={styles.quoteName}>{item.name}</span>
    {/* The percentage is the change in the median, so show the median beside it (the panel and chart use it too). */}
    <span className={styles.quotePrice}><Buyout item={item} days={market.days} /><Change value={medianChange(item)} /></span>
  </button>);
  return <div className={`${styles.shell} ${styles.market}`}>
    <div className={styles.workspace}>
      <div className={styles.workspaceHeader}>
        <div className={styles.tabs} role="tablist" aria-label="Auction market">
          {marketTabs.map(({ id, label, icon: Icon }, index) => <button key={id} ref={node => { tabButtons.current[id] = node; }}
            type="button" id={`market-tab-${id}`} role="tab" aria-controls={`market-panel-${id}`} aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)} onKeyDown={event => {
              const destinations: Record<string, number> = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 };
              const next = marketTabs[destinations[event.key]];
              if (!next) return;
              event.preventDefault();
              setTab(next.id);
              tabButtons.current[next.id]?.focus();
            }}><Icon size={18} aria-hidden="true" />{label}</button>)}
        </div>
        <section className={styles.ticker} aria-label="Your auction price ticker">
          {tickerItems.length > 0 ? <div ref={quotesView} className={styles.quotes} data-scrolling="true">
            <div className={styles.quotesTrack} style={{ "--ticker-duration": `${Math.max(24, tickerItems.length * 6)}s`, "--ticker-shift": `${-100 / tickerCopies}%` } as CSSProperties}>
              <div ref={quotesCopy} className={styles.quotesCopy}>{tickerQuotes(false)}</div>
              {/* Extra copies make the loop seamless; assistive tech and keyboard users only get the first. */}
              {Array.from({ length: tickerCopies - 1 }, (_, index) => <div key={index} className={styles.quotesCopy} aria-hidden="true">{tickerQuotes(true)}</div>)}
            </div>
          </div> : <div className={styles.tickerEmpty}>
            {!storageReady ? <span>Loading your ticker…</span> : <>
              <span>{saved.length > 0 ? "No prices available for your watched items." : "Watch items to see their prices here."}</span>
              <button type="button" onClick={showCatalog}>Find items</button>
            </>}
          </div>}
        </section>
      </div>
      <section className={styles.history} role="tabpanel" id="market-panel-chart" aria-labelledby="market-tab-chart" hidden={tab !== "chart"}>
        {!selected ? <p className={styles.empty}>No item prices were recorded in the last 30 days.</p> : <>
        <div className={styles.panelHeader}>
          <div><p className={styles.kicker}>{selected.category}</p><h2>{selected.name}</h2></div>
          {history?.timing && <Timing timing={history.timing} />}
          {watchButton(selected, true)}
        </div>
        <dl className={styles.metrics} data-live={!isSample}>
          {!isSample && <div><dt>Lowest buyout / unit</dt><dd><Buyout item={selected} days={market.days} lowest showDate /></dd></div>}
          <div><dt>{priceLabel}</dt><dd><Buyout item={selected} days={market.days} /> {isSample && <small>per unit</small>}</dd></div>
          <div><dt>{isSample ? "24-hour change" : "Change since yesterday"}</dt><dd><Change value={medianChange(selected)} /></dd></div>
          <div><dt>7-day average</dt><dd>{average === undefined ? "—" : <Coins copper={average} />}</dd></div>
          <div><dt>{isSample ? "Units listed" : "Units in latest observation"}</dt><dd>{current ? selected.units.toLocaleString("en-US") : "—"}</dd></div>
        </dl>
        <div className={styles.chartHeader}>
          <h3>Buyout history</h3>
          <div className={styles.chartControls}>
          <div className={styles.views} role="group" aria-label="Moving average lines">
            {averagePeriods.map(period => <button key={period} type="button" className={styles.averageToggle} data-trace={period}
              aria-pressed={shownAverages.includes(period)}
              onClick={() => setShownAverages(current => current.includes(period) ? current.filter(value => value !== period) : [...current, period])}>
              <span aria-hidden="true" />{period}-day avg
            </button>)}
          </div>
          <div className={styles.views} role="group" aria-label="Price history range">
            {([3, 7, 30] as const).map(range => <button key={range} type="button" aria-pressed={days === range} onClick={() => setDays(range)}>{range} days</button>)}
          </div>
          </div>
        </div>
        {candleSeries
          ? <CandlePriceHistory key={`${selected.id}:${days}:${market.days.at(-1)}`} series={candleSeries} dates={market.days} days={days} averages={averages} />
          : <ScanPriceHistory key={`${selected.id}:${days}:${market.days.at(-1)}`} item={selected} dates={market.days.slice(-days)} averages={averages} />}
        {isSample && <p className={styles.note}>Candles use simulated intraday prices.</p>}
        {!isSample && !candleSeries && <p className={styles.note}>Each point is the latest observed median buyout per unit for that day. Missing observations are left blank.</p>}
        </>}
      </section>

      <section className={styles.catalog} role="tabpanel" id="market-panel-catalog" aria-labelledby="market-tab-catalog" hidden={tab !== "catalog"}>
        <div className={styles.panelHeader}>
          <div className={styles.views} role="group" aria-label="Item views">
            <button type="button" aria-pressed={!watchOnly} onClick={() => { setWatchOnly(false); setCatalogPage(0); }}>All items</button>
            <button type="button" aria-pressed={watchOnly} onClick={() => { setWatchOnly(true); setCatalogPage(0); }}>Watchlist ({watchedItems.size})</button>
          </div>
        </div>
        <div className={styles.filters}>
          <label className={styles.search}><Search size={18} aria-hidden="true" /><input type="search" aria-label="Search items" placeholder="Search items" value={query}
            onChange={event => { setQuery(event.target.value); setCatalogPage(0); }} /></label>
          <select aria-label="Category" value={categories.includes(category) ? category : ""} onChange={event => { setCategory(event.target.value); setCatalogPage(0); }}>
            <option value="">All categories</option>{categories.map(name => <option key={name}>{name}</option>)}
          </select>
          <select aria-label="Sort items" value={sort} onChange={event => { setSort(event.target.value as Sort); setCatalogPage(0); }}>
            <option value="catalog">{isSample ? "Featured order" : "Item name"}</option><option value="price-low">Lowest price first</option><option value="price-high">Highest price first</option><option value="rising">Biggest daily gains</option>
          </select>
        </div>
        <p className={styles.note} role="status">{synced ? "Your watchlist is saved to your account and follows you across devices." : storageAvailable ? "Your watchlist is saved in this browser." : "Browser storage is unavailable. Watchlist changes last until you leave this page."}</p>
        {items.length ? <div ref={tableScroll} className={styles.tableScroll} role="region" aria-label="Auction item prices" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Item</th><th scope="col">{isSample ? "Buyout / unit" : "Lowest / unit"}</th><th scope="col">{isSample ? "24h" : "Lowest change"}</th><th scope="col">Watch</th></tr></thead>
            <tbody>{visibleItems.map(item => <tr key={item.id} data-selected={selected?.id === item.id}>
              <th scope="row"><button type="button" className={styles.item} onClick={() => showHistory(item)}>{item.name}<small>{item.category}</small></button></th>
              <td><Buyout item={item} days={market.days} showDate lowest /></td><td><Change value={dailyChange(item)} /></td><td>{watchButton(item)}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className={styles.empty} role="status">{watchOnly && watchedItems.size === 0 ? "No watched items have prices in this view." : "No items match your search and category."}</p>}
        {pageCount > 1 && <div className={`${styles.views} ${styles.pagination}`}>
          <button type="button" disabled={visiblePage === 0} onClick={() => setCatalogPage(visiblePage - 1)}>Previous</button>
          <span role="status">{firstRow + 1}–{firstRow + visibleItems.length} of {items.length.toLocaleString("en-US")}</span>
          <button type="button" disabled={visiblePage === pageCount - 1} onClick={() => setCatalogPage(visiblePage + 1)}>Next</button>
        </div>}
      </section>
    </div>
  </div>;
}
