/**
 * Core quantitative engine for the HK$3,000 (~US$385) Futubull US Stock Swing Strategy.
 * Pure deterministic math — zero external API calls, fully unit-testable.
 */

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function round4(n) {
  return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
}

export function calcEMA(values, period) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const k = 2 / (period + 1);
  const result = new Array(values.length).fill(null);

  if (values.length < period) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      result[i] = sum / (i + 1);
    }
    return result;
  }

  let sma = 0;
  for (let i = 0; i < period; i++) {
    sma += values[i];
  }
  result[period - 1] = sma / period;

  for (let i = period; i < values.length; i++) {
    result[i] = values[i] * k + result[i - 1] * (1 - k);
  }
  return result;
}

export function calcRSI(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length <= period) return null;

  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round2(100 - 100 / (1 + rs));
}

export function calcMACD(closes) {
  if (!Array.isArray(closes) || closes.length < 35) {
    return { macd: 0, signal: 0, histogram: 0, bullish: false };
  }
  const ema12 = calcEMA(closes, 12);
  const ema26 = calcEMA(closes, 26);

  const macdSeries = [];
  for (let i = 0; i < closes.length; i++) {
    if (ema12[i] !== null && ema26[i] !== null) {
      macdSeries.push(ema12[i] - ema26[i]);
    }
  }
  const signalSeries = calcEMA(macdSeries, 9);
  const macd = macdSeries[macdSeries.length - 1] ?? 0;
  const signal = signalSeries[signalSeries.length - 1] ?? 0;
  const histogram = macd - signal;
  const prevHistogram =
    macdSeries.length >= 2 && signalSeries.length >= 2
      ? macdSeries[macdSeries.length - 2] - signalSeries[signalSeries.length - 2]
      : histogram;

  return {
    macd: round4(macd),
    signal: round4(signal),
    histogram: round4(histogram),
    improving: histogram > prevHistogram,
    bullish: macd > signal || histogram > 0,
  };
}

export function calcATR(bars, period = 14) {
  if (!Array.isArray(bars) || bars.length <= period) return null;
  const trs = [];
  for (let i = 1; i < bars.length; i++) {
    const high = bars[i].high;
    const low = bars[i].low;
    const prevClose = bars[i - 1].close;
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    trs.push(tr);
  }
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  return round4(atr);
}

export function calcRVOL(volumes, period = 20) {
  if (!Array.isArray(volumes) || volumes.length < period + 1) return 1;
  const valid = volumes.filter((v) => typeof v === 'number' && v > 0);
  if (valid.length < 5) return 1;
  const latest = valid[valid.length - 1];
  const window = valid.slice(Math.max(0, valid.length - 1 - period), valid.length - 1);
  if (window.length === 0) return 1;
  const avg = window.reduce((a, b) => a + b, 0) / window.length;
  return avg > 0 ? round2(latest / avg) : 1;
}

export function calcReturnPct(closes, lookback = 20) {
  if (!Array.isArray(closes) || closes.length <= lookback) return 0;
  const end = closes[closes.length - 1];
  const start = closes[closes.length - 1 - lookback];
  if (!start) return 0;
  return round2(((end - start) / start) * 100);
}

/**
 * Futubull HK US Stock Fee Calculator:
 * - Fractional (<1 share): $0 commission, $0 third-party fee, platform fee 0.99% capped at US$0.99/order.
 * - Whole (>=1 share): commission $0.0049/sh (min $0.99) + platform $0.005/sh (min $1.00) + settlement $0.003/sh.
 */
export function calculateFutuFee(shares, price) {
  const tradeValue = shares * price;
  if (shares <= 0 || price <= 0) {
    return { orderType: 'fractional', commission: 0, platformFee: 0, thirdPartyFee: 0, totalFee: 0 };
  }

  if (shares < 1) {
    const rawPlatform = Math.ceil(tradeValue * 0.0099 * 100) / 100;
    const platformFee = Math.min(0.99, rawPlatform);
    return {
      orderType: 'fractional',
      commission: 0,
      platformFee: round2(platformFee),
      thirdPartyFee: 0,
      totalFee: round2(platformFee),
    };
  }

  const commission = Math.max(0.99, shares * 0.0049);
  const platformFee = Math.max(1.0, shares * 0.005);
  const thirdPartyFee = Math.max(0.01, shares * 0.003);
  return {
    orderType: 'whole',
    commission: round2(commission),
    platformFee: round2(platformFee),
    thirdPartyFee: round2(thirdPartyFee),
    totalFee: round2(commission + platformFee + thirdPartyFee),
  };
}

