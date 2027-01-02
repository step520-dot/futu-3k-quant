/**
 * Yahoo Finance public JSON fetcher for daily 6-month OHLCV, pre-market prices, VIX, and USD/HKD.
 * Uses native Node.js 20+ fetch — zero paid API keys required.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function fetchJsonWithRetry(url, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const targetUrl =
        attempt % 2 === 1 ? url.replace('query1.finance.yahoo.com', 'query2.finance.yahoo.com') : url;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${targetUrl}`);
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

function formatDateYmd(unixSeconds) {
  const d = new Date(unixSeconds * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Fetches 6 months of daily OHLCV bars plus latest intraday/pre-market quote if available.
 */
export async function fetchSymbolHistory(symbol) {
  const encoded = encodeURIComponent(symbol);
  const dailyUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=6mo&interval=1d&includePrePost=true`;

  const json = await fetchJsonWithRetry(dailyUrl);
  const result = json?.chart?.result?.[0];
  if (!result) {
    throw new Error(`No Yahoo Finance chart data for ${symbol}`);
  }

  const meta = result.meta || {};
  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const bars = [];
  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i];
    const high = highs[i];
    const low = lows[i];
    const open = opens[i];
    if (
      typeof close === 'number' &&
      !Number.isNaN(close) &&
      typeof high === 'number' &&
      typeof low === 'number'
    ) {
      bars.push({
        date: formatDateYmd(timestamps[i]),
        timestamp: timestamps[i],
        open: typeof open === 'number' ? open : close,
        high,
        low,
        close,
        volume: typeof volumes[i] === 'number' ? volumes[i] : 0,
      });
    }
  }

  const regularPrice = meta.regularMarketPrice ?? bars[bars.length - 1]?.close ?? null;
  const lastBarClose = bars[bars.length - 1]?.close ?? regularPrice;
  const prevBarClose = bars.length >= 2 ? bars[bars.length - 2].close : lastBarClose;
  // On range=6mo, Yahoo's chartPreviousClose is 6 months ago — always prefer previous trading day's close
  const prevClose = meta.previousClose ?? prevBarClose;

  let preMarketPrice = null;
  let preMarketChangePct = null;

  // For individual US stocks & ETFs (skip ^VIX and FX), also inspect 1d/5m pre/post extended bars
  if (!symbol.startsWith('^') && !symbol.endsWith('=X')) {
    try {
      const intradayUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=1d&interval=5m&includePrePost=true`;
      const intraJson = await fetchJsonWithRetry(intradayUrl, 1);
      const intraRes = intraJson?.chart?.result?.[0];
      const intraMeta = intraRes?.meta || {};
      const prePeriod = intraMeta.currentTradingPeriod?.pre;
      const regularPeriod = intraMeta.currentTradingPeriod?.regular;
      const nowSec = Math.floor(Date.now() / 1000);

      // Check if we are currently in US pre-market window
      if (prePeriod && nowSec >= prePeriod.start && nowSec < (regularPeriod?.start ?? prePeriod.end)) {
        const iTs = intraRes.timestamp || [];
        const iCloses = intraRes.indicators?.quote?.[0]?.close || [];
        for (let j = iTs.length - 1; j >= 0; j--) {
          if (iTs[j] >= prePeriod.start && typeof iCloses[j] === 'number' && !Number.isNaN(iCloses[j])) {
            preMarketPrice = iCloses[j];
            if (regularPrice > 0) {
              preMarketChangePct = ((preMarketPrice - regularPrice) / regularPrice) * 100;
            }
            break;
          }
        }
      }
    } catch {
      // Non-fatal: fall back cleanly to regular market price
    }
  }

  return {
    symbol,
    bars,
    livePrice: regularPrice,
    prevClose,
    preMarketPrice,
    preMarketChangePct,
    exchangeName: meta.exchangeName || 'US',
    marketTime: meta.regularMarketTime || null,
  };
}

export async function fetchUsdHkdRate() {
  try {
    const res = await fetchSymbolHistory('HKD=X');
    if (res.livePrice && res.livePrice > 7.5 && res.livePrice < 8.1) {
      return Math.round(res.livePrice * 1000) / 1000;
    }
  } catch {
    // Fallback to HKD peg midpoint
  }
  return 7.78;
}

const NON_EARNINGS_ETFS = new Set(['QQQ', 'SPY', 'SMH', 'GLD', 'XLK', 'XLV', 'XLE', 'XLF', 'XLI', 'VOO', 'VTI']);

/**
 * Parses an earnings date string (e.g. "Feb 04, 2027", "2027-02-04", "Earnings announcement* for AMZN: Feb 04, 2027")
 * into { earningsDate: 'YYYY-MM-DD', earningsDaysAway: number } relative to `now`.
 */
export function parseEarningsDateText(rawText, now = new Date()) {
  if (!rawText || typeof rawText !== 'string') {
    return { earningsDate: null, earningsDaysAway: null };
  }
  const isoMatch = rawText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const usMatch = rawText.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i
  );

  let parsed = null;
  if (isoMatch) {
    parsed = new Date(`${isoMatch[1]}T00:00:00Z`);
  } else if (usMatch) {
    parsed = new Date(`${usMatch[1]} ${usMatch[2]}, ${usMatch[3]} UTC`);
  }
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return { earningsDate: null, earningsDaysAway: null };
  }

  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const d = String(parsed.getUTCDate()).padStart(2, '0');
  const earningsDate = `${y}-${m}-${d}`;

  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.UTC(y, parsed.getUTCMonth(), parsed.getUTCDate());
  const earningsDaysAway = Math.round((targetUtc - todayUtc) / 86400000);
  if (earningsDaysAway < -1 || earningsDaysAway > 180) {
    return { earningsDate: null, earningsDaysAway: null };
  }
  return { earningsDate, earningsDaysAway };
}

/**
 * Fetches upcoming earnings date for individual US stocks from Nasdaq's public JSON endpoint.
 * Non-fatal: gracefully returns nulls if unavailable or if symbol is an ETF/index.
 */
export async function fetchEarningsDate(symbol) {
  const sym = String(symbol || '').toUpperCase();
  if (!sym || sym.startsWith('^') || sym.endsWith('=X') || NON_EARNINGS_ETFS.has(sym)) {
    return { earningsDate: null, earningsDaysAway: null };
  }

  const headers = {
    'User-Agent': USER_AGENT,
    Accept: 'application/json, text/plain, */*',
    Origin: 'https://www.nasdaq.com',
    Referer: 'https://www.nasdaq.com/',
  };

  // Source 1: Nasdaq analyst earnings-date endpoint
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://api.nasdaq.com/api/analyst/${encodeURIComponent(sym)}/earnings-date`,
      { headers, signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const announcement = json?.data?.announcement || '';
      const parsed = parseEarningsDateText(announcement);
      if (parsed.earningsDate) return parsed;
    }
  } catch {
    // Fall through to summary endpoint
  }

  // Source 2: Nasdaq quote summary endpoint
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://api.nasdaq.com/api/quote/${encodeURIComponent(sym)}/summary?assetclass=stocks`,
      { headers, signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      const rawDate = json?.data?.summaryData?.EarningsDate?.value || '';
      const parsed = parseEarningsDateText(rawDate);
      if (parsed.earningsDate) return parsed;
    }
  } catch {
    // Non-fatal fallback
  }

  return { earningsDate: null, earningsDaysAway: null };
}

/**
 * Concurrency-limited batch runner to be polite to Yahoo Finance endpoints.
 */
export async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        results[idx] = await fn(items[idx], idx);
      } catch (err) {
        results[idx] = { error: err?.message || String(err), item: items[idx] };
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
