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
  strategyVersion: 'v2',
  initialCapitalHkd: 3000,
  usdHkd: 7.78,
  maxPositions: 2,
  maxStopLossPct: 9,
  targetProfitPct: 16,
  profitMode: 'both', // 'both' | 'target_exit' | 'trailing'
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
 * Resolves the freshest price for a held position:
 * 1. Live Finnhub quote (if fetched in this session)
 * 2. Manual price ONLY if entered AFTER the latest automatic scan timestamp
 * 3. Latest automatic scan price from scan.json (auto-updated pre-market, mid-session, post-close)
 * 4. Entry price fallback
 */
export function resolvePositionPrice(
  pos,
  { liveQuotes = {}, scanMap = {}, scanGeneratedAt = null } = {}
) {
  const live = liveQuotes[pos.symbol];
  if (live && typeof live.price === 'number' && live.price > 0) {
    return { price: round2(live.price), source: 'live', label: '即時報價' };
  }

  const scanStock = scanMap[pos.symbol];
  const scanPrice =
    scanStock && typeof scanStock.price === 'number' && scanStock.price > 0
      ? round2(scanStock.price)
      : null;

  const manualPrice =
    typeof pos.manualPrice === 'number' && pos.manualPrice > 0 ? round2(pos.manualPrice) : null;

  const scanTs = scanGeneratedAt ? Date.parse(scanGeneratedAt) : 0;
  const manualTs = pos.manualPriceAt ? Date.parse(pos.manualPriceAt) : 0;

  // Use manual price ONLY if the user explicitly entered it AFTER the latest scan arrived
  if (manualPrice && (!scanPrice || (manualTs > 0 && manualTs > scanTs))) {
    return { price: manualPrice, source: 'manual', label: '手動試價' };
  }

  if (scanPrice) {
    return { price: scanPrice, source: 'scan', label: '系統自動更新' };
  }

  return { price: round2(Number(pos.entryPrice) || 0), source: 'entry', label: '買入成本價' };
}

/**
 * Evaluates a live position against the 3-stage Stop-Loss, Trailing Stop,
 * and today's Market Regime / Stock Trend to give a clear "Should I Sell Today?" verdict.
 */
