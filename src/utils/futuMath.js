/**
 * Client-side Futubull fee calculator, 3-stage stop-loss evaluator,
 * US market HKT countdown helper, and localStorage state manager.
 */

export const STORAGE_KEYS = {
  SETTINGS: 'futu3k_settings_v1',
  POSITIONS: 'futu3k_positions_v1',
  TRADES: 'futu3k_trades_v1',
};

export const DEFAULT_SETTINGS = {
  initialCapitalHkd: 3000,
  usdHkd: 7.78,
  maxPositions: 2,
  maxStopLossPct: 7,
  colorMode: 'us', // 'us' = green up / red down, 'hk' = red up / green down
  finnhubApiKey: '',
  enableBrowserAlerts: false,
  repoSlug: 'step520-dot/futu-3k-quant',
};

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function round4(n) {
  return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
}

/**
 * Exact Futubull HK US stock fee math:
 * - <1 share (fractional): $0 commission, $0 third-party, 0.99% platform fee capped at $0.99
 * - >=1 share (whole): $0.0049/sh (min $0.99) + $0.005/sh (min $1.00) + $0.003/sh settlement
 */
export function calculateFutuFee(shares, price) {
  const s = Number(shares);
  const p = Number(price);
  if (!s || !p || s <= 0 || p <= 0) {
    return { orderType: 'fractional', commission: 0, platformFee: 0, thirdPartyFee: 0, totalFee: 0 };
  }
  const value = s * p;
  if (s < 1) {
    const rawPlatform = Math.ceil(value * 0.0099 * 100) / 100;
    const platformFee = Math.min(0.99, rawPlatform);
    return {
      orderType: 'fractional',
      commission: 0,
      platformFee: round2(platformFee),
      thirdPartyFee: 0,
      totalFee: round2(platformFee),
    };
  }
  const commission = Math.max(0.99, s * 0.0049);
  const platformFee = Math.max(1.0, s * 0.005);
  const thirdPartyFee = Math.max(0.01, s * 0.003);
  return {
    orderType: 'whole',
    commission: round2(commission),
    platformFee: round2(platformFee),
    thirdPartyFee: round2(thirdPartyFee),
    totalFee: round2(commission + platformFee + thirdPartyFee),
  };
}

export function calculateOptimalOrderForBudget(price, budgetUsd, fractionalEligible = true) {
  if (!price || price <= 0 || !budgetUsd || budgetUsd <= 5) return null;
  const usable = Math.max(5, budgetUsd - 2);
  const rawShares = usable / price;

  let shares;
  let orderType;
  let note;

  if (fractionalEligible && rawShares < 1) {
    shares = round4(rawShares);
    orderType = 'fractional';
    note = '碎股 (<1 股) 免佣，單邊平台費封頂 US$0.99（慳一半手續費）';
  } else if (fractionalEligible && rawShares >= 1 && rawShares < 1.15) {
    shares = 0.99;
    orderType = 'fractional';
    note = '改買 0.99 股（碎股），避開 US$1.99 整股門檻，來回慳 US$2.00！';
  } else {
    shares = Math.max(1, Math.floor(rawShares));
    orderType = 'whole';
    note = '整股單邊約 US$1.99，切忌短炒，持倉波段以攤薄費率。';
  }

  const amountUsd = round2(shares * price);
  const fee = calculateFutuFee(shares, price);
  const roundTripFee = round2(fee.totalFee * 2);
  const roundTripPct = amountUsd > 0 ? round2((roundTripFee / amountUsd) * 100) : 0;

  return {
    orderType,
    orderTypeLabel: orderType === 'fractional' ? '碎股 (<1股)' : '整股 (≥1股)',
    shares,
    amountUsd,
    buyFeeUsd: fee.totalFee,
    roundTripFeeUsd: roundTripFee,
    roundTripPct,
    note,
  };
}

/**
 * Evaluates a live position against the 3-stage Stop-Loss & Trailing Stop protocol.
 */
