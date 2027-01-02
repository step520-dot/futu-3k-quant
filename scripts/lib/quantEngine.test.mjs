import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeStock,
  calcATR,
  calcEMA,
  calcMACD,
  calcRSI,
  calculateFutuFee,
  calculateFutuOrderPlan,
  evaluateMarketRegime,
} from './quantEngine.mjs';

test('Futubull fractional share fee (<1 share) is $0 commission and capped at US$0.99', () => {
  const feeSmall = calculateFutuFee(0.2, 200); // $40 trade -> 0.99% = $0.40
  assert.equal(feeSmall.orderType, 'fractional');
  assert.equal(feeSmall.commission, 0);
  assert.equal(feeSmall.thirdPartyFee, 0);
  assert.equal(feeSmall.totalFee, 0.4);

  const feeCapped = calculateFutuFee(0.5, 500); // $250 trade -> capped at $0.99
  assert.equal(feeCapped.orderType, 'fractional');
  assert.equal(feeCapped.platformFee, 0.99);
  assert.equal(feeCapped.totalFee, 0.99);
});

test('Futubull whole share fee (>=1 share) charges minimum $0.99 commission + $1.00 platform fee', () => {
  const feeWhole = calculateFutuFee(2, 100);
  assert.equal(feeWhole.orderType, 'whole');
  assert.equal(feeWhole.commission, 0.99);
  assert.equal(feeWhole.platformFee, 1.0);
  assert.ok(feeWhole.totalFee >= 1.99);
});

test('Order plan automatically selects 0.99 fractional shares to save fees when budget ~ 1 share', () => {
  const plan = calculateFutuOrderPlan(185, 192, true);
  assert.equal(plan.orderType, 'fractional');
  assert.equal(plan.shares, 0.99);
  assert.equal(plan.estimatedBuyFeeUsd, 0.99);
});

test('Market regime triggers RED (Cash is King) when QQQ < EMA50 or VIX >= 28', () => {
  const redByTrend = evaluateMarketRegime({
    qqq: { price: 470, changePct: -1.5, ema20: 490, ema50: 485 },
    spy: { price: 560, changePct: -1.0, ema20: 570, ema50: 555 },
    vix: { price: 20, changePct: 5 },
  });
  assert.equal(redByTrend.status, 'RED');
  assert.equal(redByTrend.allowNewEntries, false);

  const redByVix = evaluateMarketRegime({
    qqq: { price: 510, changePct: -2.0, ema20: 500, ema50: 480 },
    spy: { price: 590, changePct: -1.8, ema20: 580, ema50: 560 },
    vix: { price: 30.5, changePct: 18 },
  });
  assert.equal(redByVix.status, 'RED');
  assert.equal(redByVix.allowNewEntries, false);
});

test('Market regime triggers GREEN when QQQ & SPY are in uptrend with calm VIX', () => {
  const green = evaluateMarketRegime({
    qqq: { price: 520, changePct: 0.8, ema20: 510, ema50: 495 },
    spy: { price: 600, changePct: 0.5, ema20: 590, ema50: 575 },
    vix: { price: 15.2, changePct: -3.2 },
  });
  assert.equal(green.status, 'GREEN');
  assert.equal(green.allowNewEntries, true);
});

