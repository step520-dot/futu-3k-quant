import React, { useState } from 'react';
import {
  X,
  ShieldAlert,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  CartesianGrid,
} from 'recharts';
import {
  calculateOptimalOrderForBudget,
  describeRsiPlain,
  describeVolatilityPlain,
  getPlainStockBullets,
  getTrendColor,
  round2,
} from '../utils/futuMath.js';

export default function StockDetailModal({
  stock,
  availableCashUsd,
  settings,
  onClose,
  onQuickLogBuy,
}) {
  const [sizeMode, setSizeMode] = useState(settings.maxPositions === 1 ? 'full' : 'split');
  const [showEmas, setShowEmas] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  if (!stock) return null;

  const usdHkd = settings.usdHkd || 7.78;
  const splitBudget = Math.max(
    50,
    Math.min(availableCashUsd, round2(availableCashUsd / Math.max(1, settings.maxPositions)))
  );
  const fullBudget = Math.max(50, availableCashUsd);
  const chosenBudget = sizeMode === 'full' ? fullBudget : splitBudget;

  const computedPlan = calculateOptimalOrderForBudget(
    stock.price,
    chosenBudget,
    stock.fractionalEligible
  );
  const rawFallback = stock.futuPlanHalf
    ? {
        orderType: stock.futuPlanHalf.orderType,
        orderTypeLabel: stock.futuPlanHalf.orderTypeLabel,
        shares: stock.futuPlanHalf.shares,
        amountUsd: stock.futuPlanHalf.amountUsd ?? stock.futuPlanHalf.investAmountUsd,
        buyFeeUsd: stock.futuPlanHalf.buyFeeUsd ?? stock.futuPlanHalf.estimatedBuyFeeUsd,
        roundTripFeeUsd:
          stock.futuPlanHalf.roundTripFeeUsd ?? stock.futuPlanHalf.estimatedRoundTripFeeUsd ?? 1.98,
        roundTripPct: stock.futuPlanHalf.roundTripPct ?? stock.futuPlanHalf.roundTripFeePct,
      }
    : null;
  const activePlan = computedPlan || rawFallback;

  const stopLoss = Number(stock.tradePlan?.stopLoss ?? round2(stock.price * 0.93));
  const stopLossPct = Number(stock.tradePlan?.stopLossPct ?? 7);
  const stopLimitPrice = Number(
    stock.tradePlan?.stopLimitPrice ?? stock.tradePlan?.stopLimitBuffer ?? round2(stopLoss * 0.995)
  );
  const breakevenTrigger = Number(stock.tradePlan?.breakevenTrigger ?? round2(stock.price * 1.08));
  const breakevenStop = Number(stock.tradePlan?.breakevenStop ?? round2(stock.price * 1.015));
  const target1 = Number(stock.tradePlan?.target1 ?? round2(stock.price * 1.15));

  const investUsd = activePlan?.amountUsd || chosenBudget;
  const investHkd = Math.round(investUsd * usdHkd);
  const buyFeeHkd = Math.round((activePlan?.buyFeeUsd || 0.99) * usdHkd);
  const maxLossHkd = Math.round(
    (investUsd * (stopLossPct / 100) + (activePlan?.roundTripFeeUsd || 1.98)) * usdHkd
  );

  const subscores = [
    { label: '趨勢結構', value: stock.subscores?.trend ?? 0, max: 30, desc: '股價企穩中短期上升線' },
    { label: '動能強度', value: stock.subscores?.momentum ?? 0, max: 25, desc: describeRsiPlain(stock.indicators?.rsi14) },
    { label: '資金與突破', value: stock.subscores?.catalyst ?? 0, max: 25, desc: `成交量為平日 ${stock.indicators?.rvol ?? 1} 倍` },
    { label: '值博與費率', value: stock.subscores?.riskFee ?? 0, max: 20, desc: describeVolatilityPlain(stock.indicators?.atrPct) },
  ];

  const chartSeries = Array.isArray(stock.chartData) ? stock.chartData : [];
  const closes = chartSeries.map((d) => Number(d.close)).filter((n) => !Number.isNaN(n));
  const chartMin = Math.min(stopLoss * 0.985, ...(closes.length ? closes : [stock.price * 0.9]));
  const chartMax = Math.max(stock.price * 1.03, ...(closes.length ? closes : [stock.price * 1.1]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xl font-extrabold tracking-tight text-slate-900">{stock.symbol}</span>
              <span className="text-base font-medium text-slate-600">{stock.name}</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  stock.verdict === 'BUY'
                    ? 'bg-emerald-100 text-emerald-800'
                    : stock.verdict === 'WATCH'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-600'
                }`}
              >
                {stock.verdictLabel}（{stock.score} 分）
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-2.5">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                US${stock.price.toFixed(2)}
              </span>
              <span
                className={`font-mono text-sm font-bold tabular-nums ${getTrendColor(
                  stock.dayChangePct,
                  settings.colorMode
                )}`}
              >
                {stock.dayChangePct >= 0 ? '+' : ''}
                {stock.dayChangePct.toFixed(2)}%
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
            aria-label="關閉"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* 1-2-3 Foolproof Futubull Action Steps (Right at the top!) */}
          <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm sm:text-base font-bold text-indigo-950">
                富途牛牛 APP 1-2-3 照抄落單步驟
              </h4>
              <div className="inline-flex rounded-xl bg-white p-1 border border-indigo-100 text-xs">
                <button
                  onClick={() => setSizeMode('split')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    sizeMode === 'split' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                  }`}
                >
                  穩陣分倉（約半倉）
                </button>
                <button
                  onClick={() => setSizeMode('full')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                    sizeMode === 'full' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                  }`}
                >
                  集中 1 隻（全可用現金）
                </button>
              </div>
            </div>

            {/* Step 1: Buy */}
            {activePlan && (
              <div className="rounded-xl bg-white p-4 border border-indigo-100 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-700">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-white text-[11px]">
                    1
                  </span>
                  開市後買入（富途搜尋 {stock.symbol} → 交易 → 時段必揀「僅盤中」→ 買入）
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs pt-1">
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="text-slate-500">
                      {activePlan.orderType === 'fractional' ? '揀「金額／碎股」輸入' : '買入股數（整股）'}
                    </div>
                    <div className="font-mono text-base font-extrabold text-slate-900 mt-0.5">
                      {activePlan.orderType === 'fractional'
                        ? `US$${activePlan.amountUsd}`
                        : `${activePlan.shares} 股`}
                    </div>
                    <div className="text-[11px] text-slate-500">約 HK${investHkd.toLocaleString()}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <div className="text-slate-500">參考買入價</div>
                    <div className="font-mono text-sm font-bold text-slate-900 mt-1">
                      US${stock.tradePlan.entryLow}–{stock.tradePlan.entryHigh}
                    </div>
                    <div className="text-[11px] text-slate-500">僅盤中・當日有效</div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 p-2.5 col-span-2 sm:col-span-1">
                    <div className="text-emerald-700">富途預計手續費</div>
                    <div className="font-mono text-base font-extrabold text-emerald-800 mt-0.5">
                      US${activePlan.buyFeeUsd}
                    </div>
                    <div className="text-[11px] text-emerald-700">約 HK${buyFeeHkd}（{activePlan.orderTypeLabel}）</div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Stop Loss (Fractional vs Whole Share Aware!) */}
            <div className="rounded-xl bg-white p-4 border border-rose-200 space-y-2">
              {activePlan?.orderType === 'fractional' ? (
                <>
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-700">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white text-[11px]">
                      2
                    </span>
                    碎股止蝕設定（富途 {stock.symbol} 報價頁 → 最底「提醒 🔔」設到價通知）
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                    <div className="rounded-lg bg-rose-50 p-2.5">
                      <div className="text-rose-600">跌破提醒（止蝕警報）</div>
                      <div className="font-mono text-base font-extrabold text-rose-700 mt-0.5">
                        US${stopLoss.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-emerald-50 p-2.5">
                      <div className="text-emerald-700">漲破提醒（+10% 保本）</div>
                      <div className="font-mono text-base font-extrabold text-emerald-800 mt-0.5">
                        US${breakevenTrigger.toFixed(2)}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-rose-700 flex items-center gap-1.5 pt-0.5">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    碎股暫唔支援條件單，設好鐘仔提醒富途就會背景監控；觸發止蝕最多只蝕約 <strong>HK${maxLossHkd}</strong>。
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-700">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white text-[11px]">
                      2
                    </span>
                    整股止蝕設定（富途持倉 → 交易 → 切換「條件單 → 止蝕限價單」→ 賣出）
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                    <div className="rounded-lg bg-rose-50 p-2.5">
                      <div className="text-rose-600">觸發價</div>
                      <div className="font-mono text-base font-extrabold text-rose-700 mt-0.5">
                        US${stopLoss.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="text-slate-500">委託限價</div>
                      <div className="font-mono text-base font-extrabold text-slate-900 mt-0.5">
                        US${stopLimitPrice.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <div className="text-slate-500">有效期</div>
                      <div className="text-sm font-bold text-slate-900 mt-1">撤單前有效 (GTC)</div>
                    </div>
                  </div>
                  <p className="text-xs text-rose-700 flex items-center gap-1.5 pt-0.5">
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    設好後唔使捱夜睇盤！即使觸發止蝕，呢一單最多只蝕約 <strong>HK${maxLossHkd}</strong>。
                  </p>
                </>
              )}
            </div>

            {/* Step 3: Take Profit */}
            <div className="rounded-xl bg-white p-3.5 border border-emerald-200 text-xs text-slate-700 leading-relaxed">
              <div className="flex items-center gap-2 font-bold text-emerald-800 mb-1">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white text-[11px]">
                  3
                </span>
                日後升咗點處理？（網頁「持倉與止蝕」會自動提你）
              </div>
              升到 <strong className="font-mono text-emerald-700">US${breakevenTrigger.toFixed(2)} (+10%)</strong> → 把止蝕價調高至{' '}
              <strong className="font-mono text-emerald-700">US${breakevenStop.toFixed(2)}</strong>（保本唔會再蝕）；目標價{' '}
              <strong className="font-mono text-emerald-700">US${target1.toFixed(2)}</strong> 起啟動移動鎖利！
            </div>
          </div>

          {/* Simple 60-Day Chart */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-indigo-600" />
                近 3 個月股價走勢與止蝕安全線
              </h4>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showEmas}
                  onChange={(e) => setShowEmas(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                顯示 20/50 日專業均線
              </label>
            </div>

            <div className="h-52 w-full">
              {chartSeries.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickFormatter={(v) => String(v || '').slice(5)}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[round2(chartMin), round2(chartMax)]}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                      formatter={(val, name) => {
                        const labels = { close: '股價', ema20: '20日線', ema50: '50日線' };
                        return [`$${Number(val).toFixed(2)}`, labels[name] || name];
                      }}
                    />
                    <ReferenceLine
                      y={stopLoss}
                      stroke="#e11d48"
                      strokeDasharray="4 4"
                      label={{
                        value: `止蝕 $${stopLoss.toFixed(2)}`,
                        position: 'insideBottomRight',
                        fill: '#e11d48',
                        fontSize: 11,
                      }}
                    />
                    <Line type="monotone" dataKey="close" stroke="#0f172a" strokeWidth={2.2} dot={false} />
                    {showEmas && (
                      <Line type="monotone" dataKey="ema20" stroke="#6366f1" strokeWidth={1.5} dot={false} connectNulls />
                    )}
                    {showEmas && (
                      <Line type="monotone" dataKey="ema50" stroke="#f59e0b" strokeWidth={1.4} dot={false} connectNulls />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-slate-400">
                  暫無歷史走勢圖數據
                </div>
              )}
            </div>
          </div>

          {/* Collapsible Advanced Quant Breakdown */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <button
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 transition"
            >
              <span>想睇詳細評分理由與技術數據？（進階）</span>
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {showAdvanced && (
              <div className="p-4 space-y-4 bg-white">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {subscores.map((item) => {
                    const pct = Math.round((item.value / item.max) * 100);
                    return (
                      <div key={item.label} className="rounded-xl border border-slate-200 p-3">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{item.label}</span>
                          <span className="font-mono font-bold text-indigo-700">
                            {item.value} / {item.max}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">{item.desc}</p>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-2 text-xs">
                  {getPlainStockBullets(stock).map((b, i) => (
                    <div key={i} className="flex items-start gap-1.5 text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-600" />
                      <span>{b}</span>
                    </div>
                  ))}
                  {stock.warnings?.map((w, i) => (
                    <div key={`w-${i}`} className="flex items-start gap-1.5 text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 transition"
            >
              關閉
            </button>
            <button
              onClick={() => onQuickLogBuy(stock, activePlan)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 transition"
            >
              <PlusCircle className="h-4 w-4" />
              我已喺富途買入・記錄並盯止蝕
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