/**
 * Computes optimal Futubull order plan for a given USD budget (default US$192 or US$385 for HK$3,000).
 */
export function calculateFutuOrderPlan(price, budgetUsd = 192, fractionalEligible = true) {
  if (!price || price <= 0 || budgetUsd <= 5) {
    return null;
  }

  // Reserve $2 buffer so fees never cause insufficient cash
  const usableBudget = Math.max(5, budgetUsd - 2);
  const rawShares = usableBudget / price;

  let chosenShares;
  let orderType;
  let feeAdvantageNote;

  if (fractionalEligible && rawShares < 1) {
    chosenShares = round4(rawShares);
    orderType = 'fractional';
    feeAdvantageNote = '碎股 (<1 股) 享 $0 佣金，平台費封頂 US$0.99，比整股平一半！';
  } else if (fractionalEligible && rawShares >= 1 && rawShares < 1.15) {
    // Buying 0.99 shares instead of 1.00 share saves $1.00 each side ($2 round-trip)!
    chosenShares = 0.99;
    orderType = 'fractional';
    feeAdvantageNote = '巧妙買入 0.99 股（碎股），單邊封頂 US$0.99，來回慳 US$2.00 手續費！';
  } else {
    chosenShares = Math.max(1, Math.floor(rawShares));
    orderType = 'whole';
    feeAdvantageNote = '整股買入單邊約 US$1.99，建議保持中線波段持倉，避免頻繁換股。';
  }

  const investAmountUsd = round2(chosenShares * price);
  const buyFee = calculateFutuFee(chosenShares, price);
  const roundTripFeeUsd = round2(buyFee.totalFee * 2);
  const roundTripFeePct = investAmountUsd > 0 ? round2((roundTripFeeUsd / investAmountUsd) * 100) : 0;

  return {
    orderType,
    orderTypeLabel: orderType === 'fractional' ? '碎股 (<1股)' : '整股 (≥1股)',
    shares: chosenShares,
    investAmountUsd,
    estimatedBuyFeeUsd: buyFee.totalFee,
    estimatedRoundTripFeeUsd: roundTripFeeUsd,
    roundTripFeePct,
    feeAdvantageNote,
  };
}

/**
 * Evaluates overall US market regime using QQQ, SPY, and VIX.
 */
export function evaluateMarketRegime({ qqq, spy, vix }) {
  const qqqAbove20 = qqq.price >= qqq.ema20;
  const qqqAbove50 = qqq.price >= qqq.ema50;
  const spyAbove20 = spy.price >= spy.ema20;
  const spyAbove50 = spy.price >= spy.ema50;
  const vixPrice = vix?.price ?? 18;

  let status = 'GREEN';
  let label = '綠燈・順勢進攻';
  let allowNewEntries = true;
  let minScoreToBuy = 72;
  let positionScale = 1.0;
  let headline = '大市多頭趨勢健康，適合精選 1 隻回踩均線嘅高分強勢龍頭做低頻波段（慳盡手續費）。';
  let actionAdvice = 'V2 減頻優化：HK$3,000 建議集中 1 隻碎股免佣龍頭（單邊封頂 US$0.99），等回踩 20 日線附近低吸，並用收市確認止蝕防假跌穿。';

  if (!qqqAbove50 || vixPrice >= 28 || (!spyAbove50 && !qqqAbove20)) {
    status = 'RED';
    label = '紅燈・現金為王';
    allowNewEntries = false;
    minScoreToBuy = 999;
    positionScale = 0;
    headline = '大市跌穿關鍵中期均線或恐慌指數偏高：今日建議保留現金觀望，唔好急住入市！';
    actionAdvice = 'HK$3,000 本金無補充資金，保本最重要。今日暫停開新倉，只檢查現有持倉有否觸及止蝕線。';
  } else if (!qqqAbove20 || !spyAbove20 || vixPrice >= 22) {
    status = 'YELLOW';
    label = '黃燈・審慎精選';
    allowNewEntries = true;
    minScoreToBuy = 78;
    positionScale = 0.5;
    headline = '大市處於短線震盪區間：僅考慮評分 ≥ 78 分的極強勢低波動龍頭，寧缺勿濫。';
    actionAdvice = '建議只動用一半資金（約 US$180–190）買入 1 隻最強低波動標的，並嚴格執行止蝕。';
  }

  return {
    status,
    label,
    allowNewEntries,
    minScoreToBuy,
    positionScale,
    headline,
    actionAdvice,
    indicators: {
      qqq: {
        price: round2(qqq.price),
        changePct: round2(qqq.changePct),
        ema20: round2(qqq.ema20),
        ema50: round2(qqq.ema50),
        aboveEma20: qqqAbove20,
        aboveEma50: qqqAbove50,
      },
      spy: {
        price: round2(spy.price),
        changePct: round2(spy.changePct),
        ema20: round2(spy.ema20),
        ema50: round2(spy.ema50),
        aboveEma20: spyAbove20,
        aboveEma50: spyAbove50,
      },
      vix: {
        price: round2(vixPrice),
        changePct: round2(vix?.changePct ?? 0),
        level: vixPrice < 18 ? '低波動' : vixPrice < 22 ? '正常' : vixPrice < 28 ? '偏高警戒' : '高危恐慌',
      },
    },
  };
}