test('Technical indicators and stock analysis produce valid BUY plan on healthy pullback near EMA20', () => {
  const bars = [];
  let price = 180;
  for (let i = 0; i < 90; i++) {
    // Steady uptrend with gentle pullback at the end so price sits right near EMA20 (V2 sweet spot)
    const step = i >= 85 ? -0.45 : i % 3 === 0 ? -0.85 : 0.9;
    price += step;
    bars.push({
      date: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`,
      open: price - 0.5,
      high: price + 2.0,
      low: price - 1.8,
      close: price,
      volume: i === 89 ? 2500000 : 1400000,
    });
  }

  const ema20 = calcEMA(bars.map((b) => b.close), 20);
  const rsi = calcRSI(bars.map((b) => b.close), 14);
  const macd = calcMACD(bars.map((b) => b.close));
  const atr = calcATR(bars, 14);

  assert.ok(ema20[ema20.length - 1] > 180);
  assert.ok(rsi >= 48 && rsi <= 68, `Expected healthy RSI, got ${rsi}`);
  assert.ok(atr > 0);
  assert.equal(typeof macd.histogram, 'number');

  const greenRegime = evaluateMarketRegime({
    qqq: { price: 520, changePct: 0.8, ema20: 510, ema50: 495 },
    spy: { price: 600, changePct: 0.5, ema20: 590, ema50: 575 },
    vix: { price: 15, changePct: -2 },
  });

  const analysis = analyzeStock({
    meta: { symbol: 'TEST', name: '測試龍頭', sector: '科技巨頭', fractionalEligible: true },
    bars,
    livePrice: price,
    prevClose: bars[bars.length - 2].close,
    preMarketPrice: price * 1.008,
    preMarketChangePct: 0.8,
    spyReturn20d: 1.5,
    marketRegime: greenRegime,
    defaultBudgetUsd: 192,
    maxStopLossPct: 0.09,
  });

  assert.ok(analysis.score >= 72, `Expected strong V2 score >= 72, got ${analysis.score}`);
  assert.equal(analysis.verdict, 'BUY');
  assert.ok(analysis.tradePlan.stopLoss < analysis.price);
  assert.ok(analysis.tradePlan.stopLossPct <= 9.05);
  assert.ok(analysis.tradePlan.target1 > analysis.price);
  assert.equal(analysis.futuPlanHalf.orderType, 'fractional');

  // Real 7-day pre-earnings guard blocks BUY cleanly
  const blockedEarnings = analyzeStock({
    meta: { symbol: 'TEST', name: '測試龍頭', sector: '科技巨頭', fractionalEligible: true },
    bars,
    livePrice: price,
    prevClose: bars[bars.length - 2].close,
    preMarketPrice: price * 1.008,
    preMarketChangePct: 0.8,
    spyReturn20d: 1.5,
    marketRegime: greenRegime,
    defaultBudgetUsd: 192,
    maxStopLossPct: 0.09,
    earningsDaysAway: 5,
    earningsDate: '2027-01-28',
  });
  assert.equal(blockedEarnings.verdict, 'AVOID');
  assert.equal(blockedEarnings.verdictLabel, '臨近財報・避雷');
  assert.ok(blockedEarnings.warnings.some((w) => w.includes('2027-01-28')));
});

test('Anti-chasing protection blocks BUY verdict when stock is overbought or stretched above EMA20', () => {
  const bars = [];
  let price = 150;
  for (let i = 0; i < 90; i++) {
    price += i % 6 === 0 ? -0.3 : 1.5;
    bars.push({
      date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`,
      open: price - 0.5,
      high: price + 2.0,
      low: price - 1.5,
      close: price,
      volume: 2000000,
    });
  }

  const greenRegime = evaluateMarketRegime({
    qqq: { price: 520, changePct: 0.8, ema20: 510, ema50: 495 },
    spy: { price: 600, changePct: 0.5, ema20: 590, ema50: 575 },
    vix: { price: 15, changePct: -2 },
  });

  const analysis = analyzeStock({
    meta: { symbol: 'HOT', name: '過熱測試股', sector: '高彈性動能', fractionalEligible: true },
    bars,
    livePrice: price,
    prevClose: bars[bars.length - 2].close,
    preMarketPrice: price * 1.01,
    preMarketChangePct: 1.0,
    spyReturn20d: 1.0,
    marketRegime: greenRegime,
  });

  assert.ok(analysis.indicators.rsi14 > 70);
  assert.notEqual(analysis.verdict, 'BUY');
  assert.ok(analysis.warnings.some((w) => w.includes('超買') || w.includes('偏離')));
});

