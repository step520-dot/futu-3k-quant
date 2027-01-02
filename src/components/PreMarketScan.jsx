import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
  Wallet,
} from 'lucide-react';
import {
  calculateOptimalOrderForBudget,
  describeRsiPlain,
  evaluatePositionStop,
  getPlainMarketSummary,
  getPlainStockBullets,
  getTrendBg,
  getTrendColor,
  resolvePositionPrice,
  round2,
} from '../utils/futuMath.js';

export default function PreMarketScan({
  scanData,
  loading,
  positions = [],
  scanMap = {},
  liveQuotes = {},
  availableCashUsd,
  openPositionsCount,
  settings,
  onRefresh,
  onSelectStock,
  onQuickLogBuy,
  onGoToPortfolio,
}) {
  const [showMarketDetail, setShowMarketDetail] = useState(false);
  const [showAllTable, setShowAllTable] = useState(false);
  const [showPausedPicks, setShowPausedPicks] = useState(false);
  const [filterMode, setFilterMode] = useState('ALL');

  const stocks = scanData?.stocks || [];
  const regime = scanData?.marketRegime;
  const plainMarket = getPlainMarketSummary(regime);
  const usdHkd = settings.usdHkd || scanData?.usdHkd || 7.78;

  // Real (non-demo) holdings trigger Holdings Focus Mode
  const realPositions = useMemo(() => (positions || []).filter((p) => !p.isDemo), [positions]);
  const isHoldingFocusMode = realPositions.length > 0;

  const heldEvaluations = useMemo(
    () =>
      realPositions.map((pos) => {
        const priceInfo = resolvePositionPrice(pos, {
          liveQuotes,
          scanMap,
          scanGeneratedAt: scanData?.generatedAt,
        });
        const ev = evaluatePositionStop(pos, priceInfo.price, {
          stockScan: scanMap[pos.symbol] || null,
          marketRegime: regime || null,
          profitMode: settings.profitMode || 'both',
          targetProfitPct: settings.targetProfitPct || 15,
        });
        return { pos, ev, priceInfo, scanStock: scanMap[pos.symbol] || null };
      }),
    [realPositions, liveQuotes, scanMap, scanData?.generatedAt, regime, settings.profitMode, settings.targetProfitPct]
  );

  const buyPicks = useMemo(() => stocks.filter((s) => s.verdict === 'BUY'), [stocks]);
  const primaryPick = buyPicks[0] || null;
  const backupPicks = buyPicks.slice(1, 3);

  const slotsLeft = Math.max(0, settings.maxPositions - openPositionsCount);
  const perSlotBudget =
    slotsLeft > 0 ? Math.max(50, round2(availableCashUsd / slotsLeft)) : Math.max(50, availableCashUsd);

  const filteredStocks = useMemo(() => {
    if (filterMode === 'BUY') return stocks.filter((s) => s.verdict === 'BUY');
    if (filterMode === 'WATCH') return stocks.filter((s) => s.verdict === 'WATCH');
    return stocks;
  }, [stocks, filterMode]);

  const regimeTheme =
    regime?.status === 'GREEN'
      ? {
          card: 'bg-emerald-50/90 border-emerald-200',
          badge: 'bg-emerald-600 text-white',
          title: 'text-emerald-950',
          sub: 'text-emerald-800',
        }
      : regime?.status === 'YELLOW'
        ? {
            card: 'bg-amber-50/90 border-amber-200',
            badge: 'bg-amber-500 text-white',
            title: 'text-amber-950',
            sub: 'text-amber-800',
          }
        : {
            card: 'bg-rose-50/90 border-rose-200',
            badge: 'bg-rose-600 text-white',
            title: 'text-rose-950',
            sub: 'text-rose-800',
          };

  function calcHkdRiskReward(stock, orderPlan) {
    const investUsd = orderPlan?.amountUsd || perSlotBudget;
    const roundTripFee = orderPlan?.roundTripFeeUsd || 1.98;
    const lossUsd = investUsd * ((stock.tradePlan?.stopLossPct || 7) / 100) + roundTripFee;
    const profitUsd = Math.max(
      0,
      investUsd * ((stock.tradePlan?.target1Pct || 14) / 100) - roundTripFee
    );
    return {
      investHkd: Math.round(investUsd * usdHkd),
      feeHkd: Math.round((orderPlan?.buyFeeUsd || 0.99) * usdHkd),
      maxLossHkd: Math.round(lossUsd * usdHkd),
      estProfitHkd: Math.round(profitUsd * usdHkd),
    };
  }

  const primaryOrderPlan = primaryPick
    ? calculateOptimalOrderForBudget(primaryPick.price, perSlotBudget, primaryPick.fractionalEligible)
    : null;
  const primaryMoney = primaryPick ? calcHkdRiskReward(primaryPick, primaryOrderPlan) : null;

  const newStockRecommendationsSection = (
    <>
      {/* STEP 2: #1 Top Pick Hero Card */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
              第 2 步｜揀邊隻買
            </span>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-1.5">
              <Sparkles className="h-5 w-5 text-indigo-600" />
              今日頭號首選推介
            </h3>
          </div>
          <div className="text-xs text-slate-500">
            可用現金：<strong className="font-mono text-slate-800">HK${Math.round(availableCashUsd * usdHkd).toLocaleString()}</strong>
            （US${round2(availableCashUsd)}）
          </div>
        </div>

        {!regime?.allowNewEntries || !primaryPick ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
            <ShieldCheck className="mx-auto h-11 w-11 text-indigo-500 mb-2.5" />
            <h4 className="text-base font-bold text-slate-900">
              {!regime?.allowNewEntries
                ? '今日唔需要買任何股票，留現金就係贏！'
                : '今日暫時未有夠穩陣嘅高分選擇，建議忍手觀望'}
            </h4>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-600 leading-relaxed">
              用 HK$3,000 滾大本金最重要係「唔好手痕亂買」，等下個開市前掃描出綠燈同高分股先出手。
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-indigo-200 bg-white p-5 sm:p-6 shadow-md space-y-5">
            {/* Hero Top Row */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-bold text-white">
                    今日首選 No.1
                  </span>
                  <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                    {primaryPick.symbol}
                  </span>
                  <span className="text-base font-semibold text-slate-600">{primaryPick.name}</span>
                </div>
                <div className="mt-1.5 flex items-baseline gap-2.5">
                  <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    US${primaryPick.price.toFixed(2)}
                  </span>
                  <span
                    className={`rounded-lg border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${getTrendBg(
                      primaryPick.dayChangePct,
                      settings.colorMode
                    )}`}
                  >
                    {primaryPick.dayChangePct >= 0 ? '+' : ''}
                    {primaryPick.dayChangePct.toFixed(2)}%
                  </span>
                  <span className="text-xs text-slate-500">
                    推薦指數 <strong className="text-indigo-700 font-mono">{primaryPick.score}/100</strong>
                  </span>
                </div>
              </div>

              {primaryOrderPlan?.orderType === 'fractional' && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
                  富途碎股免佣・手續費僅約 HK${primaryMoney?.feeHkd}
                </div>
              )}
            </div>

            {/* Plain-Language Why This Stock */}
            <div className="rounded-xl bg-slate-50 p-4 space-y-2">
              <div className="text-xs font-bold text-slate-700">點解今日揀 {primaryPick.symbol}？</div>
              <ul className="space-y-1.5 text-sm text-slate-700">
                {getPlainStockBullets(primaryPick).map((bullet, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-snug">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{bullet}</span>
                  </li>
                ))}
                {primaryPick.warnings?.slice(0, 1).map((w, idx) => (
                  <li key={`w-${idx}`} className="flex items-start gap-2 text-amber-700 leading-snug">
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Foolproof 3-Box Money Summary (in HKD & USD!) */}
            {primaryOrderPlan && primaryMoney && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
                  <div className="text-xs font-semibold text-indigo-700">1. 建議喺富途買幾多錢</div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-indigo-950 tabular-nums">
                    US${primaryOrderPlan.amountUsd}
                  </div>
                  <div className="mt-0.5 text-xs text-indigo-800">
                    約 HK${primaryMoney.investHkd.toLocaleString()}（{primaryOrderPlan.shares} 股・{primaryOrderPlan.orderTypeLabel}）
                  </div>
                </div>

                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
                  <div className="text-xs font-semibold text-rose-700">2. 買完即設止蝕價（保本底線）</div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-rose-700 tabular-nums">
                    US${primaryPick.tradePlan.stopLoss.toFixed(2)}
                  </div>
                  <div className="mt-0.5 text-xs text-rose-700">
                    即使跌穿，最多只蝕約 <strong>HK${primaryMoney.maxLossHkd}</strong>
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <div className="text-xs font-semibold text-emerald-700">3. 目標賺錢位（波段目標）</div>
                  <div className="mt-1 font-mono text-xl font-extrabold text-emerald-800 tabular-nums">
                    US${primaryPick.tradePlan.target1.toFixed(2)}
                  </div>
                  <div className="mt-0.5 text-xs text-emerald-800">
                    達標預計淨賺約 <strong>HK${primaryMoney.estProfitHkd}</strong>（+{primaryPick.tradePlan.target1Pct}%）
                  </div>
                </div>
              </div>
            )}

            {/* Clear Primary CTA Buttons */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                onClick={() => onSelectStock(primaryPick)}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 transition"
              >
                <ClipboardList className="h-4 w-4" />
                睇富途 1-2-3 照抄落單＆設止蝕步驟
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => onQuickLogBuy(primaryPick, primaryOrderPlan)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-indigo-200 bg-white px-5 py-3 text-sm font-bold text-indigo-700 hover:bg-indigo-50 transition"
              >
                <PlusCircle className="h-4 w-4" />
                我已經買咗・記低盯止蝕
              </button>
            </div>
          </div>
        )}

        {/* Backup Picks (#2 & #3) - Slim & Clean */}
        {regime?.allowNewEntries && backupPicks.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-500">
              後備選擇（如果你已經持有首選股，或者想分開買第 2 隻）：
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {backupPicks.map((stock, idx) => {
                const plan = calculateOptimalOrderForBudget(
                  stock.price,
                  perSlotBudget,
                  stock.fractionalEligible
                );
                return (
                  <button
                    key={stock.symbol}
                    onClick={() => onSelectStock(stock)}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-indigo-300 hover:shadow transition"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                          第 {idx + 2} 名
                        </span>
                        <span className="text-base font-bold text-slate-900">{stock.symbol}</span>
                        <span className="text-xs text-slate-500">{stock.name}</span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        現價 <span className="font-mono font-semibold text-slate-800">${stock.price.toFixed(2)}</span>
                        {' ・ '}止蝕 <span className="font-mono text-rose-600">${stock.tradePlan.stopLoss.toFixed(2)}</span>
                        {plan?.orderType === 'fractional' ? ' ・ 碎股慳費' : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-indigo-700">{stock.score} 分</div>
                      <div className="text-[11px] font-semibold text-indigo-600 mt-0.5">睇步驟 →</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Full 20-Stock Table (Hidden by Default for Clean Beginner UX) */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <button
          onClick={() => setShowAllTable((v) => !v)}
          className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-slate-50 transition"
        >
          <div>
            <div className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Activity className="h-4 w-4 text-slate-500" />
              查看全部 {stocks.length} 隻監察美股清單（進階）
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              今日 {buyPicks.length} 隻達標適合買入・點開可逐隻睇圖表與評分
            </div>
          </div>
          {showAllTable ? (
            <ChevronUp className="h-5 w-5 text-slate-400" />
          ) : (
            <ChevronDown className="h-5 w-5 text-slate-400" />
          )}
        </button>

        {showAllTable && (
          <div className="border-t border-slate-100">
            <div className="flex flex-wrap gap-1.5 bg-slate-50/70 px-4 py-2.5 border-b border-slate-100">
              {[
                { id: 'ALL', label: `全部 (${stocks.length})` },
                { id: 'BUY', label: `適合開倉 (${buyPicks.length})` },
                { id: 'WATCH', label: '觀察名單' },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilterMode(f.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    filterMode === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">股票</th>
                    <th className="px-3 py-2.5 text-right">現價</th>
                    <th className="px-3 py-2.5 text-right">單日</th>
                    <th className="px-3 py-2.5 text-center">評分</th>
                    <th className="px-3 py-2.5 hidden sm:table-cell">下次財報</th>
                    <th className="px-3 py-2.5 hidden md:table-cell">動力狀態</th>
                    <th className="px-3 py-2.5 text-right">止蝕價</th>
                    <th className="px-4 py-2.5 text-right">建議</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStocks.map((s) => {
                    const eDate = s.indicators?.earningsDate;
                    const eDays = s.indicators?.earningsDaysAway;
                    const isEarnDanger = typeof eDays === 'number' && eDays >= 0 && eDays <= 7;
                    return (
                      <tr
                        key={s.symbol}
                        onClick={() => onSelectStock(s)}
                        className="cursor-pointer hover:bg-indigo-50/40 transition"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900">{s.symbol}</span>
                            {['防禦醫療', '避險商品', '必需消費'].includes(s.sector) && (
                              <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                新・{s.sector}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">{s.name}</div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          ${s.price.toFixed(2)}
                        </td>
                        <td
                          className={`px-3 py-3 text-right font-mono text-xs font-bold tabular-nums ${getTrendColor(
                            s.dayChangePct,
                            settings.colorMode
                          )}`}
                        >
                          {s.dayChangePct >= 0 ? '+' : ''}
                          {s.dayChangePct.toFixed(2)}%
                        </td>
                        <td className="px-3 py-3 text-center font-mono text-xs font-bold text-slate-800">
                          {s.score}
                        </td>
                        <td className="px-3 py-3 text-xs hidden sm:table-cell font-mono">
                          {eDate ? (
                            <span
                              className={
                                isEarnDanger
                                  ? 'rounded-full bg-rose-100 px-2 py-0.5 font-bold text-rose-700'
                                  : 'text-slate-600'
                              }
                            >
                              {isEarnDanger ? '💣 ' : ''}
                              {eDate.slice(5)} ({eDays}日)
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs text-slate-600 hidden md:table-cell">
                          {describeRsiPlain(s.indicators?.rsi14)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-rose-600 tabular-nums">
                          ${s.tradePlan.stopLoss.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              s.verdict === 'BUY'
                                ? 'bg-emerald-100 text-emerald-800'
                                : s.verdict === 'WATCH'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {s.verdictLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </>
  );

  return (
    <div className="space-y-6">
      {/* STEP 1: Is Today Safe to Invest? */}
      {regime && plainMarket && (
        <section className={`rounded-2xl border p-5 shadow-sm space-y-3 ${regimeTheme.card}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-white/80 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                第 1 步｜睇大市
              </span>
              <span className={`rounded-full px-3 py-1 text-xs font-bold shadow-sm ${regimeTheme.badge}`}>
                {plainMarket.badge}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span>自動更新：{scanData?.generatedAtHkt || '載入中'}</span>
              <button
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1 text-xs font-semibold text-slate-700 border border-slate-200/80 hover:bg-white transition"
              >
                <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>
          </div>

          <div>
            <h2 className={`text-lg sm:text-xl font-bold leading-snug ${regimeTheme.title}`}>
              {plainMarket.title}
            </h2>
            <p className={`mt-1 text-sm leading-relaxed ${regimeTheme.sub}`}>{plainMarket.subtitle}</p>
          </div>

          {/* Collapsible Technical Market Details */}
          <div>
            <button
              onClick={() => setShowMarketDetail((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              {showMarketDetail ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {showMarketDetail ? '收起大市指數詳情' : '想知點解？展開睇美股指數細節'}
            </button>

            {showMarketDetail && (
              <div className="mt-3 grid grid-cols-3 gap-2 sm:max-w-md">
                {[
                  {
                    name: '納指 QQQ',
                    price: `$${regime.indicators.qqq.price}`,
                    desc: regime.indicators.qqq.aboveEma20 ? '企穩上升線' : '短線偏弱',
                    ok: regime.indicators.qqq.aboveEma20,
                  },
                  {
                    name: '標普 SPY',
                    price: `$${regime.indicators.spy.price}`,
                    desc: regime.indicators.spy.aboveEma50 ? '中期健康' : '跌穿支撐',
                    ok: regime.indicators.spy.aboveEma50,
                  },
                  {
                    name: '恐慌指數 VIX',
                    price: `${regime.indicators.vix.price}`,
                    desc: regime.indicators.vix.level,
                    ok: regime.indicators.vix.price < 22,
                  },
                ].map((m) => (
                  <div key={m.name} className="rounded-xl bg-white/90 p-2.5 text-center border border-white">
                    <div className="text-[11px] font-medium text-slate-500">{m.name}</div>
                    <div className="font-mono text-sm font-bold text-slate-900">{m.price}</div>
                    <div className={`text-[10px] font-semibold ${m.ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {m.desc}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* HOLDINGS FOCUS MODE vs NEW PICKS MODE */}
      {isHoldingFocusMode ? (
        <>
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                  🎯 專注盯倉模式
                </span>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-1.5">
                  <Wallet className="h-5 w-5 text-emerald-600" />
                  只集中睇實你手持嘅 {realPositions.length} 隻股票
                </h3>
              </div>
              <button
                onClick={onGoToPortfolio}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition shadow-sm"
              >
                管理止蝕與賣出
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-900 leading-relaxed">
              💡 <strong>已暫停推介其他新股</strong>，避免分心亂換股。等你日後賣晒手上股票（空倉）之後，首頁同每晚 WhatsApp 就會自動恢復推介新股！
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {heldEvaluations.map(({ pos, ev, priceInfo, scanStock }) => {
                const pnlHkd = Math.round(ev.netPnlUsd * usdHkd);
                const dec = ev.sellDecision;
                const badgeStyle =
                  dec?.action === 'SELL_NOW'
                    ? 'bg-rose-600 text-white'
                    : dec?.action === 'TARGET_DUAL'
                      ? 'bg-emerald-600 text-white'
                      : dec?.action === 'UPDATE_STOP'
                        ? 'bg-amber-500 text-white'
                        : dec?.action === 'WATCH_CLOSELY'
                          ? 'bg-orange-500 text-white'
                          : 'bg-emerald-100 text-emerald-800';
                const cardBorder =
                  dec?.action === 'SELL_NOW'
                    ? 'border-rose-400 bg-rose-50/40 ring-2 ring-rose-200'
                    : dec?.action === 'TARGET_DUAL' || dec?.action === 'UPDATE_STOP'
                      ? 'border-emerald-300 bg-emerald-50/30'
                      : 'border-slate-200 bg-white';

                return (
                  <div
                    key={pos.id}
                    className={`rounded-2xl border p-5 shadow-sm space-y-3.5 ${cardBorder}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xl font-extrabold text-slate-900">{pos.symbol}</span>
                          <span className="text-xs text-slate-500">{pos.name}</span>
                        </div>
                        <div className="mt-1 text-xs font-mono text-slate-500">
                          成本 ${pos.entryPrice.toFixed(2)} × {pos.shares} 股｜現價{' '}
                          <strong className="text-slate-800">${ev.price.toFixed(2)}</strong>
                          {priceInfo.source === 'scan' && (
                            <span className="ml-1 text-[10px] text-indigo-600">（自動更新）</span>
                          )}
                        </div>
                        {scanStock?.indicators?.earningsDate && (() => {
                          const eDate = scanStock.indicators.earningsDate;
                          const eDays = scanStock.indicators.earningsDaysAway;
                          const isDanger = typeof eDays === 'number' && eDays >= 0 && eDays <= 7;
                          return (
                            <div className="mt-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  isDanger
                                    ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                    : 'bg-indigo-50 text-indigo-700 border border-indigo-200/80'
                                }`}
                              >
                                {isDanger ? '💣' : '📅'} 財報：{eDate}（尚餘 {eDays} 日）
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono text-lg font-extrabold tabular-nums ${getTrendColor(
                            ev.netPnlUsd,
                            settings.colorMode
                          )}`}
                        >
                          {pnlHkd >= 0 ? '+' : ''}HK${pnlHkd.toLocaleString()}
                        </div>
                        <div
                          className={`font-mono text-xs font-semibold tabular-nums ${getTrendColor(
                            ev.netPnlPct,
                            settings.colorMode
                          )}`}
                        >
                          {ev.netPnlPct >= 0 ? '+' : ''}
                          {ev.netPnlPct.toFixed(2)}%
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-500">今日放唔放？</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${badgeStyle}`}>
                          {dec?.badge}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900">{dec?.headline}</div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-600">
                        <span>
                          止蝕：<strong className="text-rose-600">${ev.activeStop.toFixed(2)}</strong>
                        </span>
                        <span>
                          +10%保本：<strong className="text-emerald-700">${ev.breakevenTrigger.toFixed(2)}</strong>
                        </span>
                        <span>
                          目標：<strong className="text-indigo-700">${ev.targetPrice.toFixed(2)}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      {scanStock ? (
                        <button
                          onClick={() => onSelectStock(scanStock)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                        >
                          睇圖表與技術分析
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">非預設20隻名單</span>
                      )}
                      <button
                        onClick={onGoToPortfolio}
                        className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
                      >
                        止蝕照抄卡／平倉 →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Discreet Optional Expander for Paused New Stock Recommendations */}
          <section className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 overflow-hidden">
            <button
              onClick={() => setShowPausedPicks((v) => !v)}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-100/70 transition"
            >
              <span className="text-xs font-semibold text-slate-500">
                ⏸️ 已暫停推介新股（等你放晒持倉後自動恢復）｜如需純參考其他股票可按此展開
              </span>
              {showPausedPicks ? (
                <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
              )}
            </button>
            {showPausedPicks && (
              <div className="border-t border-slate-200 bg-slate-50 p-4 space-y-6">
                {newStockRecommendationsSection}
              </div>
            )}
          </section>
        </>
      ) : (
        newStockRecommendationsSection
      )}
    </div>
  );
}
