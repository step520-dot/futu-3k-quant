import React from 'react';
import {
  X,
  ShieldAlert,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Calculator,
  PlusCircle,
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
import { calculateOptimalOrderForBudget, getTrendColor, round2 } from '../utils/futuMath.js';

export default function StockDetailModal({
  stock,
  availableCashUsd,
  settings,
  onClose,
  onQuickLogBuy,
}) {
  if (!stock) return null;

  const usdHkd = settings.usdHkd || 7.78;
  const perSlotBudget = Math.max(
    50,
    Math.min(availableCashUsd, round2(availableCashUsd / Math.max(1, settings.maxPositions)))
  );
  const fullBudget = Math.max(50, availableCashUsd);

  const planSplit = calculateOptimalOrderForBudget(stock.price, perSlotBudget, stock.fractionalEligible);
  const planConcentrated = calculateOptimalOrderForBudget(stock.price, fullBudget, stock.fractionalEligible);
  const rawFallback = stock.futuPlanHalf
    ? {
        orderTypeLabel: stock.futuPlanHalf.orderTypeLabel,
        shares: stock.futuPlanHalf.shares,
        amountUsd: stock.futuPlanHalf.amountUsd ?? stock.futuPlanHalf.investAmountUsd,
        buyFeeUsd: stock.futuPlanHalf.buyFeeUsd ?? stock.futuPlanHalf.estimatedBuyFeeUsd,
        roundTripPct: stock.futuPlanHalf.roundTripPct ?? stock.futuPlanHalf.roundTripFeePct,
      }
    : null;
  const activePlan = planSplit || rawFallback;

  const stopLoss = Number(stock.tradePlan?.stopLoss ?? round2(stock.price * 0.93));
  const stopLimitPrice = Number(
    stock.tradePlan?.stopLimitPrice ?? stock.tradePlan?.stopLimitBuffer ?? round2(stopLoss * 0.995)
  );
  const breakevenTrigger = Number(stock.tradePlan?.breakevenTrigger ?? round2(stock.price * 1.08));
  const breakevenStop = Number(stock.tradePlan?.breakevenStop ?? round2(stock.price * 1.015));

  const subscores = [
    { label: '趨勢結構', value: stock.subscores?.trend ?? 0, max: 30, desc: 'EMA20 / EMA50 多頭排列' },
    { label: '動能強度', value: stock.subscores?.momentum ?? 0, max: 25, desc: `RSI ${stock.indicators?.rsi14 ?? '-'} / MACD / 相對強弱` },
    { label: '盤前與量價', value: stock.subscores?.catalyst ?? 0, max: 25, desc: `量比 ${stock.indicators?.rvol ?? '-'}x / 近20日高位` },
    { label: '值博與費率', value: stock.subscores?.riskFee ?? 0, max: 20, desc: `盈虧比 ${stock.tradePlan?.riskReward ?? '-'}:1 / 富途手續費` },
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
        className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xl font-bold tracking-tight text-slate-900">{stock.symbol}</span>
              <span className="text-base font-medium text-slate-600">{stock.name}</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {stock.sector}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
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
            <div className="mt-1 flex items-baseline gap-3">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                US${stock.price.toFixed(2)}
              </span>
              <span
                className={`font-mono text-sm font-semibold tabular-nums ${getTrendColor(
                  stock.dayChangePct,
                  settings.colorMode
                )}`}
              >
                {stock.dayChangePct >= 0 ? '+' : ''}
                {stock.dayChangePct.toFixed(2)}%
              </span>
              {stock.preMarketPrice && (
                <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                  含盤前價 US${stock.preMarketPrice.toFixed(2)}
                </span>
              )}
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
          {/* Interactive 60-Day Price + EMA + Stop Loss Chart */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-indigo-600" />
                近 60 個交易日走勢、均線與止蝕參考線
              </h4>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-slate-900" /> 收市價
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-indigo-500" /> EMA20
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> EMA50
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-0.5 w-3 bg-rose-500 inline-block" /> 建議止蝕 (${stopLoss.toFixed(2)})
                </span>
              </div>
            </div>
            <div className="h-56 w-full">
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
                        const labels = { close: '收市價', ema20: '20日線', ema50: '50日線' };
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
                    <Line type="monotone" dataKey="close" stroke="#0f172a" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="ema20" stroke="#6366f1" strokeWidth={1.6} dot={false} connectNulls />
                    <Line type="monotone" dataKey="ema50" stroke="#f59e0b" strokeWidth={1.5} dot={false} connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-slate-400">
                  暫無歷史走勢圖數據
                </div>
              )}
            </div>
          </div>

          {/* 4-Pillar Score Breakdown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {subscores.map((item) => {
              const pct = Math.round((item.value / item.max) * 100);
              return (
                <div key={item.label} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-slate-800">{item.label}</span>
                    <span className="font-mono font-bold text-indigo-700 tabular-nums">
                      {item.value} / {item.max}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-indigo-600 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{item.desc}</p>
                </div>
              );
            })}
          </div>

          {/* Plain Cantonese Analysis & Warnings */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-4">
              <h4 className="text-sm font-semibold text-emerald-900 flex items-center gap-1.5 mb-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                量化白話分析重點
              </h4>
              <ul className="space-y-1.5 text-xs leading-relaxed text-emerald-900">
                {stock.reasons.length > 0 ? (
                  stock.reasons.map((r, i) => <li key={i}>• {r}</li>)
                ) : (
                  <li>• 暫時未見顯著多頭訊號，建議保持觀望。</li>
                )}
              </ul>
            </div>

            <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-4">
              <h4 className="text-sm font-semibold text-amber-900 flex items-center gap-1.5 mb-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                風險提示與注意事項
              </h4>
              <ul className="space-y-1.5 text-xs leading-relaxed text-amber-900">
                {stock.warnings.length > 0 ? (
                  stock.warnings.map((w, i) => <li key={i}>• {w}</li>)
                ) : (
                  <li>• 目前無短線極端超買或破位警訊，但仍須嚴守止蝕單。</li>
                )}
                <li>• 20 日相對標普 500 強弱：{stock.indicators.relativeStrength20d >= 0 ? '+' : ''}{stock.indicators.relativeStrength20d}%，日均波幅 ATR {stock.indicators.atrPct}%。</li>
              </ul>
            </div>
          </div>

          {/* Futubull Copy-Paste Execution Guide */}
          <div className="rounded-xl border-2 border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-indigo-950 flex items-center gap-1.5">
                <Calculator className="h-4 w-4 text-indigo-600" />
                富途牛牛 APP 實戰落單＆止蝕照抄指引
              </h4>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-indigo-700 border border-indigo-200">
                可用現金：US${round2(availableCashUsd)}（約 HK${Math.round(availableCashUsd * usdHkd)}）
              </span>
            </div>

            {activePlan && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-white p-3 border border-indigo-100">
                  <div className="font-semibold text-slate-700 mb-1">
                    方案 A：分倉買入（{settings.maxPositions} 隻配置・較穩陣）
                  </div>
                  <div className="space-y-1 text-slate-600">
                    <div>
                      下單類型：<strong className="text-indigo-700">{activePlan.orderTypeLabel}</strong>
                    </div>
                    <div>
                      建議股數：<strong className="font-mono text-slate-900">{activePlan.shares} 股</strong>（約 US${activePlan.amountUsd} / HK${Math.round(activePlan.amountUsd * usdHkd)}）
                    </div>
                    <div>
                      富途預計手續費：<strong className="font-mono text-slate-900">單邊 US${activePlan.buyFeeUsd}</strong>（來回佔 {activePlan.roundTripPct}%）
                    </div>
                  </div>
                </div>

                {planConcentrated && (
                  <div className="rounded-lg bg-white p-3 border border-indigo-100">
                    <div className="font-semibold text-slate-700 mb-1">方案 B：集中 1 隻出擊（起步加速）</div>
                    <div className="space-y-1 text-slate-600">
                      <div>
                        下單類型：<strong className="text-indigo-700">{planConcentrated.orderTypeLabel}</strong>
                      </div>
                      <div>
                        建議股數：<strong className="font-mono text-slate-900">{planConcentrated.shares} 股</strong>（約 US${planConcentrated.amountUsd} / HK${Math.round(planConcentrated.amountUsd * usdHkd)}）
                      </div>
                      <div>
                        富途預計手續費：<strong className="font-mono text-slate-900">單邊 US${planConcentrated.buyFeeUsd}</strong>（來回佔 {planConcentrated.roundTripPct}%）
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Futubull Stop-Loss Conditional Order Step-by-Step */}
            <div className="rounded-lg bg-white p-3.5 border border-rose-200/80">
              <div className="flex items-center gap-1.5 text-xs font-bold text-rose-700 mb-2">
                <ShieldAlert className="h-4 w-4" />
                買入成交後，請即喺富途牛牛 APP 設定止蝕條件單（唔使捱夜睇盤）：
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-500">訂單類型</div>
                  <div className="font-semibold text-slate-900">止蝕限價單</div>
                </div>
                <div className="rounded bg-rose-50 p-2">
                  <div className="text-rose-600">觸發價（跌穿即沽）</div>
                  <div className="font-mono font-bold text-rose-700">US${stopLoss.toFixed(2)}</div>
                </div>
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-500">委託限價（防滑價）</div>
                  <div className="font-mono font-bold text-slate-900">US${stopLimitPrice.toFixed(2)}</div>
                </div>
                <div className="rounded bg-slate-50 p-2">
                  <div className="text-slate-500">有效期</div>
                  <div className="font-semibold text-slate-900">撤單前有效 (GTC)</div>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                路徑：富途牛牛 APP → 持倉 → 點選 {stock.symbol} → 交易 → 切換至「條件單 / 止蝕限價單」→ 賣出。若日後升抵{' '}
                <strong className="text-emerald-700">US${breakevenTrigger.toFixed(2)} (+8%)</strong>，記住將觸發價上調至保本位{' '}
                <strong className="text-emerald-700">US${breakevenStop.toFixed(2)}</strong>。
              </p>
            </div>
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
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 transition"
            >
              <PlusCircle className="h-4 w-4" />
              我已喺富途買入・記錄持倉與止蝕
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