test('Sell decision engine triggers SELL_NOW on stop hit, RED market weakness, and UPDATE_STOP on +10% gain', async () => {
  const { evaluatePositionStop } = await import('../../src/utils/futuMath.js');
  const { parseEarningsDateText } = await import('./marketData.mjs');

  const parsedEarn = parseEarningsDateText(
    'Earnings announcement* for AMZN: Feb 04, 2027',
    new Date('2027-01-02T12:00:00Z')
  );
  assert.equal(parsedEarn.earningsDate, '2027-02-04');
  assert.equal(parsedEarn.earningsDaysAway, 33);

  const basePos = {
    symbol: 'META',
    entryPrice: 100,
    shares: 1.9,
    stopLoss: 91,
    currentStopLoss: 91,
    peakPrice: 100,
    openedAt: new Date().toISOString(),
  };

  // 1. Healthy hold
  const holdRes = evaluatePositionStop(basePos, 103, {
    marketRegime: { status: 'GREEN' },
    stockScan: { indicators: { ema20: 99, ema50: 95, rsi14: 60 } },
  });
  assert.equal(holdRes.sellDecision.action, 'HOLD');

  // 2. Hit stop-loss -> SELL_NOW
  const stopHitRes = evaluatePositionStop(basePos, 90.5, {
    marketRegime: { status: 'GREEN' },
  });
  assert.equal(stopHitRes.sellDecision.action, 'SELL_NOW');
  assert.equal(stopHitRes.alertLevel, 'TRIGGERED');

  // 3. Reached +11% -> UPDATE_STOP to breakeven ($101.50)
  const breakevenRes = evaluatePositionStop(basePos, 111, {
    marketRegime: { status: 'GREEN' },
    stockScan: { indicators: { ema20: 102, ema50: 96, rsi14: 64 } },
  });
  assert.equal(breakevenRes.sellDecision.action, 'UPDATE_STOP');
  assert.equal(breakevenRes.recommendedStop, 101.5);

  // 4. RED market while in profit (+5%) & broken EMA20 -> SELL_NOW to protect profit
  const redMarketRes = evaluatePositionStop(basePos, 105, {
    marketRegime: { status: 'RED' },
    stockScan: { indicators: { ema20: 107, ema50: 100, rsi14: 50 } },
  });
  assert.equal(redMarketRes.sellDecision.action, 'SELL_NOW');

  // 5. Dual profit modes at +17% target reached
  const dualRes = evaluatePositionStop(basePos, 117, {
    marketRegime: { status: 'GREEN' },
    profitMode: 'both',
    targetProfitPct: 16,
  });
  assert.equal(dualRes.sellDecision.action, 'TARGET_DUAL');
  assert.ok(dualRes.guaranteedFloorPnlUsd > 0);

  const targetExitRes = evaluatePositionStop(basePos, 117, {
    marketRegime: { status: 'GREEN' },
    profitMode: 'target_exit',
    targetProfitPct: 16,
  });
  assert.equal(targetExitRes.sellDecision.action, 'SELL_NOW');
  assert.equal(targetExitRes.alertLevel, 'TARGET_HIT');

  const trailingOnlyRes = evaluatePositionStop(basePos, 117, {
    marketRegime: { status: 'GREEN' },
    profitMode: 'trailing',
    targetProfitPct: 16,
  });
  assert.equal(trailingOnlyRes.sellDecision.action, 'UPDATE_STOP');
});