export function evaluatePositionStop(position, currentPrice) {
  const entry = Number(position.entryPrice);
  const shares = Number(position.shares);
  const price = Number(currentPrice || position.lastKnownPrice || entry);
  const peakPrice = Math.max(Number(position.peakPrice || entry), price, entry);
  const initialStop = Number(position.stopLoss || round2(entry * 0.93));

  const buyFee = Number(position.buyFeeUsd ?? calculateFutuFee(shares, entry).totalFee);
  const estSellFee = calculateFutuFee(shares, price).totalFee;

  const grossValue = shares * price;
  const costBasis = shares * entry + buyFee;
  const netPnlUsd = round2(grossValue - estSellFee - costBasis);
  const netPnlPct = costBasis > 0 ? round2((netPnlUsd / costBasis) * 100) : 0;
  const rawPricePct = entry > 0 ? round2(((price - entry) / entry) * 100) : 0;
  const peakGainPct = entry > 0 ? round2(((peakPrice - entry) / entry) * 100) : 0;

  // Stage logic
  let stage = 'HARD_STOP';
  let stageLabel = '硬止蝕保護中';
  let recommendedStop = initialStop;
  let stageHint = `維持初始止蝕價 $${round2(initialStop)}（保護本金底線）`;

  const breakevenStop = round2(entry * 1.015); // covers Futubull round-trip fees
  const trailingStop = round2(peakPrice * 0.94); // 6% trailing drop from peak

  if (peakGainPct >= 15) {
    stage = 'TRAILING';
    stageLabel = '移動止盈啟動 (+15%↑)';
    recommendedStop = Math.max(initialStop, breakevenStop, trailingStop);
    stageHint = `最高曾見 $${round2(peakPrice)} (+${peakGainPct}%)，請將富途止蝕單上調至 $${recommendedStop}（鎖定利潤）`;
  } else if (peakGainPct >= 8) {
    stage = 'BREAKEVEN';
    stageLabel = '保本上移啟動 (+8%↑)';
    recommendedStop = Math.max(initialStop, breakevenStop);
    stageHint = `浮盈已達 +8% 以上！建議將富途止蝕單上移至保本價 $${recommendedStop}（已包來回手續費）`;
  }

  const activeStop = Math.max(initialStop, Number(position.currentStopLoss || initialStop));
  const distToStopPct = price > 0 ? round2(((price - activeStop) / price) * 100) : 0;

  // Days held
  const openedAt = position.openedAt ? new Date(position.openedAt) : new Date();
  const daysHeld = Math.max(0, Math.floor((Date.now() - openedAt.getTime()) / (1000 * 60 * 60 * 24)));
  const timeStopTriggered = daysHeld >= 14 && rawPricePct > -2 && rawPricePct < 2.5;

  // Alert severity
  let alertLevel = 'OK'; // 'TRIGGERED' | 'WARNING' | 'RAISE_STOP' | 'TIME_STOP' | 'OK'
  let alertText = '安全持有中';

  if (price <= activeStop) {
    alertLevel = 'TRIGGERED';
    alertText = `已跌穿止蝕價 $${round2(activeStop)}！請立即檢查富途止蝕單或果斷平倉止蝕`;
  } else if (distToStopPct <= 2.0) {
    alertLevel = 'WARNING';
    alertText = `距離止蝕價 $${round2(activeStop)} 僅餘 ${distToStopPct}%，密切留意！`;
  } else if (recommendedStop > activeStop + 0.05) {
    alertLevel = 'RAISE_STOP';
    alertText = `可上調止蝕保護：由 $${round2(activeStop)} 上移至 $${round2(recommendedStop)}`;
  } else if (timeStopTriggered) {
    alertLevel = 'TIME_STOP';
    alertText = `已持倉 ${daysHeld} 日仍原地踏步 (${rawPricePct}%)，可考慮換馬至更高分強勢股`;
  }

  return {
    price: round2(price),
    peakPrice: round2(peakPrice),
    grossValueUsd: round2(grossValue),
    costBasisUsd: round2(costBasis),
    buyFeeUsd: round2(buyFee),
    estSellFeeUsd: round2(estSellFee),
    netPnlUsd,
    netPnlPct,
    rawPricePct,
    peakGainPct,
    activeStop: round2(activeStop),
    recommendedStop: round2(recommendedStop),
    stopLimitPrice: round2(recommendedStop * 0.995),
    distToStopPct,
    stage,
    stageLabel,
    stageHint,
    daysHeld,
    alertLevel,
    alertText,
  };
}

