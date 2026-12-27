import React, { useState } from 'react';
import {
  AlertOctagon,
  ArrowUpCircle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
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
  round2,
} from '../utils/futuMath.js';

export default function PortfolioTracker({
  positions,
  trades,
  scanMap,
  liveQuotes,
  settings,
  refreshingQuotes,
  prefillBuy,
  onClearPrefill,
  onAddPosition,
  onUpdatePosition,
  onClosePosition,
  onDeletePosition,
  onRefreshLiveQuotes,
}) {
  const usdHkd = settings.usdHkd || 7.78;
  const initialCapitalUsd = round2(settings.initialCapitalHkd / usdHkd);

  const [showAddForm, setShowAddForm] = useState(Boolean(prefillBuy));
  const [formSymbol, setFormSymbol] = useState(prefillBuy?.symbol || '');
  const [formEntryPrice, setFormEntryPrice] = useState(prefillBuy?.entryPrice || '');
  const [formShares, setFormShares] = useState(prefillBuy?.shares || '');
  const [formStopLoss, setFormStopLoss] = useState(prefillBuy?.stopLoss || '');
  const [formNote, setFormNote] = useState(prefillBuy?.note || '');

  const [closingPos, setClosingPos] = useState(null);
  const [closePriceInput, setClosePriceInput] = useState('');
  const [guidePos, setGuidePos] = useState(null);
  const [manualPriceEditing, setManualPriceEditing] = useState({});

  // Sync prefill when user clicks "記低買入" from PreMarketScan
  React.useEffect(() => {
    if (prefillBuy) {
      setFormSymbol(prefillBuy.symbol || '');
      setFormEntryPrice(String(prefillBuy.entryPrice || ''));
      setFormShares(String(prefillBuy.shares || ''));
      setFormStopLoss(String(prefillBuy.stopLoss || ''));
      setFormNote(prefillBuy.note || '');
      setShowAddForm(true);
    }
  }, [prefillBuy]);

  // Compute portfolio KPIs
  const realizedNetPnlUsd = round2(trades.reduce((acc, t) => acc + Number(t.netPnlUsd || 0), 0));
  const totalClosedFeesUsd = round2(trades.reduce((acc, t) => acc + Number(t.totalFeesUsd || 0), 0));

  const evaluatedPositions = positions.map((pos) => {
    const quotePrice =
      liveQuotes[pos.symbol]?.price ||
      scanMap[pos.symbol]?.price ||
      pos.manualPrice ||
      pos.entryPrice;
    const evalResult = evaluatePositionStop(pos, quotePrice);
    return { pos, evalResult };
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
  const totalNetPnlPct =
    initialCapitalUsd > 0 ? round2((totalNetPnlUsd / initialCapitalUsd) * 100) : 0;

  const growthStage = getGrowthStage(totalEquityUsd);

  const previewBuyFee = calculateFutuFee(Number(formShares), Number(formEntryPrice));

  function handleSubmitBuy(e) {
    e.preventDefault();
    const symbol = formSymbol.trim().toUpperCase();
    const entryPrice = Number(formEntryPrice);
    const shares = Number(formShares);
    const stopLoss =
      Number(formStopLoss) > 0
        ? Number(formStopLoss)
        : round2(entryPrice * (1 - settings.maxStopLossPct / 100));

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
      peakPrice: round2(entryPrice),
      openedAt: new Date().toISOString(),
      note: formNote.trim(),
    });

    setFormSymbol('');
    setFormEntryPrice('');
    setFormShares('');
    setFormStopLoss('');
    setFormNote('');
    setShowAddForm(false);
    if (onClearPrefill) onClearPrefill();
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
      {/* Top KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>帳戶總資產</span>
            <Wallet className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            HK${totalEquityHkd.toLocaleString()}
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
            ≈ US${totalEquityUsd.toFixed(2)}（起始 HK${settings.initialCapitalHkd}）
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>累計淨盈虧（已扣費）</span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${getTrendColor(
              totalNetPnlUsd,
              settings.colorMode
            )}`}
          >
            {totalNetPnlUsd >= 0 ? '+' : ''}US${totalNetPnlUsd.toFixed(2)}
          </div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${getTrendColor(
              totalNetPnlPct,
              settings.colorMode
            )}`}
          >
            {totalNetPnlPct >= 0 ? '+' : ''}
            {totalNetPnlPct.toFixed(2)}%（約 {totalNetPnlUsd >= 0 ? '+' : ''}HK$
            {Math.round(totalNetPnlUsd * usdHkd)}）
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">剩餘可用現金</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            US${availableCashUsd.toFixed(2)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            ≈ HK${Math.round(availableCashUsd * usdHkd).toLocaleString()}・持倉 {positions.length} /{' '}
            {settings.maxPositions} 隻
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
            下個目標：US${growthStage.nextMilestoneUsd}・建議同時持倉：{growthStage.recommendedMaxPositions}
          </div>
        </div>
      </section>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-600" />
            實時持倉與三段式止蝕監控（{positions.length} 隻）
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            未實現淨盈虧：{unrealizedPnlUsd >= 0 ? '+' : ''}US${unrealizedPnlUsd.toFixed(2)}｜自動追蹤硬止蝕、+8% 保本上移與 +15% 移動止盈。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {settings.finnhubApiKey && (
            <button
              onClick={onRefreshLiveQuotes}
              disabled={refreshingQuotes}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition shadow-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingQuotes ? 'animate-spin' : ''}`} />
              即時刷新現價
            </button>
          )}
          <button
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition shadow-sm"
          >
            <Plus className="h-4 w-4" />
            記錄新買入持倉
          </button>
        </div>
      </div>

      {/* Add New Position Form */}
      {showAddForm && (
        <form
          onSubmit={handleSubmitBuy}
          className="rounded-2xl border-2 border-indigo-200 bg-white p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-slate-900">記錄富途牛牛已成交買入單</h4>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                if (onClearPrefill) onClearPrefill();
              }}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              收起
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">美股代號</label>
              <input
                required
                placeholder="如 NVDA / QQQ"
                value={formSymbol}
                onChange={(e) => setFormSymbol(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono uppercase focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">買入均價 (US$)</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="例如 135.50"
                value={formEntryPrice}
                onChange={(e) => {
                  setFormEntryPrice(e.target.value);
                  const p = Number(e.target.value);
                  if (p > 0 && !formStopLoss) {
                    setFormStopLoss(String(round2(p * (1 - settings.maxStopLossPct / 100))));
                  }
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">買入股數（支援碎股）</label>
              <input
                required
                type="number"
                step="0.0001"
                min="0.0001"
                placeholder="例如 0.45 或 2"
                value={formShares}
                onChange={(e) => setFormShares(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">初始止蝕價 (US$)</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="預設 -7%"
                value={formStopLoss}
                onChange={(e) => setFormStopLoss(e.target.value)}
                className="w-full rounded-xl border border-rose-200 bg-rose-50/40 px-3 py-2 text-sm font-mono text-rose-700 focus:border-rose-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="text-slate-600">
              自動估算富途買入手續費（
              <strong className="text-indigo-700">
                {previewBuyFee.orderType === 'fractional' ? '碎股 <1股' : '整股 ≥1股'}
              </strong>
              ）：
              <strong className="font-mono text-slate-900"> US${previewBuyFee.totalFee.toFixed(2)}</strong>
              {Number(formShares) > 0 && Number(formEntryPrice) > 0 && (
                <span>
                  ｜總成本約 US$
                  {round2(Number(formShares) * Number(formEntryPrice) + previewBuyFee.totalFee).toFixed(2)}
                </span>
              )}
            </div>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
            >
              確認儲存持倉
            </button>
          </div>
        </form>
      )}

      {/* Open Positions Cards */}
      {evaluatedPositions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-700">目前未有記錄中的實戰持倉（空倉狀態）</p>
          <p className="mt-1 text-xs text-slate-500">
            你可以喺「每日盤前掃描」睇啱高分股票，喺富途牛牛買入後再按「記低買入」，系統就會自動幫你盯緊止蝕同移動止盈位！
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {evaluatedPositions.map(({ pos, evalResult }) => {
            const alertStyles =
              evalResult.alertLevel === 'TRIGGERED'
                ? 'border-rose-400 bg-rose-50/50 ring-2 ring-rose-200'
                : evalResult.alertLevel === 'WARNING'
                  ? 'border-amber-300 bg-amber-50/40'
                  : evalResult.alertLevel === 'RAISE_STOP'
                    ? 'border-emerald-300 bg-emerald-50/40'
                    : 'border-slate-200 bg-white';

            return (
              <div key={pos.id} className={`rounded-2xl border p-5 shadow-sm space-y-4 ${alertStyles}`}>
                {/* Position Header */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xl font-bold text-slate-900">{pos.symbol}</span>
                      <span className="text-xs text-slate-500">{pos.name}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        已持倉 {evalResult.daysHeld} 日
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 font-mono">
                      {pos.shares} 股 @ 買入 ${pos.entryPrice.toFixed(2)}（買入手續費 ${evalResult.buyFeeUsd}）
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`font-mono text-lg font-bold tabular-nums ${getTrendColor(
                        evalResult.netPnlUsd,
                        settings.colorMode
                      )}`}
                    >
                      {evalResult.netPnlUsd >= 0 ? '+' : ''}US${evalResult.netPnlUsd.toFixed(2)}
                    </div>
                    <div
                      className={`font-mono text-xs font-semibold tabular-nums ${getTrendColor(
                        evalResult.netPnlPct,
                        settings.colorMode
                      )}`}
                    >
                      {evalResult.netPnlPct >= 0 ? '+' : ''}
                      {evalResult.netPnlPct.toFixed(2)}%（已扣估計賣費）
                    </div>
                  </div>
                </div>

                {/* Alert Banner inside Card */}
                <div
                  className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                    evalResult.alertLevel === 'TRIGGERED'
                      ? 'bg-rose-600 text-white'
                      : evalResult.alertLevel === 'WARNING'
                        ? 'bg-amber-100 text-amber-900'
                        : evalResult.alertLevel === 'RAISE_STOP'
                          ? 'bg-emerald-100 text-emerald-900'
                          : evalResult.alertLevel === 'TIME_STOP'
                            ? 'bg-indigo-100 text-indigo-900'
                            : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {evalResult.alertLevel === 'TRIGGERED' ? (
                    <AlertOctagon className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : evalResult.alertLevel === 'RAISE_STOP' ? (
                    <ArrowUpCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <Bell className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <div className="flex-1">
                    <div>{evalResult.alertText}</div>
                    {evalResult.alertLevel === 'RAISE_STOP' && (
                      <button
                        onClick={() =>
                          onUpdatePosition(pos.id, {
                            currentStopLoss: evalResult.recommendedStop,
                            peakPrice: evalResult.peakPrice,
                          })
                        }
                        className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        我已喺富途上調止蝕價至 ${evalResult.recommendedStop}
                      </button>
                    )}
                  </div>
                </div>

                {/* Price & Stop Details Grid */}
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-white/90 border border-slate-200 p-2.5">
                    <div className="text-[11px] text-slate-500">最新參考價</div>
                    <div className="font-mono text-sm font-bold text-slate-900 mt-0.5">
                      ${evalResult.price.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5">
                    <div className="text-[11px] text-rose-600 font-medium">現時止蝕線</div>
                    <div className="font-mono text-sm font-bold text-rose-700 mt-0.5">
                      ${evalResult.activeStop.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-rose-500">距離 {evalResult.distToStopPct}%</div>
                  </div>
                  <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-2.5">
                    <div className="text-[11px] text-indigo-600 font-medium">保護階段</div>
                    <div className="text-xs font-bold text-indigo-900 mt-0.5 leading-tight">
                      {evalResult.stageLabel}
                    </div>
                  </div>
                </div>

                {/* Quick Manual Price Check Row (helpful if user wants to test a live price from Futubull) */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="number"
                    step="0.01"
                    placeholder="輸入富途最新現價檢查止蝕..."
                    value={manualPriceEditing[pos.id] ?? ''}
                    onChange={(e) =>
                      setManualPriceEditing((prev) => ({ ...prev, [pos.id]: e.target.value }))
                    }
                    className="flex-1 min-w-[160px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-mono focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    onClick={() => {
                      const val = Number(manualPriceEditing[pos.id]);
                      if (val > 0) {
                        onUpdatePosition(pos.id, {
                          manualPrice: round2(val),
                          peakPrice: Math.max(Number(pos.peakPrice || pos.entryPrice), round2(val)),
                        });
                        setManualPriceEditing((prev) => ({ ...prev, [pos.id]: '' }));
                      }
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    更新現價
                  </button>
                </div>

                {/* Card Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                  <button
                    onClick={() => setGuidePos({ pos, evalResult })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" />
                    富途止蝕單照抄卡
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setClosingPos({ pos, evalResult });
                        setClosePriceInput(String(evalResult.price));
                      }}
                      className="rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition"
                    >
                      記錄賣出平倉
                    </button>
                    <button
                      onClick={() => onDeletePosition(pos.id)}
                      className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600 transition"
                      title="刪除此錯誤記錄"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Closed Trade History */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
          <div>
            <h4 className="text-sm font-bold text-slate-900">已平倉實戰戰績（{trades.length} 筆）</h4>
            <p className="text-xs text-slate-500">
              勝率：<strong>{winRate}%</strong>｜已實現淨盈虧：
              <strong className={getTrendColor(realizedNetPnlUsd, settings.colorMode)}>
                {' '}
                {realizedNetPnlUsd >= 0 ? '+' : ''}US${realizedNetPnlUsd.toFixed(2)}
              </strong>
              ｜累計已付富途手續費：US${totalClosedFeesUsd.toFixed(2)}
            </p>
          </div>
        </div>

        {trades.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            暫時未有已平倉紀錄。當你平倉後，系統會自動計算扣除富途來回手續費後的真實回報與勝率。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5">股票</th>
                  <th className="px-3 py-2.5 text-right">股數</th>
                  <th className="px-3 py-2.5 text-right">買入 → 賣出</th>
                  <th className="px-3 py-2.5 text-right">富途來回費</th>
                  <th className="px-4 py-2.5 text-right">淨盈虧</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trades.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{t.symbol}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{t.shares}</td>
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
                      {t.netPnlUsd >= 0 ? '+' : ''}US${Number(t.netPnlUsd).toFixed(2)} ({t.netPnlPct >= 0 ? '+' : ''}
                      {t.netPnlPct}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Futubull Stop-Loss Conditional Order Modal */}
      {guidePos && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
          onClick={() => setGuidePos(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-indigo-600" />
              富途牛牛 APP 止蝕單照抄卡（{guidePos.pos.symbol}）
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              打開富途牛牛 APP → 點選持倉 <strong>{guidePos.pos.symbol}</strong> → 按「交易」→ 訂單類型揀{' '}
              <strong>「條件單 → 止蝕限價單」</strong>，照以下數值輸入：
            </p>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                <span className="text-slate-600">方向與股數</span>
                <span className="font-mono font-bold text-slate-900">賣出 {guidePos.pos.shares} 股</span>
              </div>
              <div className="flex justify-between rounded-xl bg-rose-50 px-3.5 py-2.5 border border-rose-200">
                <span className="text-rose-700 font-medium">觸發價（Stop Price）</span>
                <span className="font-mono font-bold text-rose-700">
                  US${guidePos.evalResult.recommendedStop.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                <span className="text-slate-600">委託限價（Limit Price）</span>
                <span className="font-mono font-bold text-slate-900">
                  US${guidePos.evalResult.stopLimitPrice.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
                <span className="text-slate-600">有效期（Time in Force）</span>
                <span className="font-bold text-slate-900">撤單前有效（GTC）</span>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              提示：{guidePos.evalResult.stageHint}。如果持倉屬於碎股（&lt;1 股），請確認富途碎股介面支援的條件單／價格提醒功能，並同時開啟「股價到價提醒」。
            </p>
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
              記錄平倉：{closingPos.pos.symbol}（{closingPos.pos.shares} 股）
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
                確認平倉並結算
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