test('Pre-market notification formats clean Cantonese WhatsApp message and enforces NY DST pre-market window', async () => {
  const { buildPreMarketMessage, shouldSendNotification } = await import('../send-notify.mjs');

  assert.equal(shouldSendNotification('workflow_dispatch').send, true);
  assert.equal(shouldSendNotification('push').send, false);

  // Monday 2026-12-28 14:15 UTC = 09:15 EST (Winter NY pre-market window -> should send!)
  assert.equal(shouldSendNotification('schedule', new Date('2026-12-28T14:15:00Z')).send, true);
  // Monday 2026-12-28 13:15 UTC = 08:15 EST (Summer cron firing in winter -> skip to avoid duplicate!)
  assert.equal(shouldSendNotification('schedule', new Date('2026-12-28T13:15:00Z')).send, false);
  // Monday 2026-07-06 13:15 UTC = 09:15 EDT (Summer NY pre-market window -> should send!)
  assert.equal(shouldSendNotification('schedule', new Date('2026-07-06T13:15:00Z')).send, true);

  const msg = buildPreMarketMessage({
    generatedAtHkt: '28/12/2026 22:15 HKT',
    usdHkd: 7.78,
    marketRegime: { status: 'GREEN', label: '綠燈・順勢進攻', allowNewEntries: true },
    stocks: [
      {
        symbol: 'META',
        name: 'Meta Platforms',
        score: 94,
        price: 736.89,
        dayChangePct: 0.91,
        verdict: 'BUY',
        tradePlan: { stopLoss: 695.1, stopLossPct: 5.67, target1: 828.83, target1Pct: 12.48 },
        futuPlanHalf: {
          orderType: 'fractional',
          investAmountUsd: 190,
          estimatedBuyFeeUsd: 0.99,
          estimatedRoundTripFeeUsd: 1.98,
        },
      },
    ],
  });

  assert.ok(msg.includes('META'));
  assert.ok(msg.includes('碎股免佣'));
  assert.ok(msg.includes('https://step520-dot.github.io/futu-3k-quant/'));

  // Test MY_HOLDINGS parsing & holdings section in WhatsApp message
  const { parseHoldingsEnv } = await import('../send-notify.mjs');
  const holdings = parseHoldingsEnv('AMZN:273.15:0.7:254.03:314.12');
  assert.equal(holdings.length, 1);
  assert.equal(holdings[0].symbol, 'AMZN');
  assert.equal(holdings[0].stopLoss, 254.03);
  assert.equal(holdings[0].targetPrice, 314.12);

  const msgWithHoldings = buildPreMarketMessage(
    {
      generatedAtHkt: '29/12/2026 22:15 HKT',
      usdHkd: 7.78,
      marketRegime: { status: 'GREEN', label: '綠燈・順勢進攻', allowNewEntries: true },
      stocks: [
        {
          symbol: 'AMZN',
          name: '亞馬遜',
          score: 90,
          price: 274.04,
          dayChangePct: 0.3,
          verdict: 'BUY',
          indicators: { ema20: 262.85, ema50: 259.1, rsi14: 63.4 },
          tradePlan: { stopLoss: 261.25, stopLossPct: 4.7, target1: 302.72, target1Pct: 10.5 },
          futuPlanHalf: { orderType: 'fractional', investAmountUsd: 190, estimatedBuyFeeUsd: 0.99, estimatedRoundTripFeeUsd: 1.98 },
        },
        {
          symbol: 'META',
          name: 'Meta Platforms',
          score: 94,
          price: 736.89,
          dayChangePct: 0.91,
          verdict: 'BUY',
          indicators: { ema20: 700, ema50: 680, rsi14: 61 },
          tradePlan: { stopLoss: 695.1, stopLossPct: 5.67, target1: 828.83, target1Pct: 12.48 },
          futuPlanHalf: { orderType: 'fractional', investAmountUsd: 190, estimatedBuyFeeUsd: 0.99, estimatedRoundTripFeeUsd: 1.98 },
        },
      ],
    },
    holdings
  );
  assert.ok(msgWithHoldings.includes('持倉專注盯盤'));
  assert.ok(msgWithHoldings.includes('我的持倉盯盤'));
  assert.ok(msgWithHoldings.includes('AMZN'));
  assert.ok(msgWithHoldings.includes('暫停推介新股'));
  assert.equal(msgWithHoldings.includes('今日首選'), false);
  assert.equal(msgWithHoldings.includes('今日新倉推介'), false);
  assert.equal(msgWithHoldings.includes('META'), false);
  assert.ok(msgWithHoldings.includes('#sync='));

  const { encodeHoldingsSync, decodeHoldingsSync } = await import('../../src/utils/futuMath.js');
  const token = encodeHoldingsSync('AMZN:273.15:0.7:254.03:314.12');
  assert.ok(/^[A-Za-z0-9_-]+$/.test(token), 'Sync token must be URL-safe for WhatsApp');
  const decoded = decodeHoldingsSync(token);
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].symbol, 'AMZN');
  assert.equal(decoded[0].entryPrice, 273.15);
  assert.equal(decoded[0].shares, 0.7);
  assert.equal(decoded[0].stopLoss, 254.03);
  assert.equal(decoded[0].targetPrice, 314.12);
});

test('resolvePositionPrice automatically prefers newer scan prices over stale manual prices', async () => {
  const { resolvePositionPrice } = await import('../../src/utils/futuMath.js');

  const scanMap = { AMZN: { symbol: 'AMZN', price: 281.5 } };
  const scanGeneratedAt = '2026-12-29T16:30:00.000Z';

  // 1. Legacy manualPrice without manualPriceAt -> auto scan price wins!
  const legacyManual = resolvePositionPrice(
    { symbol: 'AMZN', entryPrice: 273.15, manualPrice: 270.0 },
    { scanMap, scanGeneratedAt }
  );
  assert.equal(legacyManual.source, 'scan');
  assert.equal(legacyManual.price, 281.5);

  // 2. Older manualPrice entered before latest scan -> auto scan price wins!
  const olderManual = resolvePositionPrice(
    {
      symbol: 'AMZN',
      entryPrice: 273.15,
      manualPrice: 275.0,
      manualPriceAt: '2026-12-29T14:00:00.000Z',
    },
    { scanMap, scanGeneratedAt }
  );
  assert.equal(olderManual.source, 'scan');
  assert.equal(olderManual.price, 281.5);

  // 3. Fresh manual test price entered AFTER latest scan -> manual price wins until next scan
  const freshManual = resolvePositionPrice(
    {
      symbol: 'AMZN',
      entryPrice: 273.15,
      manualPrice: 290.0,
      manualPriceAt: '2026-12-29T17:00:00.000Z',
    },
    { scanMap, scanGeneratedAt }
  );
  assert.equal(freshManual.source, 'manual');
  assert.equal(freshManual.price, 290.0);

  // 4. Live Finnhub quote overrides everything
  const live = resolvePositionPrice(
    {
      symbol: 'AMZN',
      entryPrice: 273.15,
      manualPrice: 290.0,
      manualPriceAt: '2026-12-29T17:00:00.000Z',
    },
    {
      liveQuotes: { AMZN: { price: 284.25 } },
      scanMap,
      scanGeneratedAt,
    }
  );
  assert.equal(live.source, 'live');
  assert.equal(live.price, 284.25);

  // 5. Fallback to entry price if symbol is not in scanMap
  const fallback = resolvePositionPrice(
    { symbol: 'CUSTOM', entryPrice: 120.5 },
    { scanMap, scanGeneratedAt }
  );
  assert.equal(fallback.source, 'entry');
  assert.equal(fallback.price, 120.5);
});

