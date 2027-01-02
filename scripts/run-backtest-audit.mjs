import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeStock,
  calcEMA,
  calcReturnPct,
  calculateFutuFee,
  calculateFutuOrderPlan,
  evaluateMarketRegime,
  round2,
  round4,
} from './lib/quantEngine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WATCHLIST_PATH = path.join(ROOT_DIR, 'watchlist.json');
const REPORT_PATH = path.join(ROOT_DIR, 'public', 'data', 'backtest-report.json');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const REPLACEMENT_CANDIDATES = [
  { symbol: 'XLV', name: '醫療保健板塊 ETF', sector: '防禦醫療' },
  { symbol: 'LLY', name: '禮來 (GLP-1醫療龍頭)', sector: '防禦醫療' },
  { symbol: 'XLE', name: '能源板塊 ETF', sector: '週期能源' },
  { symbol: 'XLF', name: '金融板塊 ETF', sector: '金融銀行' },
  { symbol: 'JPM', name: '摩根大通', sector: '金融銀行' },
  { symbol: 'GLD', name: '黃金 ETF', sector: '避險商品' },
  { symbol: 'COST', name: '好市多 (必需消費)', sector: '必需消費' },
  { symbol: 'XLI', name: '工業板塊 ETF', sector: '工業基建' },
];

async function fetchYahooBars(symbol, period1Unix, period2Unix) {
  const encoded = encodeURIComponent(symbol);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?period1=${period1Unix}&period2=${period2Unix}&interval=1d`;
  let lastErr;
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      const targetUrl =
        attempt % 2 === 1 ? url.replace('query1.finance.yahoo.com', 'query2.finance.yahoo.com') : url;
      const res = await fetch(targetUrl, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result) throw new Error('Empty result');
      const ts = result.timestamp || [];
      const q = result.indicators?.quote?.[0] || {};
      const bars = [];
      for (let i = 0; i < ts.length; i++) {
        const c = q.close?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const o = q.open?.[i];
        if (typeof c === 'number' && !Number.isNaN(c) && typeof h === 'number' && typeof l === 'number') {
          const d = new Date(ts[i] * 1000);
          const date = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
            d.getUTCDate()
          ).padStart(2, '0')}`;
          bars.push({
            date,
            open: typeof o === 'number' && !Number.isNaN(o) ? o : c,
            high: h,
            low: l,
            close: c,
            volume: typeof q.volume?.[i] === 'number' ? q.volume[i] : 0,
          });
        }
      }
      // Deduplicate by date (keep last)
      const byDate = new Map();
      for (const b of bars) byDate.set(b.date, b);
      return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function pearson(x, y) {
  const n = Math.min(x.length, y.length);
  if (n < 10) return null;
  let sx = 0,
    sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0,
    dx = 0,
    dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = x[i] - mx;
    const vy = y[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 0 ? num / denom : 0;
}

function rankArray(arr) {
  const indexed = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array(arr.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].i] = avgRank;
    i = j + 1;
  }
  return ranks;
}

function spearman(x, y) {
  if (x.length < 10 || y.length < 10) return null;
  return pearson(rankArray(x), rankArray(y));
}

function calcRiskMetrics(equitySeries, tradingDates) {
  if (equitySeries.length < 2) return null;
  const dailyReturns = [];
  for (let i = 1; i < equitySeries.length; i++) {
    dailyReturns.push((equitySeries[i] - equitySeries[i - 1]) / equitySeries[i - 1]);
  }
  const startEq = equitySeries[0];
  const endEq = equitySeries[equitySeries.length - 1];
  const totalReturnPct = round2(((endEq - startEq) / startEq) * 100);
  const years = dailyReturns.length / 252;
  const cagrPct = round2((Math.pow(endEq / startEq, 1 / Math.max(0.25, years)) - 1) * 100);

  const mean = dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length;
  const variance =
    dailyReturns.reduce((a, r) => a + Math.pow(r - mean, 2), 0) / Math.max(1, dailyReturns.length - 1);
  const std = Math.sqrt(variance);
  const annVolPct = round2(std * Math.sqrt(252) * 100);
  const rfDaily = 0.04 / 252;
  const sharpe = std > 0 ? round2(((mean - rfDaily) / std) * Math.sqrt(252)) : 0;

  const downside = dailyReturns.filter((r) => r < 0);
  const downStd =
    downside.length > 1
      ? Math.sqrt(downside.reduce((a, r) => a + r * r, 0) / downside.length)
      : std;
  const sortino = downStd > 0 ? round2(((mean - rfDaily) / downStd) * Math.sqrt(252)) : 0;

  // Max drawdown
  let peak = equitySeries[0];
  let peakIdx = 0;
  let maxDd = 0;
  let ddPeakDate = tradingDates[0];
  let ddTroughDate = tradingDates[0];
  for (let i = 0; i < equitySeries.length; i++) {
    if (equitySeries[i] > peak) {
      peak = equitySeries[i];
      peakIdx = i;
    }
    const dd = (peak - equitySeries[i]) / peak;
    if (dd > maxDd) {
      maxDd = dd;
      ddPeakDate = tradingDates[peakIdx];
      ddTroughDate = tradingDates[i];
    }
  }
  const maxDrawdownPct = round2(maxDd * 100);
  const calmar = maxDrawdownPct > 0 ? round2(cagrPct / maxDrawdownPct) : 0;

  // Historical 1-day 95% VaR & CVaR (positive = loss)
  const sorted = [...dailyReturns].sort((a, b) => a - b);
  const idx95 = Math.max(0, Math.ceil(0.05 * sorted.length) - 1);
  const var95Pct = round2(-sorted[idx95] * 100);
  const tail = sorted.slice(0, idx95 + 1);
  const cvar95Pct = round2(-(tail.reduce((a, b) => a + b, 0) / tail.length) * 100);

  return {
    startEquityUsd: round2(startEq),
    endEquityUsd: round2(endEq),
    totalReturnPct,
    cagrPct,
    annVolPct,
    sharpe,
    sortino,
    calmar,
    maxDrawdownPct,
    ddPeakDate,
    ddTroughDate,
    var95Pct,
    cvar95Pct,
  };
}