/**
 * Computes US Market status & countdown displayed in Hong Kong Time (HKT).
 */
export function getUsMarketCountdownHkt(now = new Date()) {
  // Determine New York local time parts using Intl
  const nyFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(nyFmt.formatToParts(now).map((p) => [p.type, p.value]));
  const weekday = parts.weekday; // Mon, Tue, ..., Sun
  const hour = Number(parts.hour === '24' ? 0 : parts.hour);
  const minute = Number(parts.minute);
  const nyMins = hour * 60 + minute;

  // Check if NY is in EDT (UTC-4) or EST (UTC-5)
  const tzName = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'short',
  })
    .formatToParts(now)
    .find((p) => p.type === 'timeZoneName')?.value;
  const isDst = tzName === 'EDT';
  const openHktLabel = isDst ? '21:30 HKT（夏令）' : '22:30 HKT（冬令）';
  const scanWindowHktLabel = isDst ? '20:30–21:20 HKT' : '21:30–22:20 HKT';

  const isWeekend = weekday === 'Sat' || weekday === 'Sun';

  if (isWeekend) {
    return {
      session: 'WEEKEND',
      badge: '週末休市',
      detail: `下個交易日盤前掃描窗口：${scanWindowHktLabel}`,
      openHktLabel,
      scanWindowHktLabel,
      isPreMarketWindow: false,
    };
  }

  // Regular hours: 09:30 (570) - 16:00 (960) ET
  // Pre-market: 04:00 (240) - 09:30 (570) ET
  // Golden scan window: 08:30 (510) - 09:30 (570) ET
  if (nyMins >= 570 && nyMins < 960) {
    const minsToClose = 960 - nyMins;
    const h = Math.floor(minsToClose / 60);
    const m = minsToClose % 60;
    return {
      session: 'REGULAR',
      badge: '美股交易中',
      detail: `距離收市尚餘 ${h} 小時 ${m} 分鐘`,
      openHktLabel,
      scanWindowHktLabel,
      isPreMarketWindow: false,
    };
  }

  if (nyMins >= 240 && nyMins < 570) {
    const minsToOpen = 570 - nyMins;
    const h = Math.floor(minsToOpen / 60);
    const m = minsToOpen % 60;
    const isGolden = nyMins >= 500;
    return {
      session: 'PREMARKET',
      badge: isGolden ? '盤前黃金掃描窗口' : '美股盤前時段',
      detail: `距離開市 (${openHktLabel}) 尚餘 ${h} 小時 ${m} 分鐘`,
      openHktLabel,
      scanWindowHktLabel,
      isPreMarketWindow: true,
    };
  }

  return {
    session: 'AFTERHOURS',
    badge: '盤後／休市',
    detail: `每日盤前自動掃描：${scanWindowHktLabel}`,
    openHktLabel,
    scanWindowHktLabel,
    isPreMarketWindow: false,
  };
}

export function getTrendColor(value, colorMode = 'us') {
  const num = Number(value);
  if (!num || Number.isNaN(num)) return 'text-slate-600';
  const isUp = num > 0;
  if (colorMode === 'hk') {
    return isUp ? 'text-rose-600' : 'text-emerald-600';
  }
  return isUp ? 'text-emerald-600' : 'text-rose-600';
}