test('Mid-session emergency monitor alerts immediately when market flips RED and deduplicates same-day repeats', async () => {
  const { evaluateNotificationPlan, buildMidSessionAlertMessage } = await import(
    '../send-notify.mjs'
  );

  const holdings = [
    { symbol: 'AMZN', entryPrice: 273.15, shares: 0.7, stopLoss: 254.03, targetPrice: 314.12 },
  ];

  // Mid-session US time: Wed 2026-12-30 16:45 UTC = 11:45 EST (00:45 HKT)
  const midSessionNow = new Date('2026-12-30T16:45:00Z');

  // 1. Normal GREEN market + HOLD position -> stays silent!
  const calmScan = {
    generatedAtHkt: '31/12/2026 00:45 HKT',
    usdHkd: 7.78,
    marketRegime: { status: 'GREEN', label: '綠燈・順勢進攻' },
    stocks: [{ symbol: 'AMZN', price: 278.0, indicators: { ema20: 270, ema50: 260, rsi14: 60 } }],
  };
  const calmPlan = evaluateNotificationPlan({
    eventName: 'schedule',
    now: midSessionNow,
    scan: calmScan,
    holdings,
    prevState: { dateNy: '2026-12-30', dailySent: true, lastRegime: 'GREEN', sentKeys: [] },
  });
  assert.equal(calmPlan.send, false);

  // 2. Market suddenly flips RED mid-session & AMZN slips below EMA20 -> triggers emergency alert immediately!
  const redScan = {
    generatedAtHkt: '31/12/2026 01:15 HKT',
    usdHkd: 7.78,
    marketRegime: {
      status: 'RED',
      label: '紅燈・現金為王',
      indicators: { qqq: { price: 669.63, ema50: 672.88 }, vix: { price: 16.82 } },
    },
    stocks: [{ symbol: 'AMZN', price: 282.0, indicators: { ema20: 285, ema50: 260, rsi14: 52 } }],
  };
  const redPlan = evaluateNotificationPlan({
    eventName: 'schedule',
    now: new Date('2026-12-30T17:15:00Z'),
    scan: redScan,
    holdings,
    prevState: calmPlan.nextState,
  });
  assert.equal(redPlan.send, true);
  assert.equal(redPlan.mode, 'emergency');
  assert.ok(redPlan.triggers.some((t) => t.key === 'REGIME_RED'));
  assert.ok(redPlan.triggers.some((t) => t.key === 'AMZN:SELL_NOW'));

  const alertMsg = buildMidSessionAlertMessage(redScan, holdings, redPlan.triggers);
  assert.ok(alertMsg.includes('美股盤中突然轉紅燈'));
  assert.ok(alertMsg.includes('AMZN'));
  assert.ok(alertMsg.includes('#sync='));

  // 3. Next 30-min scan still RED -> deduplicated, does NOT spam!
  const repeatPlan = evaluateNotificationPlan({
    eventName: 'schedule',
    now: new Date('2026-12-30T17:45:00Z'),
    scan: redScan,
    holdings,
    prevState: redPlan.nextState,
  });
  assert.equal(repeatPlan.send, false);

  // 4. Next trading day (2026-12-31 09:15 EST = 14:15 UTC) resets dailySent and sends pre-market summary!
  const nextDayPlan = evaluateNotificationPlan({
    eventName: 'schedule',
    now: new Date('2026-12-31T14:15:00Z'),
    scan: redScan,
    holdings,
    prevState: redPlan.nextState,
  });
  assert.equal(nextDayPlan.send, true);
  assert.equal(nextDayPlan.mode, 'daily');
});