/**
 * Exact event-driven daily backtester matching scripts/lib/quantEngine.mjs + src/utils/futuMath.js
 * Zero lookahead: evaluates indicators on day t close, executes entry/exit on day t+1 open / intraday stop.
 */
function runStrategyBacktest({
  name,
  watchlist,
  barsBySymbol,
  evalDates,
  initialCashUsd = 385.6,
  maxPositions = 2,
  maxStopLossPct = 0.07,
  breakevenTriggerPct = 0.08,
  trailingTriggerPct = 0.15,
  trailingDropPct = 0.06,
  exitOnRedWhenProfit = true,
  exitOnRedAlways = false,
  takeProfitHardCapPct = null, // null = pure trailing after +15%; e.g. 0.15 = target exit
  redRequiresBothBelow50 = false,
  forceFractionalCap = false,
  minScoreGreen = 66,
  minScoreYellow = 76,
  closeConfirmedStop = false,
  catastrophicIntradayStopPct = 0.11,
  atrStopMultiplier = 1.8,
  pullbackFilter = false,
  maxAtrPctFilter = null,
  coreQqqPct = 0, // e.g., 0.50 = 50% permanent QQQ core + 50% active swing satellite
}) {
  // Pre-build date->index lookup for every symbol
  const dateIdxMap = {};
  for (const [sym, bars] of Object.entries(barsBySymbol)) {
    const m = new Map();
    bars.forEach((b, idx) => m.set(b.date, idx));
    dateIdxMap[sym] = m;
  }

  let cash = initialCashUsd;
  let coreShares = 0;
  let totalFeesPaid = 0;
  if (coreQqqPct > 0) {
    const coreBudget = round2(initialCashUsd * coreQqqPct);
    const firstQqqIdx = dateIdxMap.QQQ?.get(evalDates[0]);
    if (firstQqqIdx !== undefined) {
      const qOpen = barsBySymbol.QQQ[firstQqqIdx].open;
      const plan = calculateFutuOrderPlan(qOpen, coreBudget, true);
      if (plan && plan.investAmountUsd + plan.estimatedBuyFeeUsd <= cash) {
        coreShares = plan.shares;
        cash -= plan.investAmountUsd + plan.estimatedBuyFeeUsd;
        totalFeesPaid += plan.estimatedBuyFeeUsd;
      }
    }
  }

  let openPositions = [];
  const closedTrades = [];
  const equityCurve = [];
  let daysWithPositions = 0;
  let regimeCounts = { GREEN: 0, YELLOW: 0, RED: 0 };

  for (let dIdx = 0; dIdx < evalDates.length; dIdx++) {
    const date = evalDates[dIdx];
    const nextDate = evalDates[dIdx + 1] || null;

    // Helper to get bar slice up to `date` (no lookahead!)
    function getSlice(sym) {
      const idx = dateIdxMap[sym]?.get(date);
      if (idx === undefined) return null;
      return barsBySymbol[sym].slice(0, idx + 1);
    }

    function getBarOn(sym, targetDate) {
      const idx = dateIdxMap[sym]?.get(targetDate);
      if (idx === undefined) return null;
      return barsBySymbol[sym][idx];
    }

    // 1. Check stop-loss / take-profit on existing positions during `date`
    const stillOpen = [];
    for (const pos of openPositions) {
      const bar = getBarOn(pos.symbol, date);
      if (!bar) {
        stillOpen.push(pos);
        continue;
      }

      let exited = false;
      const hardFloor = round2(pos.entryPrice * (1 - catastrophicIntradayStopPct));

      if (closeConfirmedStop) {
        // Only trigger intraday if catastrophic crash (>11%), otherwise wait for daily close < activeStop -> exit next open!
        if (bar.low <= hardFloor && pos.stopStage === 'INITIAL_STOP') {
          const fillPrice = round2(Math.min(bar.open, hardFloor));
          const sellFee = calculateFutuFee(pos.shares, fillPrice).totalFee;
          const proceeds = pos.shares * fillPrice - sellFee;
          cash += proceeds;
          totalFeesPaid += sellFee;
          const netPnl = proceeds - pos.costBasis;
          closedTrades.push({
            symbol: pos.symbol,
            entryDate: pos.entryDate,
            exitDate: date,
            holdDays: dIdx - pos.entryIdx,
            entryPrice: pos.entryPrice,
            exitPrice: fillPrice,
            shares: pos.shares,
            orderType: pos.orderType,
            feesUsd: round2(pos.buyFee + sellFee),
            netPnlUsd: round2(netPnl),
            netPnlPct: round2((netPnl / pos.costBasis) * 100),
            exitReason: 'CATASTROPHIC_STOP',
          });
          exited = true;
        } else if (bar.close <= pos.activeStop && nextDate) {
          const nxtBar = getBarOn(pos.symbol, nextDate);
          if (nxtBar) {
            const fillPrice = round2(nxtBar.open);
            const sellFee = calculateFutuFee(pos.shares, fillPrice).totalFee;
            const proceeds = pos.shares * fillPrice - sellFee;
            cash += proceeds;
            totalFeesPaid += sellFee;
            const netPnl = proceeds - pos.costBasis;
            closedTrades.push({
              symbol: pos.symbol,
              entryDate: pos.entryDate,
              exitDate: nextDate,
              holdDays: dIdx + 1 - pos.entryIdx,
              entryPrice: pos.entryPrice,
              exitPrice: fillPrice,
              shares: pos.shares,
              orderType: pos.orderType,
              feesUsd: round2(pos.buyFee + sellFee),
              netPnlUsd: round2(netPnl),
              netPnlPct: round2((netPnl / pos.costBasis) * 100),
              exitReason: pos.stopStage,
            });
            exited = true;
          }
        }
      } else if (bar.low <= pos.activeStop) {
        const fillPrice = round2(Math.min(bar.open, pos.activeStop));
        const sellFee = calculateFutuFee(pos.shares, fillPrice).totalFee;
        const proceeds = pos.shares * fillPrice - sellFee;
        cash += proceeds;
        totalFeesPaid += sellFee;
        const netPnl = proceeds - pos.costBasis;
        closedTrades.push({
          symbol: pos.symbol,
          entryDate: pos.entryDate,
          exitDate: date,
          holdDays: dIdx - pos.entryIdx,
          entryPrice: pos.entryPrice,
          exitPrice: fillPrice,
          shares: pos.shares,
          orderType: pos.orderType,
          feesUsd: round2(pos.buyFee + sellFee),
          netPnlUsd: round2(netPnl),
          netPnlPct: round2((netPnl / pos.costBasis) * 100),
          exitReason: pos.stopStage,
        });
        exited = true;
      }

      if (!exited && takeProfitHardCapPct !== null) {
        const targetPx = round2(pos.entryPrice * (1 + takeProfitHardCapPct));
        if (bar.high >= targetPx) {
          const fillPrice = round2(Math.max(bar.open, targetPx));
          const sellFee = calculateFutuFee(pos.shares, fillPrice).totalFee;
          const proceeds = pos.shares * fillPrice - sellFee;
          cash += proceeds;
          totalFeesPaid += sellFee;
          const netPnl = proceeds - pos.costBasis;
          closedTrades.push({
            symbol: pos.symbol,
            entryDate: pos.entryDate,
            exitDate: date,
            holdDays: dIdx - pos.entryIdx,
            entryPrice: pos.entryPrice,
            exitPrice: fillPrice,
            shares: pos.shares,
            orderType: pos.orderType,
            feesUsd: round2(pos.buyFee + sellFee),
            netPnlUsd: round2(netPnl),
            netPnlPct: round2((netPnl / pos.costBasis) * 100),
            exitReason: 'TARGET_EXIT',
          });
          exited = true;
        }
      }

      if (!exited) {
        // Update trailing peak & 3-stage stop at end of day `date` (takes effect tomorrow!)
        pos.peakPrice = Math.max(pos.peakPrice, bar.high);
        const peakGain = (pos.peakPrice - pos.entryPrice) / pos.entryPrice;
        if (peakGain >= trailingTriggerPct) {
          const trailStop = round2(pos.peakPrice * (1 - trailingDropPct));
          if (trailStop > pos.activeStop) {
            pos.activeStop = trailStop;
            pos.stopStage = 'TRAILING_STOP';
          }
        } else if (peakGain >= breakevenTriggerPct) {
          const beStop = round2(pos.entryPrice * 1.015);
          if (beStop > pos.activeStop) {
            pos.activeStop = beStop;
            pos.stopStage = 'BREAKEVEN_STOP';
          }
        }
        stillOpen.push(pos);
      }
    }
    openPositions = stillOpen;

    // 2. Compute Market Regime on `date` close
    const qqqSlice = getSlice('QQQ');
    const spySlice = getSlice('SPY');
    const vixSlice = getSlice('^VIX');
    if (!qqqSlice || !spySlice || qqqSlice.length < 55 || spySlice.length < 55) {
      equityCurve.push(cash);
      continue;
    }

    const qqqCloses = qqqSlice.map((b) => b.close);
    const spyCloses = spySlice.map((b) => b.close);
    const qqqEma20 = calcEMA(qqqCloses, 20).at(-1);
    const qqqEma50 = calcEMA(qqqCloses, 50).at(-1);
    const spyEma20 = calcEMA(spyCloses, 20).at(-1);
    const spyEma50 = calcEMA(spyCloses, 50).at(-1);
    const vixPrice = vixSlice?.at(-1)?.close ?? 18;

    let regime = evaluateMarketRegime({
      qqq: { price: qqqCloses.at(-1), changePct: 0, ema20: qqqEma20, ema50: qqqEma50 },
      spy: { price: spyCloses.at(-1), changePct: 0, ema20: spyEma20, ema50: spyEma50 },
      vix: { price: vixPrice, changePct: 0 },
    });

    if (redRequiresBothBelow50 && regime.status === 'RED' && vixPrice < 28) {
      if (qqqCloses.at(-1) >= qqqEma50 || spyCloses.at(-1) >= spyEma50) {
        regime = { ...regime, status: 'YELLOW', allowNewEntries: true, minScoreToBuy: minScoreYellow, positionScale: 0.5 };
      }
    }
    if (regime.status === 'GREEN') regime.minScoreToBuy = minScoreGreen;
    if (regime.status === 'YELLOW') regime.minScoreToBuy = minScoreYellow;

    regimeCounts[regime.status]++;

    // 3. Check RED-market exit rule (executes at next day open!)
    if (regime.status === 'RED' && nextDate && (exitOnRedWhenProfit || exitOnRedAlways)) {
      const remaining = [];
      for (const pos of openPositions) {
        const curBar = getBarOn(pos.symbol, date);
        const nxtBar = getBarOn(pos.symbol, nextDate);
        const inProfit = curBar && curBar.close > pos.entryPrice * 1.01;
        if (nxtBar && (exitOnRedAlways || (exitOnRedWhenProfit && inProfit))) {
          const fillPrice = round2(nxtBar.open);
          const sellFee = calculateFutuFee(pos.shares, fillPrice).totalFee;
          const proceeds = pos.shares * fillPrice - sellFee;
          cash += proceeds;
          totalFeesPaid += sellFee;
          const netPnl = proceeds - pos.costBasis;
          closedTrades.push({
            symbol: pos.symbol,
            entryDate: pos.entryDate,
            exitDate: nextDate,
            holdDays: dIdx + 1 - pos.entryIdx,
            entryPrice: pos.entryPrice,
            exitPrice: fillPrice,
            shares: pos.shares,
            orderType: pos.orderType,
            feesUsd: round2(pos.buyFee + sellFee),
            netPnlUsd: round2(netPnl),
            netPnlPct: round2((netPnl / pos.costBasis) * 100),
            exitReason: 'RED_MARKET_PROTECT',
          });
        } else {
          remaining.push(pos);
        }
      }
      openPositions = remaining;
    }

    // 4. Mark-to-market equity at `date` close
    let openVal = coreShares > 0 ? coreShares * qqqCloses.at(-1) : 0;
    for (const pos of openPositions) {
      const bar = getBarOn(pos.symbol, date);
      const px = bar ? bar.close : pos.entryPrice;
      openVal += pos.shares * px;
    }
    if (openPositions.length > 0 || coreShares > 0) daysWithPositions++;
    equityCurve.push(round2(cash + openVal));

    // 5. Evaluate new entries at `date` close -> execute on `nextDate` open!
    const effectiveMaxPos = regime.status === 'YELLOW' ? Math.max(1, Math.floor(maxPositions * 0.5)) : maxPositions;
    if (nextDate && regime.allowNewEntries && openPositions.length < effectiveMaxPos && cash >= 60) {
      const spyRet20 = calcReturnPct(spyCloses, 20);
      const heldSet = new Set(openPositions.map((p) => p.symbol));
      const candidates = [];

      for (const meta of watchlist) {
        if (heldSet.has(meta.symbol)) continue;
        const slice = getSlice(meta.symbol);
        if (!slice || slice.length < 55) continue;
        const analysis = analyzeStock({
          meta,
          bars: slice,
          livePrice: slice.at(-1).close,
          prevClose: slice.at(-2)?.close ?? slice.at(-1).close,
          preMarketPrice: null,
          preMarketChangePct: null,
          spyReturn20d: spyRet20,
          marketRegime: regime,
          defaultBudgetUsd: round2(cash / Math.max(1, effectiveMaxPos - openPositions.length)),
          maxStopLossPct,
        });
        if (!analysis || analysis.verdict !== 'BUY') continue;

        if (maxAtrPctFilter !== null && analysis.indicators.atrPct > maxAtrPctFilter) continue;

        // V2 Pullback-in-Uptrend filter: avoid chasing >6% above EMA20; favor healthy 0%–5.5% above EMA20
        if (pullbackFilter) {
          const distFromEma20Pct = ((analysis.price - analysis.indicators.ema20) / analysis.indicators.ema20) * 100;
          if (distFromEma20Pct > 5.5 || analysis.indicators.rsi14 > 67) continue;
          // Prefer fractional-eligible stocks whose price allows <1 share (avoids US$4 round-trip whole-share drag!)
          const estShares = (cash / Math.max(1, effectiveMaxPos - openPositions.length)) / analysis.price;
          analysis._v2Rank = analysis.score + (estShares < 1.15 ? 6 : -6) + (distFromEma20Pct <= 3.5 ? 4 : 0);
        } else {
          analysis._v2Rank = analysis.score;
        }
        candidates.push(analysis);
      }

      candidates.sort(
        (a, b) => b._v2Rank - a._v2Rank || b.indicators.relativeStrength20d - a.indicators.relativeStrength20d
      );

      const slotsToFill = effectiveMaxPos - openPositions.length;
      for (let s = 0; s < Math.min(slotsToFill, candidates.length); s++) {
        const pick = candidates[s];
        const nxtBar = getBarOn(pick.symbol, nextDate);
        if (!nxtBar || nxtBar.open <= 0) continue;

        const remainingSlots = effectiveMaxPos - openPositions.length;
        const slotBudget = round2(cash / Math.max(1, remainingSlots));
        if (slotBudget < 50) break;

        let orderPlan = calculateFutuOrderPlan(nxtBar.open, slotBudget, true);
        if (!orderPlan) continue;
        if (forceFractionalCap && orderPlan.orderType === 'whole' && orderPlan.shares === 1) {
          const sh = 0.99;
          const fee = calculateFutuFee(sh, nxtBar.open);
          orderPlan = {
            ...orderPlan,
            shares: sh,
            orderType: 'fractional',
            investAmountUsd: round2(sh * nxtBar.open),
            estimatedBuyFeeUsd: fee.totalFee,
          };
        }

        const totalCost = round2(orderPlan.investAmountUsd + orderPlan.estimatedBuyFeeUsd);
        if (totalCost > cash) continue;

        const entryPx = round2(nxtBar.open);
        const atrStop = entryPx - atrStopMultiplier * pick.indicators.atr14;
        const maxLossStop = entryPx * (1 - maxStopLossPct);
        const initialStop = round2(Math.max(atrStop, maxLossStop));

        cash -= totalCost;
        totalFeesPaid += orderPlan.estimatedBuyFeeUsd;
        openPositions.push({
          symbol: pick.symbol,
          entryDate: nextDate,
          entryIdx: dIdx + 1,
          entryPrice: entryPx,
          shares: orderPlan.shares,
          orderType: orderPlan.orderType,
          buyFee: orderPlan.estimatedBuyFeeUsd,
          costBasis: totalCost,
          activeStop: initialStop,
          stopStage: 'INITIAL_STOP',
          peakPrice: entryPx,
        });
      }
    }
  }

  // Force close any open positions on final date for clean accounting
  const finalDate = evalDates[evalDates.length - 1];
  const finalQqqIdx = dateIdxMap.QQQ?.get(finalDate);
  const finalCoreVal = coreShares > 0 && finalQqqIdx !== undefined ? coreShares * barsBySymbol.QQQ[finalQqqIdx].close : 0;
  for (const pos of openPositions) {
    const idx = dateIdxMap[pos.symbol]?.get(finalDate);
    const px = idx !== undefined ? barsBySymbol[pos.symbol][idx].close : pos.entryPrice;
    const sellFee = calculateFutuFee(pos.shares, px).totalFee;
    const proceeds = pos.shares * px - sellFee;
    cash += proceeds;
    totalFeesPaid += sellFee;
    const netPnl = proceeds - pos.costBasis;
    closedTrades.push({
      symbol: pos.symbol,
      entryDate: pos.entryDate,
      exitDate: finalDate,
      holdDays: evalDates.length - 1 - pos.entryIdx,
      entryPrice: pos.entryPrice,
      exitPrice: round2(px),
      shares: pos.shares,
      orderType: pos.orderType,
      feesUsd: round2(pos.buyFee + sellFee),
      netPnlUsd: round2(netPnl),
      netPnlPct: round2((netPnl / pos.costBasis) * 100),
      exitReason: 'END_OF_PERIOD',
    });
  }
  if (equityCurve.length > 0) {
    equityCurve[equityCurve.length - 1] = round2(cash + finalCoreVal);
  }

  const risk = calcRiskMetrics(equityCurve, evalDates);
  const wins = closedTrades.filter((t) => t.netPnlUsd > 0);
  const losses = closedTrades.filter((t) => t.netPnlUsd <= 0);
  const grossProfit = wins.reduce((a, t) => a + t.netPnlUsd, 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + t.netPnlUsd, 0));
  const profitFactor = grossLoss > 0 ? round2(grossProfit / grossLoss) : grossProfit > 0 ? 99 : 0;

  const exitBreakdown = {};
  for (const t of closedTrades) {
    if (!exitBreakdown[t.exitReason]) {
      exitBreakdown[t.exitReason] = { count: 0, wins: 0, netPnlUsd: 0 };
    }
    exitBreakdown[t.exitReason].count++;
    if (t.netPnlUsd > 0) exitBreakdown[t.exitReason].wins++;
    exitBreakdown[t.exitReason].netPnlUsd = round2(exitBreakdown[t.exitReason].netPnlUsd + t.netPnlUsd);
  }

  const fractionalTrades = closedTrades.filter((t) => t.orderType === 'fractional').length;
  const wholeTrades = closedTrades.filter((t) => t.orderType === 'whole').length;

  return {
    name,
    ...risk,
    tradeCount: closedTrades.length,
    winRatePct: closedTrades.length > 0 ? round2((wins.length / closedTrades.length) * 100) : 0,
    profitFactor,
    avgWinPct: wins.length > 0 ? round2(wins.reduce((a, t) => a + t.netPnlPct, 0) / wins.length) : 0,
    avgLossPct: losses.length > 0 ? round2(losses.reduce((a, t) => a + t.netPnlPct, 0) / losses.length) : 0,
    avgHoldDays:
      closedTrades.length > 0
        ? round2(closedTrades.reduce((a, t) => a + t.holdDays, 0) / closedTrades.length)
        : 0,
    capitalUtilizationPct: round2((daysWithPositions / Math.max(1, evalDates.length)) * 100),
    totalFeesUsd: round2(totalFeesPaid),
    feeDragPctOfInitial: round2((totalFeesPaid / initialCashUsd) * 100),
    fractionalTrades,
    wholeTrades,
    regimeCounts,
    exitBreakdown,
    topWinners: [...closedTrades].sort((a, b) => b.netPnlUsd - a.netPnlUsd).slice(0, 5),
    topLosers: [...closedTrades].sort((a, b) => a.netPnlUsd - b.netPnlUsd).slice(0, 5),
  };
}

