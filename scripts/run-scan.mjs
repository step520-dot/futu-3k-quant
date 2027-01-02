import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchEarningsDate,
  fetchSymbolHistory,
  fetchUsdHkdRate,
  mapWithConcurrency,
} from './lib/marketData.mjs';
import {
  analyzeStock,
  calcEMA,
  calcReturnPct,
  evaluateMarketRegime,
  round2,
} from './lib/quantEngine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WATCHLIST_PATH = path.join(ROOT_DIR, 'watchlist.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'public', 'data', 'scan.json');

function summarizeIndex(data) {
  const closes = data.bars.map((b) => b.close);
  const ema20Arr = calcEMA(closes, 20);
  const ema50Arr = calcEMA(closes, 50);
  const price = data.preMarketPrice || data.livePrice || closes[closes.length - 1];
  const prevClose = data.prevClose || closes[closes.length - 2] || price;
  const changePct = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;

  return {
    price,
    changePct,
    ema20: ema20Arr[ema20Arr.length - 1] ?? price,
    ema50: ema50Arr[ema50Arr.length - 1] ?? price,
    return20d: calcReturnPct(closes, 20),
  };
}

async function main() {
  console.log('🚀 開始執行 HK$3,000 富途美股每日盤前量化掃描（V2 減頻低吸＋財報避雷版）...');
  const rawWatchlist = await fs.readFile(WATCHLIST_PATH, 'utf8');
  const watchlist = JSON.parse(rawWatchlist);

  // Step 1: Fetch core market regime benchmarks (QQQ, SPY, ^VIX) and USD/HKD
  const [qqqRaw, spyRaw, vixRaw, usdHkd] = await Promise.all([
    fetchSymbolHistory('QQQ'),
    fetchSymbolHistory('SPY'),
    fetchSymbolHistory('^VIX'),
    fetchUsdHkdRate(),
  ]);

  const qqqSummary = summarizeIndex(qqqRaw);
  const spySummary = summarizeIndex(spyRaw);
  const vixSummary = summarizeIndex(vixRaw);

  const marketRegime = evaluateMarketRegime({
    qqq: qqqSummary,
    spy: spySummary,
    vix: vixSummary,
  });

  console.log(
    `📊 大市環境：${marketRegime.label} (QQQ $${round2(qqqSummary.price)}, SPY $${round2(spySummary.price)}, VIX ${round2(vixSummary.price)}, USD/HKD ${usdHkd})`
  );

  // Reuse already-fetched QQQ and SPY to save requests
  const prefetched = new Map([
    ['QQQ', qqqRaw],
    ['SPY', spyRaw],
  ]);

  const defaultCapitalHkd = 3000;
  const defaultCapitalUsd = round2(defaultCapitalHkd / usdHkd);
  const defaultHalfBudgetUsd = round2(defaultCapitalUsd / 2);

  // Step 2: Fetch history + real upcoming earnings date and score all watchlist symbols
  const scannedRaw = await mapWithConcurrency(watchlist, 4, async (item) => {
    const [history, earnings] = await Promise.all([
      prefetched.get(item.symbol) || fetchSymbolHistory(item.symbol),
      fetchEarningsDate(item.symbol),
    ]);
    const analysis = analyzeStock({
      meta: item,
      bars: history.bars,
      livePrice: history.livePrice,
      prevClose: history.prevClose,
      preMarketPrice: history.preMarketPrice,
      preMarketChangePct: history.preMarketChangePct,
      spyReturn20d: spySummary.return20d,
      marketRegime,
      defaultBudgetUsd: defaultHalfBudgetUsd,
      maxStopLossPct: 0.09,
      earningsDaysAway: earnings.earningsDaysAway,
      earningsDate: earnings.earningsDate,
    });
    if (!analysis) {
      throw new Error(`Insufficient bar history for ${item.symbol}`);
    }
    return analysis;
  });

  const stocks = [];
  const failedSymbols = [];
  for (const entry of scannedRaw) {
    if (entry && !entry.error) {
      stocks.push(entry);
    } else {
      failedSymbols.push(entry?.item?.symbol || 'UNKNOWN');
      console.warn(`⚠️ 略過 ${entry?.item?.symbol}: ${entry?.error}`);
    }
  }

  // Sort by verdict priority then descending score
  const verdictWeight = { BUY: 3, WATCH: 2, AVOID: 1 };
  stocks.sort((a, b) => {
    const wDiff = (verdictWeight[b.verdict] || 0) - (verdictWeight[a.verdict] || 0);
    if (wDiff !== 0) return wDiff;
    return b.score - a.score;
  });

  const topPicks = stocks.filter((s) => s.verdict === 'BUY').slice(0, 3);

  const now = new Date();
  const hktTimeStr = new Intl.DateTimeFormat('zh-HK', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const output = {
    generatedAt: now.toISOString(),
    generatedAtHkt: `${hktTimeStr} HKT`,
    usdHkd,
    defaultCapitalHkd,
    defaultCapitalUsd,
    marketRegime,
    summary: {
      totalScanned: stocks.length,
      buyCount: stocks.filter((s) => s.verdict === 'BUY').length,
      watchCount: stocks.filter((s) => s.verdict === 'WATCH').length,
      avoidCount: stocks.filter((s) => s.verdict === 'AVOID').length,
      topSymbols: topPicks.map((s) => s.symbol),
      failedSymbols,
    },
    topPicks: topPicks.map((s) => s.symbol),
    stocks,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf8');

  console.log(
    `✅ 掃描完成！共分析 ${stocks.length} 隻美股，今日適合開倉：${topPicks.map((s) => `${s.symbol}(${s.score}分)`).join(', ') || '無（觀望）'}`
  );
  console.log(`💾 結果已寫入：${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('❌ 盤前掃描執行失敗:', err);
  process.exit(1);
});