export function evaluatePositionStop(position, currentPrice, marketContext = {}) {
  const {
    stockScan = null,
    marketRegime = null,
    profitMode = 'both',
    targetProfitPct = 15,
  } = marketContext;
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

  // Stage & target price logic (V2 backtest-verified: +10% breakeven, 8% trailing drop lets winners run)
  const targetPct = Math.max(10, Number(targetProfitPct) || 16);
  const breakevenTrigger = round2(entry * 1.1);
  const breakevenStop = round2(entry * 1.015); // covers Futubull round-trip fees
  const targetPrice = Number(position.targetPrice || round2(entry * (1 + targetPct / 100)));
  const trailingTrigger = targetPrice;
  const trailingStop = round2(peakPrice * 0.92); // 8% trailing drop from peak

  let stage = 'HARD_STOP';
  let stageLabel = '硬止蝕保護中';
  let recommendedStop = initialStop;
  let stageHint = `維持初始止蝕價 $${round2(initialStop)}（保護本金底線）`;

  const reachedTarget = price >= targetPrice || peakGainPct >= targetPct;

  if (reachedTarget) {
    stage = 'TRAILING';
    stageLabel = `已達目標區 (+${targetPct}%↑)`;
    recommendedStop = Math.max(initialStop, breakevenStop, trailingStop);
    stageHint = `已升抵目標價 $${round2(targetPrice)}！可即刻沽出落袋，或將富途止蝕上移至 $${recommendedStop}（回落8%移止）繼續博大浪`;
  } else if (peakGainPct >= 10) {
    stage = 'BREAKEVEN';
    stageLabel = '保本上移啟動 (+10%↑)';
    recommendedStop = Math.max(initialStop, breakevenStop);
    stageHint = `浮盈已達 +10% 以上！建議將富途止蝕／提醒上移至保本價 $${recommendedStop}（已包來回手續費）`;
  }

  const activeStop = Math.max(initialStop, Number(position.currentStopLoss || initialStop));
  const distToStopPct = price > 0 ? round2(((price - activeStop) / price) * 100) : 0;

  // Guaranteed profit if user raises stop to recommendedStop and it later gets triggered
  const floorSellFee = calculateFutuFee(shares, recommendedStop).totalFee;
  const guaranteedFloorPnlUsd = round2(shares * recommendedStop - floorSellFee - costBasis);

  // Days held (V2 low-turnover: wait 25 days before suggesting time-stop rotation)
  const openedAt = position.openedAt ? new Date(position.openedAt) : new Date();
  const daysHeld = Math.max(0, Math.floor((Date.now() - openedAt.getTime()) / (1000 * 60 * 60 * 24)));
  const timeStopTriggered = daysHeld >= 25 && rawPricePct > -2 && rawPricePct < 2.5;

  // Market & Trend checks from today's scan
  const isRedMarket = marketRegime?.status === 'RED';
  const ema20 = stockScan?.indicators?.ema20 ?? null;
  const ema50 = stockScan?.indicators?.ema50 ?? null;
  const rsi14 = stockScan?.indicators?.rsi14 ?? null;
  const brokenEma50 = ema50 !== null && price < ema50;
  const brokenEma20 = ema20 !== null && price < ema20;
  const extremeOverboughtProfit = rsi14 !== null && rsi14 >= 78 && rawPricePct >= 18;

  // Unified Beginner "Should I Sell Today?" Verdict
  // action: 'SELL_NOW' | 'TARGET_DUAL' | 'UPDATE_STOP' | 'WATCH_CLOSELY' | 'HOLD'
  let alertLevel = 'OK'; // 'TRIGGERED' | 'WARNING' | 'RAISE_STOP' | 'TARGET_HIT' | 'TIME_STOP' | 'OK'
  let alertText = '安全持有中';
  let sellDecision = {
    action: 'HOLD',
    badge: '🟢 繼續拎住・今日唔使放',
    headline: '走勢安全，交俾富途止蝕單把關就得',
    reason:
      activeStop >= breakevenStop
        ? `已經鎖定保本止蝕（$${round2(activeStop)}），零蝕本風險；等升抵目標價 $${round2(targetPrice)} 再收割或繼續推高！`
        : rawPricePct >= 0
          ? `目前帳面賺緊 +${netPnlPct}%，距離止蝕線仲有 ${distToStopPct}% 緩衝；升抵 $${breakevenTrigger} (+10%) 會提你調高止蝕保本。`
          : `屬於正常波幅上落（距離止蝕線仲有 ${distToStopPct}% 緩衝），唔使自己嚇自己亂放，等收市確認止蝕把關。`,
  };

  if (price <= activeStop) {
    alertLevel = 'TRIGGERED';
    alertText = `已跌穿止蝕價 $${round2(activeStop)}！請立即檢查富途止蝕單是否成交，未成交即果斷止蝕`;
    sellDecision = {
      action: 'SELL_NOW',
      badge: '🔴 立即放貨・已觸及止蝕',
      headline: `現價 $${round2(price)} 已跌穿止蝕線 $${round2(activeStop)}`,
      reason: '保護 HK$3,000 本金最重要！如收市仍低於止蝕線請果斷離場，留返本金等下次機會。',
    };
  } else if (price >= targetPrice && profitMode === 'target_exit') {
    alertLevel = 'TARGET_HIT';
    alertText = `🎯 已升抵目標價 $${round2(targetPrice)}（淨賺 +${netPnlPct}%），建議今日止盈落袋！`;
    sellDecision = {
      action: 'SELL_NOW',
      badge: '🎯 已達目標價・建議止盈放貨',
      headline: `現價 $${round2(price)} 已升抵目標價 $${round2(targetPrice)} (+${rawPricePct}%)`,
      reason: `你設定咗「到價即走」模式：建議今日喺富途沽出鎖住利潤，落袋為安！`,
    };
  } else if (price >= targetPrice && profitMode === 'both') {
    alertLevel = 'TARGET_HIT';
    alertText = `🎯 已達目標價 $${round2(targetPrice)}！可即刻沽出落袋，或上調止蝕至 $${round2(recommendedStop)} 繼續博大浪`;
    sellDecision = {
      action: 'TARGET_DUAL',
      badge: '🎯 已達目標價・雙軌止盈任你揀',
      headline: `恭喜！已升抵目標價 $${round2(targetPrice)}（帳面淨賺 +${netPnlPct}%）`,
      reason: '你可以揀「即刻沽出落袋為安」，或者「唔放住・調高富途止蝕價」保底賺錢再博大升浪！',
    };
  } else if (extremeOverboughtProfit) {
    alertLevel = 'WARNING';
    alertText = `已大賺 +${rawPricePct}% 且短線過熱，可考慮先止盈食糊或收緊止蝕！`;
    sellDecision = {
      action: 'SELL_NOW',
      badge: '🔴 可考慮今日止盈食糊',
      headline: `已賺 +${rawPricePct}% 且短線升得太急，適合袋袋平安`,
      reason: `現價短線嚴重過熱，建議喺富途直接賣出鎖住成舊利潤；如果想再博，至少把止蝕單調高至 $${round2(price * 0.965)}。`,
    };
  } else if (isRedMarket && rawPricePct >= 2 && (brokenEma20 || ema20 === null)) {
    alertLevel = 'WARNING';
    alertText = `大市亮紅燈且個股失守短線均線，趁仲賺緊 +${rawPricePct}% 建議主動先袋平安！`;
    sellDecision = {
      action: 'SELL_NOW',
      badge: '🔴 建議今日放貨・紅燈兼轉弱',
      headline: '大市紅燈兼個股失守 20 日線，趁有盈利先袋平安',
      reason: '整體美股轉為紅燈，加上個股亦跌穿 20 日線，建議喺富途沽出鎖利，等大市轉綠再戰。',
    };
  } else if (brokenEma50 && rawPricePct <= 3) {
    alertLevel = 'WARNING';
    alertText = `股價已跌穿中期上升支撐線 ($${round2(ema50)})，建議主動離場減低損失`;
    sellDecision = {
      action: 'SELL_NOW',
      badge: '🔴 建議今日放貨・走勢轉弱',
      headline: `股價已跌穿中期上升線 ($${round2(ema50)})`,
      reason: '強勢上升趨勢已經破壞，唔使等到跌穿最底止蝕先走，今日主動沽出可以慳返部分本金。',
    };
  } else if (recommendedStop > activeStop + 0.05) {
    alertLevel = 'RAISE_STOP';
    alertText = `可上調止蝕保護：由 $${round2(activeStop)} 上移至 $${round2(recommendedStop)}`;
    sellDecision = {
      action: 'UPDATE_STOP',
      badge: '🟡 唔使即放・即去富途改高止蝕價！',
      headline:
        stage === 'TRAILING'
          ? `升夠 +${targetPct}% 啟動移動鎖利！止蝕上移至 $${round2(recommendedStop)}`
          : `升夠 +10% 達到保本門檻！止蝕上移至 $${round2(recommendedStop)}`,
      reason: `今日唔需要賣出，只需打開富途把止蝕／到價提醒改高到 $${round2(recommendedStop)}，之後點跌都保證唔會蝕（甚至穩賺）！`,
    };
  } else if (isRedMarket && rawPricePct >= 2) {
    alertLevel = 'WARNING';
    alertText = `大市亮紅燈警戒，但個股仍企穩 20 日線 ($${round2(ema20)}) 上方，可守實止蝕續揸或先行減半鎖利`;
    sellDecision = {
      action: 'WATCH_CLOSELY',
      badge: '🟠 大市紅燈警戒・個股仍強勢',
      headline: `大市轉紅燈，但現價仍企穩 20 日線 ($${round2(ema20)}) 上方`,
      reason: 'V2 回測顯示紅燈下若個股本身仍企穩 20 日線，唔使恐慌即斬以免賣飛大升浪；但務必盯緊止蝕線，一旦跌穿 20 日線再走。',
    };
  } else if (distToStopPct <= 2.0) {
    alertLevel = 'WARNING';
    alertText = `距離止蝕價 $${round2(activeStop)} 僅餘 ${distToStopPct}%，密切留意！`;
    sellDecision = {
      action: 'WATCH_CLOSELY',
      badge: '🟠 密切留意・逼近止蝕線',
      headline: `距離止蝕線 $${round2(activeStop)} 只差 ${distToStopPct}%`,
      reason: '暫時未穿止蝕唔使急住手動賣，請確認你富途止蝕提醒仍然生效，如收市跌穿就果斷離場。',
    };
  } else if (timeStopTriggered) {
    alertLevel = 'TIME_STOP';
    alertText = `已持倉 ${daysHeld} 日仍原地踏步 (${rawPricePct}%)，建議放貨換馬`;
    sellDecision = {
      action: 'SELL_NOW',
      badge: '🟠 建議放貨換馬・橫行太耐',
      headline: `買咗 ${daysHeld} 日仲喺原地踏步 (${rawPricePct}%)`,
      reason: '三千蚊本金唔應該綁死喺唔郁嘅股票，建議賣出拎返現金，轉買今日盤前掃描頭號強勢股。',
    };
  } else if (brokenEma20 && rawPricePct > 0) {
    sellDecision = {
      action: 'WATCH_CLOSELY',
      badge: '🟠 暫時持有・短線稍為回調',
      headline: `輕微低於短期上升線 ($${round2(ema20)})，但未穿止蝕`,
      reason: '暫時唔使即刻放，請確保富途止蝕單已掛好；若連續兩日弱勢或跌穿止蝕就果斷離場。',
    };
  }

  // Visual price progress ruler (0% = activeStop, 100% = max(targetPrice, price * 1.02))
  const rulerMin = Math.min(activeStop, price * 0.99);
  const rulerMax = Math.max(targetPrice, price * 1.02, entry * (1 + (targetPct + 1) / 100));
  const toRulerPct = (val) => {
    if (rulerMax <= rulerMin) return 50;
    return Math.max(0, Math.min(100, round2(((val - rulerMin) / (rulerMax - rulerMin)) * 100)));
  };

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
    breakevenTrigger,
    targetPrice: round2(targetPrice),
    trailingTrigger: round2(trailingTrigger),
    guaranteedFloorPnlUsd,
    distToStopPct,
    stage,
    stageLabel,
    stageHint,
    daysHeld,
    alertLevel,
    alertText,
    sellDecision,
    ruler: {
      stopPct: toRulerPct(activeStop),
      entryPct: toRulerPct(entry),
      breakevenPct: toRulerPct(breakevenTrigger),
      trailingPct: toRulerPct(targetPrice),
      currentPct: toRulerPct(price),
    },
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

/**
 * Parses a compact holdings string like "AMZN:273.15:0.7:254.03:314.12, META:732:0.26:695.10"
 * into full position objects usable by both the web app and WhatsApp notifier.
 */
export function parseHoldingsString(rawStr) {
  if (!rawStr || typeof rawStr !== 'string') return [];
  const entries = rawStr
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = [];
  for (const entry of entries) {
    const parts = entry.split(':').map((p) => p.trim());
    const symbol = (parts[0] || '').toUpperCase();
    const entryPrice = Number(parts[1]);
    const shares = Number(parts[2]);
    if (!symbol || !entryPrice || !shares || entryPrice <= 0 || shares <= 0) continue;

    const stopLoss =
      parts[3] && Number(parts[3]) > 0 ? round2(Number(parts[3])) : round2(entryPrice * 0.93);
    const targetPrice =
      parts[4] && Number(parts[4]) > entryPrice ? round2(Number(parts[4])) : null;
    const fee = calculateFutuFee(shares, entryPrice);

    parsed.push({
      id: `sync_${symbol}_${entryPrice}`,
      symbol,
      name: symbol,
      entryPrice: round2(entryPrice),
      shares,
      buyFeeUsd: fee.totalFee,
      orderType: fee.orderType,
      stopLoss,
      currentStopLoss: stopLoss,
      targetPrice,
      peakPrice: round2(entryPrice),
      openedAt: new Date().toISOString(),
    });
  }
  return parsed;
}

/**
 * Encodes holdings string into URL-safe Base64 (only A-Za-z0-9-_) so WhatsApp always
 * keeps the entire URL clickable without breaking on colons or commas.
 */
export function encodeHoldingsSync(rawStr) {
  if (!rawStr || typeof rawStr !== 'string') return '';
  const cleaned = rawStr.trim();
  if (!cleaned) return '';
  const b64 =
    typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(cleaned)))
      : Buffer.from(cleaned, 'utf8').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeHoldingsSync(token) {
  if (!token || typeof token !== 'string') return [];
  const raw = token.trim();
  if (!raw) return [];
  // Support plain format directly (e.g. AMZN:273.15:0.7:254.03)
  if (raw.includes(':')) {
    return parseHoldingsString(decodeURIComponent(raw));
  }
  try {
    const padded = raw.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((raw.length + 3) % 4);
    const decoded =
      typeof atob === 'function'
        ? decodeURIComponent(escape(atob(padded)))
        : Buffer.from(padded, 'base64').toString('utf8');
    return parseHoldingsString(decoded);
  } catch {
    return [];
  }
}