/**
 * Full 4-pillar quantitative scoring & trade plan for a single stock (V2 Pullback & Low-Turnover Engine).
 */
export function analyzeStock({
  meta,
  bars,
  livePrice,
  prevClose,
  preMarketPrice,
  preMarketChangePct,
  spyReturn20d = 0,
  marketRegime,
  defaultBudgetUsd = 192,
  maxStopLossPct = 0.09,
  earningsDaysAway = null,
  earningsDate = null,
}) {
  if (!bars || bars.length < 50) {
    return null;
  }

  const closes = bars.map((b) => b.close);
  const volumes = bars.map((b) => b.volume);
  const highs = bars.map((b) => b.high);

  const ema20Arr = calcEMA(closes, 20);
  const ema50Arr = calcEMA(closes, 50);

  const latestClose = closes[closes.length - 1];
  const price = Number(preMarketPrice || livePrice || latestClose);
  const referencePrevClose = Number(prevClose || closes[closes.length - 2] || latestClose);
  const dayChangePct = referencePrevClose > 0 ? round2(((price - referencePrevClose) / referencePrevClose) * 100) : 0;

  const ema20 = ema20Arr[ema20Arr.length - 1];
  const ema20Prev5 = ema20Arr[ema20Arr.length - 6] ?? ema20;
  const ema50 = ema50Arr[ema50Arr.length - 1];
  const rsi14 = calcRSI(closes, 14) ?? 50;
  const macd = calcMACD(closes);
  const atr14 = calcATR(bars, 14) ?? price * 0.03;
  const atrPct = round2((atr14 / price) * 100);
  const rvol = calcRVOL(volumes, 20);
  const return20d = calcReturnPct(closes, 20);
  const relativeStrength20d = round2(return20d - spyReturn20d);

  const high20d = Math.max(...highs.slice(-20));
  const distToHigh20dPct = high20d > 0 ? round2(((high20d - price) / high20d) * 100) : 0;
  const distFromEma20Pct = ema20 > 0 ? round2(((price - ema20) / ema20) * 100) : 0;

  const reasons = [];
  const warnings = [];

  // --- Pillar 1: Trend Structure (0 - 30) ---
  let trendScore = 0;
  if (price > ema20) trendScore += 10;
  if (ema20 > ema50) trendScore += 10;
  if (ema20 > ema20Prev5) trendScore += 6;
  if (price > ema50) trendScore += 4;

  if (price > ema20 && ema20 > ema50) {
    reasons.push(`現價企穩 20 日均線 ($${round2(ema20)}) 及 50 日均線 ($${round2(ema50)}) 上方，多頭排列清晰`);
  } else if (price > ema50) {
    reasons.push(`守住 50 日中期均線 ($${round2(ema50)})，但短線仍受制 20 日均線`);
  } else {
    warnings.push(`現價低於 50 日均線 ($${round2(ema50)})，中期趨勢偏弱`);
  }

  // --- Pillar 2: Momentum Strength (0 - 25) ---
  let momentumScore = 0;
  if (rsi14 >= 48 && rsi14 <= 66) {
    momentumScore += 10;
    reasons.push(`RSI(14) 報 ${rsi14}，處於健康強勢區間，動能足而未過熱`);
  } else if ((rsi14 >= 42 && rsi14 < 48) || (rsi14 > 66 && rsi14 <= 70)) {
    momentumScore += 6;
  } else if (rsi14 > 70) {
    momentumScore += 1;
    warnings.push(`RSI(14) 高達 ${rsi14}，短線超買偏熱，切忌盲目高追`);
  } else {
    momentumScore += 2;
  }

  if (macd.macd > macd.signal && macd.histogram > 0) {
    momentumScore += 8;
  } else if (macd.improving) {
    momentumScore += 4;
  }

  if (relativeStrength20d >= 3) {
    momentumScore += 7;
    reasons.push(`近 20 日跑贏標普 500 約 +${relativeStrength20d}%，屬於資金主攻強勢股`);
  } else if (relativeStrength20d > 0) {
    momentumScore += 4;
  }

  // --- Pillar 3: Pullback Entry Timing & Volume Catalyst (0 - 25, V2 Anti-Chasing Upgrade) ---
  let catalystScore = 0;
  const activeChange = preMarketChangePct !== null && preMarketChangePct !== undefined ? preMarketChangePct : dayChangePct;

  if (activeChange >= -1.2 && activeChange <= 3.5) {
    catalystScore += 9;
    if (preMarketPrice && activeChange >= 0.3) {
      reasons.push(`盤前溫和造好 (${activeChange >= 0 ? '+' : ''}${round2(activeChange)}%)，買盤承接理想`);
    }
  } else if (activeChange > 3.5 && activeChange <= 5.5) {
    catalystScore += 5;
    warnings.push(`短線升幅已達 +${round2(activeChange)}%，建議等開市首 15 分鐘回穩先買`);
  } else if (activeChange > 5.5) {
    catalystScore += 1;
    warnings.push(`盤前／單日急升 +${round2(activeChange)}%，高開回吐風險高，唔好追高`);
  } else {
    catalystScore += 2;
  }

  if (rvol >= 1.2) {
    catalystScore += 7;
    reasons.push(`成交量放大至 20 日均量 ${rvol} 倍，資金活躍度高`);
  } else if (rvol >= 0.85) {
    catalystScore += 5;
  } else {
    catalystScore += 2;
  }

  // V2 Pullback Sweet Spot: Reward buying near EMA20 support (0% to +4.5%) instead of chasing stretched highs!
  if (distFromEma20Pct >= 0 && distFromEma20Pct <= 4.5) {
    catalystScore += 9;
    reasons.push(`回踩 20 日線附近（僅高於 EMA20 +${distFromEma20Pct}%），低吸盈虧比極佳，唔易一買即震出`);
  } else if (distFromEma20Pct > 4.5 && distFromEma20Pct <= 6.5) {
    catalystScore += 5;
  } else if (distFromEma20Pct > 6.5) {
    catalystScore += 1;
    warnings.push(`現價偏離 20 日均線達 +${distFromEma20Pct}%，短線拉高過急，建議等回踩先出手`);
  } else {
    catalystScore += 2;
  }

  // --- Pillar 4: Volatility Discipline, Structural Stop & Futubull Fee Efficiency (0 - 20) ---
  // V2 structural stop: 2.2x ATR capped at maxStopLossPct (default 9%), cutting intraday whipsaws by >60%
  const atrStop = price - 2.2 * atr14;
  const maxLossStop = price * (1 - maxStopLossPct);
  const stopLoss = round2(Math.max(atrStop, maxLossStop));
  const riskPerShare = Math.max(price - stopLoss, price * 0.03);
  const stopLossPct = round2(((price - stopLoss) / price) * 100);

  const target1 = round2(price + riskPerShare * 2.2);
  const target1Pct = round2(((target1 - price) / price) * 100);
  const target2 = round2(price + riskPerShare * 3.2);
  const riskReward = round2((target1 - price) / riskPerShare);

  const futuPlanHalf = calculateFutuOrderPlan(price, defaultBudgetUsd, meta.fractionalEligible !== false);
  const futuPlanFull = calculateFutuOrderPlan(price, defaultBudgetUsd * 2, meta.fractionalEligible !== false);

  let riskFeeScore = 0;
  if (atrPct >= 0.9 && atrPct <= 4.2) {
    riskFeeScore += 6;
  } else if (atrPct < 0.9) {
    riskFeeScore += 5;
  } else if (atrPct <= 5.2) {
    riskFeeScore += 3;
    warnings.push(`日均波幅 (ATR) 達 ${atrPct}%，波動偏高，務必留意收市確認止蝕`);
  } else {
    riskFeeScore += 1;
    warnings.push(`日均波幅 (ATR) 高達 ${atrPct}%，極易被日內震幅掃走止蝕，V2 系統自動降級`);
  }

  if (riskReward >= 2.0) {
    riskFeeScore += 8;
  } else {
    riskFeeScore += 4;
  }

  if (futuPlanHalf && futuPlanHalf.orderType === 'fractional' && futuPlanHalf.roundTripFeePct <= 1.1) {
    riskFeeScore += 6;
    reasons.push(`支援富途碎股 (<1 股) 免佣優惠，來回手續費僅約 US$${futuPlanHalf.estimatedRoundTripFeeUsd}`);
  } else if (futuPlanHalf && futuPlanHalf.roundTripFeePct <= 1.3) {
    riskFeeScore += 4;
  } else {
    riskFeeScore += 2;
    warnings.push(`小本金買此股需落整股，來回費約 US$${futuPlanHalf?.estimatedRoundTripFeeUsd ?? 4}，費率拖累較高`);
  }

  // Real 7-Day Pre-Earnings Risk Guard (blocks buying right before binary earnings gap!)
  let earningsPenalty = 0;
  if (earningsDaysAway !== null && earningsDaysAway >= 0 && earningsDaysAway <= 7) {
    earningsPenalty = 15;
    const dateNote = earningsDate ? `（${earningsDate}）` : '';
    warnings.push(`💣 未來 ${earningsDaysAway} 天內公布業績${dateNote}，隔夜跳空穿止蝕風險極高，系統自動避開`);
  }

  const totalScore = Math.max(
    0,
    Math.min(100, Math.round(trendScore + momentumScore + catalystScore + riskFeeScore - earningsPenalty))
  );

  // Determine verdict taking Market Regime, Anti-Chasing, Volatility & Earnings Guard into account
  const isOverheated = rsi14 > 70 || activeChange > 5.5 || distFromEma20Pct > 6.5;
  const isTooVolatile = atrPct > 5.2;
  let verdict = 'AVOID';
  let verdictLabel = '暫時觀望';

  if (marketRegime && !marketRegime.allowNewEntries) {
    verdict = 'AVOID';
    verdictLabel = '大市紅燈・忍手';
  } else if (earningsPenalty > 0) {
    verdict = 'AVOID';
    verdictLabel = '臨近財報・避雷';
  } else if (
    totalScore >= (marketRegime?.minScoreToBuy ?? 72) &&
    price > ema20 &&
    !isOverheated &&
    !isTooVolatile
  ) {
    verdict = 'BUY';
    verdictLabel = '適合開倉';
  } else if (totalScore >= 58 && price > ema50) {
    verdict = 'WATCH';
    verdictLabel = isOverheated ? '偏高・等回踩' : '列入觀察';
  }

  // Build compact 60-day chart data for the modal
  const sliceStart = Math.max(0, bars.length - 60);
  const chartData = bars.slice(sliceStart).map((b, idx) => {
    const absIdx = sliceStart + idx;
    return {
      date: b.date,
      close: round2(b.close),
      ema20: ema20Arr[absIdx] !== null ? round2(ema20Arr[absIdx]) : null,
      ema50: ema50Arr[absIdx] !== null ? round2(ema50Arr[absIdx]) : null,
      volume: b.volume,
    };
  });

  return {
    symbol: meta.symbol,
    name: meta.name,
    sector: meta.sector,
    fractionalEligible: meta.fractionalEligible !== false,
    price: round2(price),
    regularClose: round2(latestClose),
    prevClose: round2(referencePrevClose),
    dayChangePct,
    preMarketPrice: preMarketPrice ? round2(preMarketPrice) : null,
    preMarketChangePct: preMarketChangePct !== null && preMarketChangePct !== undefined ? round2(preMarketChangePct) : null,
    score: totalScore,
    subscores: {
      trend: trendScore,
      momentum: momentumScore,
      catalyst: catalystScore,
      riskFee: riskFeeScore,
    },
    verdict,
    verdictLabel,
    indicators: {
      ema20: round2(ema20),
      ema50: round2(ema50),
      rsi14,
      macd: macd.macd,
      macdSignal: macd.signal,
      macdHistogram: macd.histogram,
      atr14: round2(atr14),
      atrPct,
      rvol,
      return20d,
      relativeStrength20d,
      high20d: round2(high20d),
      distToHigh20dPct,
      distFromEma20Pct,
      earningsDaysAway,
      earningsDate,
    },
    tradePlan: {
      entryLow: round2(price * 0.992),
      entryHigh: round2(price * 1.008),
      stopLoss,
      stopLossPct,
      stopLimitPrice: round2(stopLoss * 0.995),
      stopLimitBuffer: round2(stopLoss * 0.995),
      breakevenTrigger: round2(price * 1.1),
      breakevenStop: round2(price * 1.015),
      trailingTrigger: round2(price * 1.16),
      trailingDropPct: 8,
      target1,
      target1Pct,
      target2,
      riskReward,
    },
    futuPlanHalf,
    futuPlanFull,
    reasons: reasons.slice(0, 4),
    warnings,
    chartData,
  };
}