export function getTrendBg(value, colorMode = 'us') {
  const num = Number(value);
  if (!num || Number.isNaN(num)) return 'bg-slate-100 text-slate-700';
  const isUp = num > 0;
  if (colorMode === 'hk') {
    return isUp ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  return isUp ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-rose-50 text-rose-700 border-rose-200';
}

export function loadLocalJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function saveLocalJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getGrowthStage(totalEquityUsd) {
  if (totalEquityUsd < 600) {
    return {
      stage: 1,
      name: '階段一：起步集中期',
      range: 'US$300 – US$600',
      nextMilestoneUsd: 600,
      recommendedMaxPositions: '1–2 隻（優先集中火力）',
      progressPct: Math.max(0, Math.min(100, round2(((totalEquityUsd - 300) / 300) * 100))),
    };
  }
  if (totalEquityUsd < 1500) {
    return {
      stage: 2,
      name: '階段二：雙核加速期',
      range: 'US$600 – US$1,500',
      nextMilestoneUsd: 1500,
      recommendedMaxPositions: '2 隻不同板塊強勢股',
      progressPct: Math.max(0, Math.min(100, round2(((totalEquityUsd - 600) / 900) * 100))),
    };
  }
  return {
    stage: 3,
    name: '階段三：穩健複利期',
    range: 'US$1,500+',
    nextMilestoneUsd: 3000,
    recommendedMaxPositions: '2–3 隻（ETF + 動能龍頭）',
    progressPct: Math.max(0, Math.min(100, round2(((totalEquityUsd - 1500) / 1500) * 100))),
  };
}

/**
 * Plain-Cantonese translators for beginners (zero technical jargon).
 */
export function getPlainMarketSummary(regime) {
  if (!regime) return null;
  if (regime.status === 'GREEN') {
    return {
      badge: '🟢 市況健康・可以買',
      title: '今日美股大市走勢穩健，適合按計劃入市',
      subtitle: '整體升勢健康、波動溫和，可以睇下面「今日頭號推介」，揀 1 隻出手並即刻設好止蝕。',
    };
  }
  if (regime.status === 'YELLOW') {
    return {
      badge: '🟡 市況反覆・審慎買',
      title: '今日大市有少少震盪，只揀最強嗰 1 隻出手',
      subtitle: '建議只用一半資金（約 HK$1,500）試水溫，唔好急住滿倉，並嚴格設好止蝕單。',
    };
  }
  return {
    badge: '🔴 市況偏弱・今日唔好買',
    title: '今日美股風險偏高，留住 HK$3,000 現金觀望最安全',
    subtitle: '小本金冇新錢補充，避開跌市就係贏。今日唔使買新股，只需檢查現有持倉有冇跌穿止蝕位。',
  };
}

export function getPlainStockBullets(stock) {
  if (!stock) return [];
  const bullets = [];
  const ind = stock.indicators || {};

  if (stock.price > ind.ema20 && ind.ema20 > ind.ema50) {
    bullets.push('股價走勢穩步向上，屬於近期強勢股');
  } else if (stock.price > ind.ema50) {
    bullets.push('中期走勢仍然向上，短線正在整固');
  }

  if (ind.rsi14 >= 50 && ind.rsi14 <= 70) {
    bullets.push('上升動力健康，未算太貴或過熱，啱波段上車');
  } else if (ind.rsi14 > 75) {
    bullets.push('短線升得太急有點過熱，唔建議高追');
  }

  if (ind.relativeStrength20d >= 2) {
    bullets.push(`過去一個月表現明顯跑贏美股大市 (+${ind.relativeStrength20d}%)，有資金追捧`);
  } else if (ind.relativeStrength20d > 0) {
    bullets.push('近期表現略勝大市，走勢紮實');
  }

  if (stock.futuPlanHalf?.orderType === 'fractional') {
    bullets.push('支援富途碎股 (<1 股) 免佣，單邊手續費封頂僅 US$0.99（約 HK$8），最慳費');
  }

  if (bullets.length === 0 && Array.isArray(stock.reasons)) {
    return stock.reasons.slice(0, 3);
  }
  return bullets.slice(0, 3);
}

export function describeVolatilityPlain(atrPct) {
  const v = Number(atrPct || 0);
  if (v <= 2.2) return '波幅溫和（較穩陣）';
  if (v <= 4.5) return '波幅適中（適合波段）';
  return '上落較大（必須掛止蝕）';
}

export function describeRsiPlain(rsi) {
  const v = Number(rsi || 50);
  if (v > 75) return '短線過熱（小心回吐）';
  if (v >= 50) return '升勢健康（最理想）';
  if (v >= 44) return '剛轉強（尚算穩陣）';
  return '動力偏弱';
}