async function main() {
  const watchlist = JSON.parse(await fs.readFile(WATCHLIST_PATH, 'utf8'));
  const period1 = Math.floor(new Date('2024-08-01T00:00:00Z').getTime() / 1000);
  const period2 = Math.floor(Date.now() / 1000);

  const allSymbols = [
    ...watchlist.map((w) => w.symbol),
    '^VIX',
    ...REPLACEMENT_CANDIDATES.map((c) => c.symbol),
  ];
  const uniqueSymbols = Array.from(new Set(allSymbols));

  console.log(`📡 Fetching 2+ years daily OHLCV for ${uniqueSymbols.length} symbols...`);
  const barsBySymbol = {};
  for (const sym of uniqueSymbols) {
    try {
      const bars = await fetchYahooBars(sym, period1, period2);
      barsBySymbol[sym] = bars;
      console.log(`  ✓ ${sym}: ${bars.length} bars (${bars[0]?.date} -> ${bars.at(-1)?.date})`);
    } catch (err) {
      console.warn(`  ✗ ${sym}: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  // Exact 2-year evaluation calendar from QQQ bars >= 2025-01-02
  const qqqBars = barsBySymbol.QQQ || [];
  const evalDates = qqqBars.filter((b) => b.date >= '2025-01-02').map((b) => b.date);
  console.log(`\n📅 Evaluation window: ${evalDates[0]} -> ${evalDates.at(-1)} (${evalDates.length} trading days)`);

  // Benchmark: Buy & Hold QQQ with exact same US$385.60 capital & Futubull fractional US$0.99 buy fee
  const initialCashUsd = 385.6;
  const qqqEvalBars = qqqBars.filter((b) => b.date >= '2025-01-02');
  const qqqEntryPx = qqqEvalBars[0].open;
  const qqqPlan = calculateFutuOrderPlan(qqqEntryPx, initialCashUsd, true);
  const qqqBuyFee = qqqPlan.estimatedBuyFeeUsd;
  const qqqShares = round4((initialCashUsd - qqqBuyFee) / qqqEntryPx);
  const qqqEquity = qqqEvalBars.map((b) => round2(qqqShares * b.close));
  const qqqBench = {
    name: 'QQQ Buy & Hold (基準)',
    ...calcRiskMetrics(qqqEquity, evalDates),
    totalFeesUsd: round2(qqqBuyFee),
    capitalUtilizationPct: 100,
  };

  // Run V1 Baseline vs 5 V2 Low-Turnover / Pullback / Close-Confirmed Stop Variants on New Watchlist
  const variants = [
    runStrategyBacktest({
      name: 'V1 原版策略（新名單・2倉・盤中7%止蝕・追突破）',
      watchlist,
      barsBySymbol,
      evalDates,
      initialCashUsd,
      maxPositions: 2,
      trailingDropPct: 0.06,
      exitOnRedWhenProfit: true,
    }),
    runStrategyBacktest({
      name: 'V2-A：回踩EMA20低吸＋收市確認止蝕(9%/2.2ATR)＋低波動篩選(ATR<=4.2%)・2倉',
      watchlist,
      barsBySymbol,
      evalDates,
      initialCashUsd,
      maxPositions: 2,
      maxStopLossPct: 0.09,
      atrStopMultiplier: 2.2,
      breakevenTriggerPct: 0.1,
      trailingTriggerPct: 0.16,
      trailingDropPct: 0.08,
      minScoreGreen: 72,
      minScoreYellow: 78,
      closeConfirmedStop: true,
      pullbackFilter: true,
      maxAtrPctFilter: 4.2,
      exitOnRedWhenProfit: true,
      forceFractionalCap: true,
    }),
    runStrategyBacktest({
      name: 'V2-B：回踩EMA20低吸＋收市確認止蝕＋低波動篩選・單倉100%集中',
      watchlist,
      barsBySymbol,
      evalDates,
      initialCashUsd,
      maxPositions: 1,
      maxStopLossPct: 0.09,
      atrStopMultiplier: 2.2,
      breakevenTriggerPct: 0.1,
      trailingTriggerPct: 0.16,
      trailingDropPct: 0.08,
      minScoreGreen: 72,
      minScoreYellow: 78,
      closeConfirmedStop: true,
      pullbackFilter: true,
      maxAtrPctFilter: 4.2,
      exitOnRedWhenProfit: true,
      forceFractionalCap: true,
    }),
    runStrategyBacktest({
      name: 'V2-C：回踩低吸＋收市確認止蝕＋唔因紅燈強賣盈倉・單倉100%集中',
      watchlist,
      barsBySymbol,
      evalDates,
      initialCashUsd,
      maxPositions: 1,
      maxStopLossPct: 0.09,
      atrStopMultiplier: 2.2,
      breakevenTriggerPct: 0.1,
      trailingTriggerPct: 0.16,
      trailingDropPct: 0.08,
      minScoreGreen: 72,
      minScoreYellow: 78,
      closeConfirmedStop: true,
      pullbackFilter: true,
      maxAtrPctFilter: 4.2,
      exitOnRedWhenProfit: false,
      forceFractionalCap: true,
    }),
    runStrategyBacktest({
      name: 'V2-D：核心衛星（50%長揸QQQ＋50%單倉V2回踩波段）',
      watchlist,
      barsBySymbol,
      evalDates,
      initialCashUsd,
      coreQqqPct: 0.5,
      maxPositions: 1,
      maxStopLossPct: 0.09,
      atrStopMultiplier: 2.2,
      breakevenTriggerPct: 0.1,
      trailingTriggerPct: 0.16,
      trailingDropPct: 0.08,
      minScoreGreen: 72,
      minScoreYellow: 78,
      closeConfirmedStop: true,
      pullbackFilter: true,
      maxAtrPctFilter: 4.2,
      exitOnRedWhenProfit: false,
      forceFractionalCap: true,
    }),
    runStrategyBacktest({
      name: 'V2-E：V2回踩低吸＋收市確認止蝕(10%/2.5ATR)＋10%移動止蝕(不限低波動)・單倉',
      watchlist,
      barsBySymbol,
      evalDates,
      initialCashUsd,
      maxPositions: 1,
      maxStopLossPct: 0.1,
      atrStopMultiplier: 2.5,
      breakevenTriggerPct: 0.12,
      trailingTriggerPct: 0.18,
      trailingDropPct: 0.1,
      minScoreGreen: 74,
      minScoreYellow: 80,
      closeConfirmedStop: true,
      pullbackFilter: true,
      maxAtrPctFilter: null,
      exitOnRedWhenProfit: false,
      forceFractionalCap: true,
    }),
  ];

  // === PART 3: 2-YEAR CORRELATION & SECTOR ROTATION ANALYSIS ===
  const returnSeries = {};
  const perfStats = {};
  for (const sym of uniqueSymbols) {
    if (sym === '^VIX') continue;
    const bars = (barsBySymbol[sym] || []).filter((b) => b.date >= '2025-01-02');
    if (bars.length < 100) continue;
    const byDate = new Map();
    for (let i = 1; i < bars.length; i++) {
      byDate.set(bars[i].date, (bars[i].close - bars[i - 1].close) / bars[i - 1].close);
    }
    returnSeries[sym] = byDate;

    const closes = bars.map((b) => b.close);
    const ret2y = round2(((closes.at(-1) - closes[0]) / closes[0]) * 100);
    const ret60d = closes.length > 60 ? round2(((closes.at(-1) - closes.at(-61)) / closes.at(-61)) * 100) : null;
    const ret20d = closes.length > 20 ? round2(((closes.at(-1) - closes.at(-21)) / closes.at(-21)) * 100) : null;
    const rets = Array.from(byDate.values());
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const std = Math.sqrt(rets.reduce((a, r) => a + Math.pow(r - mean, 2), 0) / (rets.length - 1));
    perfStats[sym] = {
      lastPrice: round2(closes.at(-1)),
      ret2yPct: ret2y,
      ret60dPct: ret60d,
      ret20dPct: ret20d,
      annVolPct: round2(std * Math.sqrt(252) * 100),
      sharpe2y: std > 0 ? round2(((mean - 0.04 / 252) / std) * Math.sqrt(252)) : 0,
    };
  }

  function pairCorr(s1, s2) {
    const m1 = returnSeries[s1];
    const m2 = returnSeries[s2];
    if (!m1 || !m2) return { pearson: null, spearman: null };
    const x = [],
      y = [];
    for (const [d, v1] of m1.entries()) {
      if (m2.has(d)) {
        x.push(v1);
        y.push(m2.get(d));
      }
    }
    return {
      pearson: round2(pearson(x, y)),
      spearman: round2(spearman(x, y)),
    };
  }

  const wlSymbols = watchlist.map((w) => w.symbol).filter((s) => returnSeries[s]);
  const highCorrPairs = [];
  let sumAllPairCorr = 0;
  let countAllPairs = 0;
  for (let i = 0; i < wlSymbols.length; i++) {
    for (let j = i + 1; j < wlSymbols.length; j++) {
      const c = pairCorr(wlSymbols[i], wlSymbols[j]);
      if (c.pearson !== null) {
        sumAllPairCorr += c.pearson;
        countAllPairs++;
        if (c.pearson >= 0.65) {
          highCorrPairs.push({ a: wlSymbols[i], b: wlSymbols[j], pearson: c.pearson, spearman: c.spearman });
        }
      }
    }
  }
  highCorrPairs.sort((a, b) => b.pearson - a.pearson);

  const aiChipGroup = ['SMH', 'NVDA', 'AMD', 'AVGO', 'TSM'];
  let aiSum = 0,
    aiCnt = 0;
  for (let i = 0; i < aiChipGroup.length; i++) {
    for (let j = i + 1; j < aiChipGroup.length; j++) {
      const c = pairCorr(aiChipGroup[i], aiChipGroup[j]);
      if (c.pearson !== null) {
        aiSum += c.pearson;
        aiCnt++;
      }
    }
  }

  // Average correlation of each watchlist stock to QQQ & SMH
  const watchlistAudit = watchlist.map((w) => ({
    ...w,
    corrQQQ: pairCorr(w.symbol, 'QQQ').pearson,
    corrSMH: pairCorr(w.symbol, 'SMH').pearson,
    ...(perfStats[w.symbol] || {}),
  }));

  const candidateAudit = REPLACEMENT_CANDIDATES.map((c) => ({
    ...c,
    corrQQQ: pairCorr(c.symbol, 'QQQ').pearson,
    corrSMH: pairCorr(c.symbol, 'SMH').pearson,
    ...(perfStats[c.symbol] || {}),
  }));

  const report = {
    generatedAt: new Date().toISOString(),
    window: { start: evalDates[0], end: evalDates.at(-1), tradingDays: evalDates.length },
    initialCapitalUsd: initialCashUsd,
    benchmarkQQQ: qqqBench,
    strategyVariants: variants,
    correlationAudit: {
      watchlistAvgPairwiseCorr: round2(sumAllPairCorr / Math.max(1, countAllPairs)),
      aiChipClusterAvgCorr: round2(aiSum / Math.max(1, aiCnt)),
      pairsAbove065Count: highCorrPairs.length,
      topCorrelatedPairs: highCorrPairs.slice(0, 15),
      watchlistStats: watchlistAudit,
      replacementCandidates: candidateAudit,
    },
  };

  await fs.writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log('\n================ BACKTEST SUMMARY (2 YEARS vs QQQ) ================');
  console.log(JSON.stringify(qqqBench, null, 2));
  for (const v of variants) {
    const { topWinners, topLosers, ...compact } = v;
    console.log(JSON.stringify(compact, null, 2));
  }
  console.log('\n================ CORRELATION & SECTOR ROTATION AUDIT ================');
  console.log(JSON.stringify(report.correlationAudit, null, 2));
}

main().catch((err) => {
  console.error('Backtest audit failed:', err);
  process.exit(1);
});
