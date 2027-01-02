import React, { useState } from 'react';
import {
  AlertOctagon,
  ArrowUpCircle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FlaskConical,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  calculateFutuFee,
  evaluatePositionStop,
  getGrowthStage,
  getTrendColor,
  resolvePositionPrice,
  round2,
  round4,
} from '../utils/futuMath.js';

export default function PortfolioTracker({
  positions,
  trades,
  scanMap,
  scanGeneratedAt,
  scanGeneratedAtHkt,
  marketRegime,
  liveQuotes,
  settings,
  loadingScan,
  refreshingQuotes,
  prefillBuy,
  onClearPrefill,
  onAddPosition,
  onUpdatePosition,
  onClosePosition,
  onDeletePosition,
  onRefreshScan,
  onRefreshLiveQuotes,
}) {
  const usdHkd = settings.usdHkd || 7.78;
  const initialCapitalUsd = round2(settings.initialCapitalHkd / usdHkd);

  const [showAddForm, setShowAddForm] = useState(Boolean(prefillBuy));
  // Beginner-friendly: default to entering USD amount (e.g. $190) instead of fractional decimals
  const [inputMode, setInputMode] = useState('amount'); // 'amount' | 'shares'
  const [formSymbol, setFormSymbol] = useState(prefillBuy?.symbol || '');
  const [formEntryPrice, setFormEntryPrice] = useState(prefillBuy?.entryPrice || '');
  const [formAmountUsd, setFormAmountUsd] = useState('');
  const [formShares, setFormShares] = useState(prefillBuy?.shares || '');
  const [formStopLoss, setFormStopLoss] = useState(prefillBuy?.stopLoss || '');

  const [closingPos, setClosingPos] = useState(null);
  const [closePriceInput, setClosePriceInput] = useState('');
  const [guidePos, setGuidePos] = useState(null);
  const [manualPriceEditing, setManualPriceEditing] = useState({});
  const [openSimulator, setOpenSimulator] = useState({});

  React.useEffect(() => {
    if (prefillBuy) {
      const price = Number(prefillBuy.entryPrice || 0);
      const shares = Number(prefillBuy.shares || 0);
      setFormSymbol(prefillBuy.symbol || '');
      setFormEntryPrice(price > 0 ? String(price) : '');
      setFormShares(shares > 0 ? String(shares) : '');
      setFormAmountUsd(price > 0 && shares > 0 ? String(round2(price * shares)) : '190');
      setFormStopLoss(prefillBuy.stopLoss ? String(prefillBuy.stopLoss) : '');
      setInputMode('amount');
      setShowAddForm(true);
    }
  }, [prefillBuy]);

  // Compute portfolio KPIs
  const realizedNetPnlUsd = round2(trades.reduce((acc, t) => acc + Number(t.netPnlUsd || 0), 0));
  const totalClosedFeesUsd = round2(trades.reduce((acc, t) => acc + Number(t.totalFeesUsd || 0), 0));

  const evaluatedPositions = positions.map((pos) => {
    const priceInfo = resolvePositionPrice(pos, {
      liveQuotes,
      scanMap,
      scanGeneratedAt,
    });
    const evalResult = evaluatePositionStop(pos, priceInfo.price, {
      stockScan: scanMap[pos.symbol] || null,
      marketRegime,
      profitMode: settings.profitMode || 'both',
      targetProfitPct: settings.targetProfitPct || 15,
    });
    return { pos, evalResult, priceInfo };
  });

  const investedCostUsd = round2(
    evaluatedPositions.reduce((acc, { evalResult }) => acc + evalResult.costBasisUsd, 0)
  );
  const openMarketValueNetUsd = round2(
    evaluatedPositions.reduce(
      (acc, { evalResult }) => acc + (evalResult.grossValueUsd - evalResult.estSellFeeUsd),
      0
    )
  );
  const unrealizedPnlUsd = round2(
    evaluatedPositions.reduce((acc, { evalResult }) => acc + evalResult.netPnlUsd, 0)
  );

  const availableCashUsd = round2(
    Math.max(0, initialCapitalUsd + realizedNetPnlUsd - investedCostUsd)
  );
  const totalEquityUsd = round2(availableCashUsd + openMarketValueNetUsd);
  const totalEquityHkd = Math.round(totalEquityUsd * usdHkd);
  const totalNetPnlUsd = round2(totalEquityUsd - initialCapitalUsd);
  const totalNetPnlHkd = Math.round(totalNetPnlUsd * usdHkd);
  const totalNetPnlPct =
    initialCapitalUsd > 0 ? round2((totalNetPnlUsd / initialCapitalUsd) * 100) : 0;

  const growthStage = getGrowthStage(totalEquityUsd);

  const computedShares =
    inputMode === 'amount'
      ? Number(formEntryPrice) > 0 && Number(formAmountUsd) > 0
        ? round4(Number(formAmountUsd) / Number(formEntryPrice))
        : 0
      : Number(formShares) || 0;

  const previewBuyFee = calculateFutuFee(computedShares, Number(formEntryPrice));

  function handleSubmitBuy(e) {
    e.preventDefault();
    const symbol = formSymbol.trim().toUpperCase();
    const entryPrice = Number(formEntryPrice);
    const shares = computedShares;
    const stopLoss =
      Number(formStopLoss) > 0
        ? Number(formStopLoss)
        : round2(entryPrice * (1 - settings.maxStopLossPct / 100));
    const targetPct = Number(settings.targetProfitPct) || 15;
    const targetPrice =
      Number(prefillBuy?.targetPrice) > entryPrice
        ? round2(Number(prefillBuy.targetPrice))
        : round2(entryPrice * (1 + targetPct / 100));

    if (!symbol || !entryPrice || !shares || entryPrice <= 0 || shares <= 0) return;

    const fee = calculateFutuFee(shares, entryPrice);
    onAddPosition({
      id: `pos_${Date.now()}`,
      symbol,
      name: scanMap[symbol]?.name || symbol,
      entryPrice: round2(entryPrice),
      shares,
      buyFeeUsd: fee.totalFee,
      orderType: fee.orderType,
      stopLoss: round2(stopLoss),
      currentStopLoss: round2(stopLoss),
      targetPrice,
      peakPrice: round2(entryPrice),
      openedAt: new Date().toISOString(),
    });

    setFormSymbol('');
    setFormEntryPrice('');
    setFormAmountUsd('');
    setFormShares('');
    setFormStopLoss('');
    setShowAddForm(false);
    if (onClearPrefill) onClearPrefill();
  }

  function handleLoadDemoPosition() {
    const sampleStock = scanMap.META || scanMap.AMZN || scanMap.QQQ || Object.values(scanMap)[0];
    const sym = sampleStock?.symbol || 'META';
    const currentPrice = sampleStock?.price || 700;
    const targetPct = Number(settings.targetProfitPct) || 15;
    // Simulate +16% gain so beginner immediately sees the Dual Target Profit-Taking card!
    const demoEntry = round2(currentPrice / (1 + (targetPct + 1) / 100));
    const demoShares = round4(190 / demoEntry);
    const demoStop = round2(demoEntry * 0.93);
    const demoTarget = round2(demoEntry * (1 + targetPct / 100));
    const fee = calculateFutuFee(demoShares, demoEntry);

    onAddPosition({
      id: `demo_${Date.now()}`,
      isDemo: true,
      symbol: sym,
      name: `${sampleStock?.name || sym}（試玩範例）`,
      entryPrice: demoEntry,
      shares: demoShares,
      buyFeeUsd: fee.totalFee,
      orderType: fee.orderType,
      stopLoss: demoStop,
      currentStopLoss: demoStop,
      targetPrice: demoTarget,
      peakPrice: currentPrice,
      openedAt: new Date(Date.now() - 6 * 86400000).toISOString(),
    });
  }

  function handleConfirmClose(e) {
    e.preventDefault();
    if (!closingPos) return;
    const exitPrice = Number(closePriceInput);
    if (!exitPrice || exitPrice <= 0) return;
    onClosePosition(closingPos.pos, exitPrice);
    setClosingPos(null);
    setClosePriceInput('');
  }

  const wins = trades.filter((t) => Number(t.netPnlUsd) > 0).length;
  const winRate = trades.length > 0 ? Math.round((wins / trades.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Cards (HKD Prominent!) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>帳戶總值</span>
            <Wallet className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            HK${totalEquityHkd.toLocaleString()}
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
            ≈ US${totalEquityUsd.toFixed(2)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>累計淨賺蝕（已扣費）</span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${getTrendColor(
              totalNetPnlUsd,
              settings.colorMode
            )}`}
          >
            {totalNetPnlHkd >= 0 ? '+' : ''}HK${totalNetPnlHkd.toLocaleString()}
          </div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${getTrendColor(
              totalNetPnlPct,
              settings.colorMode
            )}`}
          >
            {totalNetPnlPct >= 0 ? '+' : ''}
            {totalNetPnlPct.toFixed(2)}%（{totalNetPnlUsd >= 0 ? '+' : ''}US${totalNetPnlUsd.toFixed(2)}）
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">剩餘可用現金</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            HK${Math.round(availableCashUsd * usdHkd).toLocaleString()}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            US${availableCashUsd.toFixed(2)}・持倉 {positions.length} / {settings.maxPositions} 隻
          </div>
        </div>

        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-800">
            <span>{growthStage.name}</span>
            <span className="font-mono">{growthStage.progressPct}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-indigo-100">
            <div
              className="h-full rounded-full bg-indigo-600 transition-all"
              style={{ width: `${growthStage.progressPct}%` }}
            />
          </div>
          <div className="mt-2 text-[11px] text-indigo-700 leading-snug">
            下個里程碑：約 HK${Math.round(growthStage.nextMilestoneUsd * usdHkd).toLocaleString()}
          </div>
        </div>
      </section>

      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-600" />
            我的持倉與止蝕提醒（{positions.length} 隻）
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            帳面未實現：{unrealizedPnlUsd >= 0 ? '+' : ''}HK${Math.round(unrealizedPnlUsd * usdHkd)}
            ｜現價自動更新：<strong className="text-slate-700">{scanGeneratedAtHkt || '載入中…'}</strong>
            （美股盤中每 30 分鐘自動刷新・突轉紅燈或觸發賣出會即時 WhatsApp 警報）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              onRefreshScan?.();
              if (settings.finnhubApiKey?.trim()) {
                onRefreshLiveQuotes?.();
              }
            }}
            disabled={loadingScan || refreshingQuotes}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition shadow-sm disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingScan || refreshingQuotes ? 'animate-spin' : ''}`}
            />
            {settings.finnhubApiKey?.trim() ? '即時刷新現價' : '刷新最新報價'}
          </button>
          <button
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition shadow-sm"
          >
            <Plus className="h-4 w-4" />
            記低新買入
          </button>
        </div>
      </div>

      {/* Add Position Form (Supports Amount OR Shares!) */}
      {showAddForm && (
        <form
          onSubmit={handleSubmitBuy}
          className="rounded-2xl border-2 border-indigo-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900">記低喺富途買咗邊隻（唔使自己計小數點！）</h4>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
              <button
                type="button"
                onClick={() => setInputMode('amount')}
                className={`rounded-lg px-2.5 py-1 font-semibold ${
                  inputMode === 'amount' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'
                }`}
              >
                按買入金額（推薦）
              </button>
              <button
                type="button"
                onClick={() => setInputMode('shares')}
                className={`rounded-lg px-2.5 py-1 font-semibold ${
                  inputMode === 'shares' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'
                }`}
              >
                按股數輸入
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">股票代號</label>
              <input
                required
                placeholder="例如 META / QQQ"
                value={formSymbol}
                onChange={(e) => setFormSymbol(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase focus:border-indigo-500 focus:outline-none"
              />
            </div>

            {inputMode === 'amount' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">買入總金額 (US$)</label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="5"
                  placeholder="例如 190"
                  value={formAmountUsd}
                  onChange={(e) => setFormAmountUsd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">買入股數</label>
                <input
                  required
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  placeholder="例如 0.2578"
                  value={formShares}
                  onChange={(e) => setFormShares(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">成交價 (US$)</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="例如 736.89"
                value={formEntryPrice}
                onChange={(e) => {
                  setFormEntryPrice(e.target.value);
                  const p = Number(e.target.value);
                  if (p > 0) {
                    setFormStopLoss(String(round2(p * (1 - settings.maxStopLossPct / 100))));
                  }
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-rose-600 mb-1">
                止蝕價 (預設 -{settings.maxStopLossPct}%)
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="自動計算"
                value={formStopLoss}
                onChange={(e) => setFormStopLoss(e.target.value)}
                className="w-full rounded-xl border border-rose-200 bg-rose-50/40 px-3 py-2 text-sm font-mono text-rose-700 focus:border-rose-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="text-slate-600">
              自動換算：<strong>{computedShares || 0} 股</strong>（
              <strong className="text-indigo-700">
                {previewBuyFee.orderType === 'fractional' ? '碎股省費' : '整股'}
              </strong>
              ）｜富途買入費約{' '}
              <strong className="font-mono text-slate-900">
                US${previewBuyFee.totalFee.toFixed(2)}（HK${Math.round(previewBuyFee.totalFee * usdHkd)}）
              </strong>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddForm(false);
                  if (onClearPrefill) onClearPrefill();
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
              >
                確認記錄
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Open Positions or Beginner Demo Empty State */}
      {evaluatedPositions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-7 text-center space-y-3">
          <p className="text-base font-bold text-slate-800">目前未有持倉紀錄（空倉觀望中）</p>
          <p className="mx-auto max-w-md text-xs text-slate-500 leading-relaxed">
            喺「每日盤前掃描」睇啱心水股票並於富途買入後，按「記低買入」，呢度就會幫你實時盯住止蝕線同保本位。未落真錢前，你可以先按下面試玩一次！
          </p>
          <div className="pt-1">
            <button
              onClick={handleLoadDemoPosition}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 transition"
            >
              <FlaskConical className="h-4 w-4" />
              一鍵載入範例持倉試玩（睇下止蝕提醒點運作）
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {evaluatedPositions.map(({ pos, evalResult, priceInfo }) => {
            const netPnlHkd = Math.round(evalResult.netPnlUsd * usdHkd);
            const isSimulatorOpen = Boolean(openSimulator[pos.id]) || priceInfo.source === 'manual';
            const alertStyles =
              evalResult.alertLevel === 'TRIGGERED'
                ? 'border-rose-400 bg-rose-50/50 ring-2 ring-rose-200'
                : evalResult.alertLevel === 'WARNING'
                  ? 'border-amber-300 bg-amber-50/40'
                  : evalResult.alertLevel === 'RAISE_STOP'
                    ? 'border-emerald-300 bg-emerald-50/40'
                    : 'border-slate-200 bg-white';

            const priceSourceBadge =
              priceInfo.source === 'live'
                ? { text: '🟢 即時報價', cls: 'bg-emerald-100 text-emerald-800' }
                : priceInfo.source === 'manual'
                  ? { text: '🧪 手動試價中', cls: 'bg-amber-100 text-amber-800' }
                  : priceInfo.source === 'scan'
                    ? {
                        text: `🔄 自動更新${scanGeneratedAtHkt ? `・${scanGeneratedAtHkt}` : ''}`,
                        cls: 'bg-indigo-50 text-indigo-700',
                      }
                    : { text: '暫用買入價（未在20隻掃描清單）', cls: 'bg-slate-100 text-slate-600' };

            return (
              <div key={pos.id} className={`rounded-2xl border p-5 shadow-sm space-y-4 ${alertStyles}`}>
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xl font-bold text-slate-900">{pos.symbol}</span>
                      <span className="text-xs text-slate-500">{pos.name}</span>
                      {pos.isDemo && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          試玩範例・可隨時刪除
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 font-mono">
                      買入價 ${pos.entryPrice.toFixed(2)} × {pos.shares} 股（持倉 {evalResult.daysHeld} 日）
                    </div>
                    {scanMap[pos.symbol]?.indicators?.earningsDate && (() => {
                      const eDate = scanMap[pos.symbol].indicators.earningsDate;
                      const eDays = scanMap[pos.symbol].indicators.earningsDaysAway;
                      const isDanger = typeof eDays === 'number' && eDays >= 0 && eDays <= 7;
                      return (
                        <div className="mt-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              isDanger
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                            }`}
                          >
                            {isDanger ? '💣' : '📅'} 下次財報：{eDate}
                            {typeof eDays === 'number' ? `（尚餘 ${eDays} 日${isDanger ? '・高危跳空期！' : ''}）` : ''}
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="text-right">
                    <div
                      className={`font-mono text-lg font-extrabold tabular-nums ${getTrendColor(
                        evalResult.netPnlUsd,
                        settings.colorMode
                      )}`}
                    >
                      {netPnlHkd >= 0 ? '+' : ''}HK${netPnlHkd.toLocaleString()}
                    </div>
                    <div
                      className={`font-mono text-xs font-semibold tabular-nums ${getTrendColor(
                        evalResult.netPnlPct,
                        settings.colorMode
                      )}`}
                    >
                      {evalResult.netPnlPct >= 0 ? '+' : ''}
                      {evalResult.netPnlPct.toFixed(2)}%（US${evalResult.netPnlUsd.toFixed(2)}）
                    </div>
                  </div>
                </div>

                {/* Giant "Should I Sell Today?" Traffic Light Card */}
                {(() => {
                  const dec = evalResult.sellDecision;
                  const floorPnlHkd = Math.round(evalResult.guaranteedFloorPnlUsd * usdHkd);
                  const boxStyle =
                    dec?.action === 'SELL_NOW'
                      ? 'bg-rose-600 text-white border-rose-700'
                      : dec?.action === 'TARGET_DUAL'
                        ? 'bg-emerald-50 text-emerald-950 border-emerald-400 ring-1 ring-emerald-200'
                        : dec?.action === 'UPDATE_STOP'
                          ? 'bg-amber-50 text-amber-950 border-amber-300'
                          : dec?.action === 'WATCH_CLOSELY'
                            ? 'bg-orange-50 text-orange-950 border-orange-200'
                            : 'bg-emerald-50 text-emerald-950 border-emerald-200';
                  const badgeStyle =
                    dec?.action === 'SELL_NOW'
                      ? 'bg-white text-rose-700'
                      : dec?.action === 'TARGET_DUAL'
                        ? 'bg-emerald-600 text-white'
                        : dec?.action === 'UPDATE_STOP'
                          ? 'bg-amber-500 text-white'
                          : dec?.action === 'WATCH_CLOSELY'
                            ? 'bg-orange-500 text-white'
                            : 'bg-emerald-600 text-white';

                  return (
                    <div className={`rounded-xl border p-3.5 space-y-2.5 ${boxStyle}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">
                          今日放唔放？
                        </span>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold shadow-sm ${badgeStyle}`}>
                          {dec?.badge}
                        </span>
                      </div>
                      <div className="text-sm font-bold leading-snug">{dec?.headline}</div>
                      <p className="text-xs leading-relaxed opacity-90">{dec?.reason}</p>

                      {dec?.action === 'TARGET_DUAL' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          <div className="rounded-xl bg-white border border-emerald-200 p-3 space-y-1.5">
                            <div className="text-xs font-bold text-slate-900">選項 A：落袋為安（即放）</div>
                            <div className="text-[11px] text-slate-600">
                              而家喺富途賣出，實賺約{' '}
                              <strong className="font-mono text-emerald-700">
                                {netPnlHkd >= 0 ? '+' : ''}HK${netPnlHkd.toLocaleString()}
                              </strong>
                            </div>
                            {!pos.isDemo && (
                              <button
                                onClick={() => {
                                  setClosingPos({ pos, evalResult });
                                  setClosePriceInput(String(evalResult.price));
                                }}
                                className="w-full rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                我已沽出・記錄止盈
                              </button>
                            )}
                          </div>

                          <div className="rounded-xl bg-white border border-indigo-200 p-3 space-y-1.5">
                            <div className="text-xs font-bold text-indigo-950">選項 B：改高止蝕・博大浪</div>
                            <div className="text-[11px] text-slate-600">
                              止蝕改高至 <strong className="font-mono text-indigo-700">${evalResult.recommendedStop}</strong>
                              （保底賺約 <strong className="font-mono text-emerald-700">+HK${Math.max(0, floorPnlHkd)}</strong>）
                            </div>
                            <button
                              onClick={() =>
                                onUpdatePosition(pos.id, {
                                  currentStopLoss: evalResult.recommendedStop,
                                  peakPrice: evalResult.peakPrice,
                                })
                              }
                              className="w-full rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
                            >
                              已改富途止蝕・繼續拎住
                            </button>
                          </div>
                        </div>
                      )}

                      {dec?.action !== 'TARGET_DUAL' && evalResult.alertLevel === 'RAISE_STOP' && (
                        <button
                          onClick={() =>
                            onUpdatePosition(pos.id, {
                              currentStopLoss: evalResult.recommendedStop,
                              peakPrice: evalResult.peakPrice,
                            })
                          }
                          className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 shadow-sm"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          我已喺富途將止蝕改高至 US${evalResult.recommendedStop}
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Visual Price Progress Ruler: Stop-Loss -> Entry -> Breakeven (+8%) -> Trailing (+15%) */}
                <div className="rounded-xl bg-white/95 border border-slate-200 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-600">
                    <span>現價位置圖（一眼睇清離止蝕定離目標近）</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${priceSourceBadge.cls}`}>
                        {priceSourceBadge.text}
                      </span>
                      <span className="font-mono text-indigo-700 font-bold">
                        現價 ${evalResult.price.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="relative pt-2 pb-1">
                    {/* Track */}
                    <div className="h-2.5 w-full rounded-full bg-gradient-to-r from-rose-200 via-slate-200 to-emerald-200 relative">
                      {/* Stop-Loss Marker */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 h-3.5 w-1 rounded bg-rose-600"
                        style={{ left: `${evalResult.ruler.stopPct}%` }}
                        title={`止蝕 $${evalResult.activeStop}`}
                      />
                      {/* Entry Marker */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 h-3.5 w-1 rounded bg-slate-500"
                        style={{ left: `${evalResult.ruler.entryPct}%` }}
                        title={`買入 $${pos.entryPrice}`}
                      />
                      {/* Breakeven +10% Marker */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 h-3.5 w-1 rounded bg-emerald-600"
                        style={{ left: `${evalResult.ruler.breakevenPct}%` }}
                        title={`+10% 保本觸發 $${evalResult.breakevenTrigger}`}
                      />
                      {/* Trailing +16% Marker */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 h-3.5 w-1 rounded bg-indigo-600"
                        style={{ left: `${evalResult.ruler.trailingPct}%` }}
                        title={`+16% 移動鎖利 $${evalResult.trailingTrigger}`}
                      />
                      {/* Current Price Dot */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-4 w-4 rounded-full bg-slate-900 ring-2 ring-white shadow-md transition-all"
                        style={{ left: `${evalResult.ruler.currentPct}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[10px] font-mono text-center pt-0.5">
                    <div className="text-rose-600 font-semibold">
                      止蝕<br />${evalResult.activeStop.toFixed(1)}
                    </div>
                    <div className="text-slate-600">
                      買入<br />${pos.entryPrice.toFixed(1)}
                    </div>
                    <div className="text-emerald-700 font-semibold">
                      +10%保本<br />${evalResult.breakevenTrigger.toFixed(1)}
                    </div>
                    <div className="text-indigo-700 font-semibold">
                      +16%鎖利<br />${evalResult.trailingTrigger.toFixed(1)}
                    </div>
                  </div>
                </div>

                {/* Optional Collapsible Price Simulator (Hidden by default so users know price updates automatically) */}
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenSimulator((prev) => ({ ...prev, [pos.id]: !isSimulatorOpen }))
                      }
                      className="inline-flex items-center gap-1.5 font-semibold text-slate-600 hover:text-indigo-700 transition"
                    >
                      <FlaskConical className="h-3.5 w-3.5 text-indigo-500" />
                      <span>模擬試價（可選・平時會自動更新現價）</span>
                      {isSimulatorOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {priceInfo.source === 'manual' && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdatePosition(pos.id, { manualPrice: null, manualPriceAt: null });
                          setOpenSimulator((prev) => ({ ...prev, [pos.id]: false }));
                        }}
                        className="rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-200 transition"
                      >
                        恢復自動報價
                      </button>
                    )}
                  </div>

                  {isSimulatorOpen && (
                    <div className="mt-2.5 space-y-2 border-t border-slate-200/70 pt-2.5">
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        平時系統會喺開市前、盤中及收市後自動刷新現價，唔使手動入。只有想預先試計「升到／跌到邊個價會點」先需要輸入（下次系統自動掃描會自動覆蓋返最新價）：
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          placeholder="輸入想試算嘅股價 (US$)..."
                          value={manualPriceEditing[pos.id] ?? ''}
                          onChange={(e) =>
                            setManualPriceEditing((prev) => ({ ...prev, [pos.id]: e.target.value }))
                          }
                          className="flex-1 min-w-[160px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = Number(manualPriceEditing[pos.id]);
                            if (val > 0) {
                              onUpdatePosition(pos.id, {
                                manualPrice: round2(val),
                                manualPriceAt: new Date().toISOString(),
                                peakPrice: Math.max(Number(pos.peakPrice || pos.entryPrice), round2(val)),
                              });
                              setManualPriceEditing((prev) => ({ ...prev, [pos.id]: '' }));
                            }
                          }}
                          className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          試算呢個價
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                  <button
                    onClick={() => setGuidePos({ pos, evalResult })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    富途止蝕照抄卡
                  </button>

                  <div className="flex items-center gap-2">
                    {!pos.isDemo && (
                      <button
                        onClick={() => {
                          setClosingPos({ pos, evalResult });
                          setClosePriceInput(String(evalResult.price));
                        }}
                        className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition"
                      >
                        記錄賣出平倉
                      </button>
                    )}
                    <button
                      onClick={() => onDeletePosition(pos.id)}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs text-slate-500 hover:bg-slate-100 hover:text-rose-600 transition"
                      title={pos.isDemo ? '清除範例' : '刪除此記錄'}
                    >
                      <Trash2 className="h-4 w-4" />
                      {pos.isDemo && <span>清除範例</span>}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 1-Click Sync Holdings to Daily WhatsApp Watch */}
      {(() => {
        const realPositions = positions.filter((p) => !p.isDemo);
        if (realPositions.length === 0) {
          if (trades.length === 0) return null;
          return (
            <section className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-indigo-950">
                  📱 你已放晒所有持倉！記得更新 WhatsApp 通知切換返「推新股模式」
                </div>
                <div className="text-[11px] text-indigo-800">
                  去 GitHub Secrets 刪除 <code className="font-mono font-bold">MY_HOLDINGS</code>（或改做 <code className="font-mono font-bold">NONE</code>），每晚 WhatsApp 就會自動恢復推介新股。
                </div>
              </div>
              <a
                href={`https://github.com/${settings.repoSlug}/settings/secrets/actions`}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition text-center"
              >
                去 GitHub 清空
              </a>
            </section>
          );
        }

        const syncCode = realPositions
          .map((p) => {
            const stop = Number(p.currentStopLoss || p.stopLoss || round2(p.entryPrice * 0.93));
            const base = `${p.symbol}:${p.entryPrice}:${p.shares}:${stop}`;
            return p.targetPrice ? `${base}:${p.targetPrice}` : base;
          })
          .join(', ');

        return (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-bold text-emerald-950">
                📱 同步你呢 {realPositions.length} 隻持倉到每晚 WhatsApp 專注盯盤（更新 GitHub Secret：`MY_HOLDINGS`）
              </div>
              <div className="font-mono text-xs text-emerald-900 bg-white/90 border border-emerald-200 rounded-lg px-2.5 py-1.5 break-all">
                {syncCode}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(syncCode);
                  alert('已複製持倉同步碼！貼落 GitHub Secret 的 MY_HOLDINGS 就完成同步。');
                }}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition"
              >
                一鍵複製同步碼
              </button>
              <a
                href={`https://github.com/${settings.repoSlug}/settings/secrets/actions`}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 transition"
              >
                去 GitHub 貼上
              </a>
            </div>
          </section>
        );
      })()}

      {/* Closed Trade History */}
      {trades.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
            <div>
              <h4 className="text-sm font-bold text-slate-900">已平倉實戰戰績（{trades.length} 筆）</h4>
              <p className="text-xs text-slate-500">
                勝率：<strong>{winRate}%</strong>｜已實現淨賺蝕：
                <strong className={getTrendColor(realizedNetPnlUsd, settings.colorMode)}>
                  {' '}
                  {realizedNetPnlUsd >= 0 ? '+' : ''}HK${Math.round(realizedNetPnlUsd * usdHkd)}
                </strong>
                ｜累計手續費：US${totalClosedFeesUsd.toFixed(2)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">股票</th>
                  <th className="px-3 py-2.5 text-right">買入 → 賣出</th>
                  <th className="px-3 py-2.5 text-right">富途費</th>
                  <th className="px-4 py-2.5 text-right">淨賺蝕</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trades.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{t.symbol}</td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      ${Number(t.entryPrice).toFixed(2)} → ${Number(t.exitPrice).toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                      US${Number(t.totalFeesUsd).toFixed(2)}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono font-bold ${getTrendColor(
                        t.netPnlUsd,
                        settings.colorMode
                      )}`}
                    >
                      {t.netPnlUsd >= 0 ? '+' : ''}HK${Math.round(Number(t.netPnlUsd) * usdHkd)} ({t.netPnlPct >= 0 ? '+' : ''}
                      {t.netPnlPct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Futubull Stop-Loss Guide Modal (Fractional vs Whole Share Aware!) */}
      {guidePos && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setGuidePos(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {Number(guidePos.pos.shares) < 1 ? (
              <>
                <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardCheck className="h-5 w-5 text-indigo-600" />
                  富途碎股「到價提醒」照抄卡（{guidePos.pos.symbol}）
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  因為你持有 <strong>{guidePos.pos.shares} 股（碎股 &lt;1 股）</strong>，富途暫唔支援碎股條件單。請打開富途 → 進入{' '}
                  <strong>{guidePos.pos.symbol} 報價頁</strong> → 按最底 <strong>「提醒（鐘仔 🔔）」</strong> 設以下通知：
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between rounded-xl bg-rose-50 px-3.5 py-2.5 border border-rose-200">
                    <span className="text-rose-700 font-medium">跌破提醒（止蝕警報）</span>
                    <span className="font-mono font-bold text-rose-700">
                      US${guidePos.evalResult.recommendedStop.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-amber-50 px-3.5 py-2.5 border border-amber-200">
                    <span className="text-amber-800 font-medium">漲破提醒（+10% 保本）</span>
                    <span className="font-mono font-bold text-amber-800">
                      US${guidePos.evalResult.breakevenTrigger.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-emerald-50 px-3.5 py-2.5 border border-emerald-200">
                    <span className="text-emerald-800 font-medium">漲破提醒（目標止盈）</span>
                    <span className="font-mono font-bold text-emerald-700">
                      US${guidePos.evalResult.targetPrice.toFixed(2)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  提示：設好鐘仔後，富途手機 App 鎖屏都會自動監控；一旦「跌破提醒」響機，即刻打開富途以「僅盤中・市價/限價」賣出 {guidePos.pos.shares} 股止蝕。
                </p>
              </>
            ) : (
              <>
                <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardCheck className="h-5 w-5 text-indigo-600" />
                  富途牛牛止蝕單照抄卡（{guidePos.pos.symbol}）
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  打開富途牛牛 APP → 持倉 → 點選 <strong>{guidePos.pos.symbol}</strong> → 交易 → 揀{' '}
                  <strong>「條件單 → 止蝕限價單」</strong>，照下面填就搞掂：
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                    <span className="text-slate-600">方向與股數</span>
                    <span className="font-mono font-bold text-slate-900">賣出 {guidePos.pos.shares} 股</span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-rose-50 px-3.5 py-2.5 border border-rose-200">
                    <span className="text-rose-700 font-medium">觸發價</span>
                    <span className="font-mono font-bold text-rose-700">
                      US${guidePos.evalResult.recommendedStop.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                    <span className="text-slate-600">委託限價</span>
                    <span className="font-mono font-bold text-slate-900">
                      US${guidePos.evalResult.stopLimitPrice.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                    <span className="text-slate-600">有效期</span>
                    <span className="font-bold text-slate-900">撤單前有效（GTC）</span>
                  </div>
                  <div className="flex justify-between rounded-xl bg-emerald-50 px-3.5 py-2.5 border border-emerald-200">
                    <span className="text-emerald-800 font-medium">順手設富途「到價提醒」</span>
                    <span className="font-mono font-bold text-emerald-700">
                      目標 US${guidePos.evalResult.targetPrice.toFixed(2)}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">{guidePos.evalResult.stageHint}</p>
              </>
            )}
            <button
              onClick={() => setGuidePos(null)}
              className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              明白了，關閉
            </button>
          </div>
        </div>
      )}

      {/* Close Position Modal */}
      {closingPos && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setClosingPos(null)}
        >
          <form
            onSubmit={handleConfirmClose}
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-bold text-slate-900">
              記錄賣出平倉：{closingPos.pos.symbol}
            </h4>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                實際賣出成交價 (US$)
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={closePriceInput}
                onChange={(e) => setClosePriceInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 font-mono text-base focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClosingPos(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                確認平倉結算
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
