import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Filter,
  Info,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import {
  calculateOptimalOrderForBudget,
  getTrendBg,
  getTrendColor,
  round2,
} from '../utils/futuMath.js';

export default function PreMarketScan({
  scanData,
  loading,
  availableCashUsd,
  openPositionsCount,
  settings,
  onRefresh,
  onSelectStock,
  onQuickLogBuy,
}) {
  const [filterMode, setFilterMode] = useState('ALL');
  const [sortKey, setSortKey] = useState('score');

  const stocks = scanData?.stocks || [];
  const regime = scanData?.marketRegime;
  const usdHkd = settings.usdHkd || scanData?.usdHkd || 7.78;

  const topPicks = useMemo(() => {
    return stocks.filter((s) => s.verdict === 'BUY').slice(0, 3);
  }, [stocks]);

  const sectors = useMemo(() => {
    const set = new Set(stocks.map((s) => s.sector));
    return ['ALL', 'BUY', 'WATCH', ...Array.from(set)];
  }, [stocks]);

  const filteredStocks = useMemo(() => {
    let list = [...stocks];
    if (filterMode === 'BUY') list = list.filter((s) => s.verdict === 'BUY');
    else if (filterMode === 'WATCH') list = list.filter((s) => s.verdict === 'WATCH');
    else if (filterMode !== 'ALL') list = list.filter((s) => s.sector === filterMode);

    list.sort((a, b) => {
      if (sortKey === 'score') return b.score - a.score;
      if (sortKey === 'change') return b.dayChangePct - a.dayChangePct;
      if (sortKey === 'rs') return b.indicators.relativeStrength20d - a.indicators.relativeStrength20d;
      if (sortKey === 'rsi') return a.indicators.rsi14 - b.indicators.rsi14;
      return b.score - a.score;
    });
    return list;
  }, [stocks, filterMode, sortKey]);

  const regimeTheme =
    regime?.status === 'GREEN'
      ? {
          bg: 'bg-emerald-50 border-emerald-200',
          badge: 'bg-emerald-600 text-white',
          dot: 'bg-emerald-500',
          title: 'text-emerald-950',
          sub: 'text-emerald-800',
        }
      : regime?.status === 'YELLOW'
        ? {
            bg: 'bg-amber-50 border-amber-200',
            badge: 'bg-amber-500 text-white',
            dot: 'bg-amber-500',
            title: 'text-amber-950',
            sub: 'text-amber-800',
          }
        : {
            bg: 'bg-rose-50 border-rose-200',
            badge: 'bg-rose-600 text-white',
            dot: 'bg-rose-500',
            title: 'text-rose-950',
            sub: 'text-rose-800',
          };

  const slotsLeft = Math.max(0, settings.maxPositions - openPositionsCount);
  const perSlotBudget =
    slotsLeft > 0 ? Math.max(50, round2(availableCashUsd / slotsLeft)) : Math.max(50, availableCashUsd);

  return (
    <div className="space-y-6">
      {/* Section 1: 3-Second Market Regime & Action Summary */}
      {regime && (
        <section className={`rounded-2xl border p-5 shadow-sm ${regimeTheme.bg}`}>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow-sm ${regimeTheme.badge}`}
                >
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  大市環境：{regime.label}
                </span>
                <span className="text-xs font-medium text-slate-600">
                  最新掃描：{scanData?.generatedAtHkt || '載入中'}
                </span>
              </div>
              <h2 className={`text-lg sm:text-xl font-bold leading-snug ${regimeTheme.title}`}>
                {regime.headline}
              </h2>
              <p className={`text-sm leading-relaxed ${regimeTheme.sub}`}>{regime.actionAdvice}</p>
            </div>

            {/* Market Benchmarks + Actions */}
            <div className="flex flex-col gap-2.5 min-w-[260px]">
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    code: 'QQQ',
                    price: `$${regime.indicators.qqq.price}`,
                    sub: regime.indicators.qqq.aboveEma20 ? '企穩20線' : '低於20線',
                    ok: regime.indicators.qqq.aboveEma20,
                  },
                  {
                    code: 'SPY',
                    price: `$${regime.indicators.spy.price}`,
                    sub: regime.indicators.spy.aboveEma50 ? '企穩50線' : '跌穿50線',
                    ok: regime.indicators.spy.aboveEma50,
                  },
                  {
                    code: 'VIX',
                    price: `${regime.indicators.vix.price}`,
                    sub: regime.indicators.vix.level,
                    ok: regime.indicators.vix.price < 22,
                  },
                ].map((m) => (
                  <div
                    key={m.code}
                    className="rounded-xl bg-white/90 border border-white/80 p-2.5 text-center shadow-sm"
                  >
                    <div className="text-[11px] font-semibold text-slate-500">{m.code}</div>
                    <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">{m.price}</div>
                    <div
                      className={`mt-0.5 text-[10px] font-semibold ${
                        m.ok ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {m.sub}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={onRefresh}
                  disabled={loading}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 transition shadow-sm"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  重新讀取數據
                </button>
                <a
                  href={`https://github.com/${settings.repoSlug}/actions/workflows/daily-scan.yml`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition shadow-sm"
                  title="於 GitHub Actions 手動立即觸發最新一次盤前掃描"
                >
                  手動重掃
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Section 2: Today's Top Picks */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-indigo-600" />
              今日適合投資精選（Top {topPicks.length}）
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              你目前尚餘可用現金{' '}
              <strong className="font-mono text-slate-800">
                US${round2(availableCashUsd)}（約 HK${Math.round(availableCashUsd * usdHkd)}）
              </strong>
              ，剩餘可開倉位 <strong className="text-slate-800">{slotsLeft} 隻</strong>（上限 {settings.maxPositions} 隻）。
            </p>
          </div>
        </div>

        {!regime?.allowNewEntries || topPicks.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <ShieldCheck className="mx-auto h-10 w-10 text-indigo-500 mb-2" />
            <h4 className="text-base font-bold text-slate-900">
              {!regime?.allowNewEntries
                ? '今日大市亮紅燈：空倉保本就係最好嘅操作'
                : '今日未有完全達標的強勢股，建議耐心觀望'}
            </h4>
            <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600 leading-relaxed">
              用 HK$3,000 滾雪球最忌「手痕亂買」同「蝕手續費」。系統未見到同時滿足多頭趨勢、健康 RSI 與高盈虧比的標的時，保留現金等下一個明確波段先出手，勝率先會高。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {topPicks.map((stock, idx) => {
              const orderPlan =
                calculateOptimalOrderForBudget(stock.price, perSlotBudget, stock.fractionalEligible) ||
                stock.futuPlanHalf;

              return (
                <div
                  key={stock.symbol}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow-md hover:border-indigo-200 transition"
                >
                  <div className="space-y-4">
                    {/* Card Top */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                            {idx + 1}
                          </span>
                          <span className="text-xl font-bold tracking-tight text-slate-900">
                            {stock.symbol}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            {stock.sector}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">{stock.name}</div>
                      </div>

                      <div className="text-right">
                        <div className="inline-flex flex-col items-end rounded-xl bg-indigo-50 px-2.5 py-1 border border-indigo-100">
                          <span className="text-[10px] font-semibold text-indigo-600">量化評分</span>
                          <span className="font-mono text-lg font-extrabold text-indigo-800 leading-none tabular-nums">
                            {stock.score}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Price Row */}
                    <div className="flex items-baseline justify-between border-y border-slate-100 py-2.5">
                      <div>
                        <div className="text-[11px] text-slate-500">
                          {stock.preMarketPrice ? '最新盤前價' : '最新參考價'}
                        </div>
                        <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                          ${stock.price.toFixed(2)}
                        </div>
                      </div>
                      <span
                        className={`rounded-lg border px-2 py-1 font-mono text-xs font-bold tabular-nums ${getTrendBg(
                          stock.dayChangePct,
                          settings.colorMode
                        )}`}
                      >
                        {stock.dayChangePct >= 0 ? '+' : ''}
                        {stock.dayChangePct.toFixed(2)}%
                      </span>
                    </div>

                    {/* 3 Key Price Boxes */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-slate-50 p-2">
                        <div className="text-[10px] text-slate-500">建議買入區</div>
                        <div className="font-mono text-xs font-bold text-slate-900 mt-0.5 tabular-nums">
                          ${stock.tradePlan.entryLow}–{stock.tradePlan.entryHigh}
                        </div>
                      </div>
                      <div className="rounded-xl bg-rose-50 p-2 border border-rose-100">
                        <div className="text-[10px] text-rose-600 font-medium">
                          止蝕價 (-{stock.tradePlan.stopLossPct}%)
                        </div>
                        <div className="font-mono text-xs font-bold text-rose-700 mt-0.5 tabular-nums">
                          ${stock.tradePlan.stopLoss.toFixed(2)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-emerald-50 p-2 border border-emerald-100">
                        <div className="text-[10px] text-emerald-700 font-medium">
                          目標價 (+{stock.tradePlan.target1Pct}%)
                        </div>
                        <div className="font-mono text-xs font-bold text-emerald-800 mt-0.5 tabular-nums">
                          ${stock.tradePlan.target1.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {/* Futubull Fee Box */}
                    {orderPlan && (
                      <div className="rounded-xl bg-indigo-50/60 border border-indigo-100 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between font-semibold text-indigo-950">
                          <span>富途建議：{orderPlan.orderTypeLabel}</span>
                          <span className="font-mono text-indigo-700">
                            {orderPlan.shares} 股 (≈ US${orderPlan.amountUsd})
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-indigo-800">
                          <span>預計單邊手續費：US${orderPlan.buyFeeUsd}</span>
                          <span>來回費率 {orderPlan.roundTripPct}%</span>
                        </div>
                      </div>
                    )}

                    {/* Plain Cantonese Bullet Reasons */}
                    <ul className="space-y-1.5 text-xs text-slate-600">
                      {stock.reasons.slice(0, 3).map((r, i) => (
                        <li key={i} className="flex items-start gap-1.5 leading-relaxed">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{r}</span>
                        </li>
                      ))}
                      {stock.warnings.slice(0, 1).map((w, i) => (
                        <li key={`w-${i}`} className="flex items-start gap-1.5 text-amber-700 leading-relaxed">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-5 grid grid-cols-2 gap-2 pt-3 border-t border-slate-100">
                    <button
                      onClick={() => onSelectStock(stock)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                    >
                      圖表與落單指引
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => onQuickLogBuy(stock, orderPlan)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition shadow-sm"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      記低買入
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Full Watchlist Scanner Table */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Activity className="h-4 w-4 text-indigo-600" />
              全股池盤前量化掃描明細（{filteredStocks.length} / {stocks.length} 隻）
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">點按任何一隻股票，即可查看 60 日均線圖、止蝕線與富途條件單數值。</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <Filter className="h-3.5 w-3.5" />
              排序：
            </div>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="score">量化總分（高至低）</option>
              <option value="rs">20日跑贏大市（高至低）</option>
              <option value="change">最新升跌幅（高至低）</option>
              <option value="rsi">RSI（低至高）</option>
            </select>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
          {sectors.map((sec) => {
            const labelMap = { ALL: '全部', BUY: '適合開倉', WATCH: '觀察名單' };
            const active = filterMode === sec;
            return (
              <button
                key={sec}
                onClick={() => setFilterMode(sec)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {labelMap[sec] || sec}
              </button>
            );
          })}
        </div>

        {/* Responsive Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">股票</th>
                <th className="px-3 py-3 text-right">最新價</th>
                <th className="px-3 py-3 text-right">升跌幅</th>
                <th className="px-3 py-3 text-center">量化評分</th>
                <th className="px-3 py-3 text-right hidden sm:table-cell">RSI(14)</th>
                <th className="px-3 py-3 text-right hidden md:table-cell">20日強弱 vs SPY</th>
                <th className="px-3 py-3 text-right">建議止蝕</th>
                <th className="px-3 py-3 text-center hidden md:table-cell">富途費率</th>
                <th className="px-4 py-3 text-right">判定</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStocks.map((s) => (
                <tr
                  key={s.symbol}
                  onClick={() => onSelectStock(s)}
                  className="cursor-pointer hover:bg-indigo-50/40 transition"
                >
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{s.symbol}</div>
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
                  <td className="px-3 py-3">
                    <div className="flex items-center justify-center gap-2">
                      <div className="h-2 w-14 overflow-hidden rounded-full bg-slate-100 hidden sm:block">
                        <div
                          className={`h-full rounded-full ${
                            s.score >= 70
                              ? 'bg-emerald-500'
                              : s.score >= 55
                                ? 'bg-amber-500'
                                : 'bg-slate-400'
                          }`}
                          style={{ width: `${s.score}%` }}
                        />
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-800 tabular-nums">
                        {s.score}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 hidden sm:table-cell tabular-nums">
                    <span
                      className={
                        s.indicators.rsi14 > 75
                          ? 'font-bold text-rose-600'
                          : s.indicators.rsi14 >= 50 && s.indicators.rsi14 <= 69
                            ? 'font-semibold text-emerald-700'
                            : ''
                      }
                    >
                      {s.indicators.rsi14}
                    </span>
                  </td>
                  <td
                    className={`px-3 py-3 text-right font-mono text-xs font-semibold hidden md:table-cell tabular-nums ${getTrendColor(
                      s.indicators.relativeStrength20d,
                      settings.colorMode
                    )}`}
                  >
                    {s.indicators.relativeStrength20d >= 0 ? '+' : ''}
                    {s.indicators.relativeStrength20d}%
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-rose-600 tabular-nums">
                    ${s.tradePlan.stopLoss.toFixed(2)}
                    <div className="text-[10px] text-slate-400 font-normal">-{s.tradePlan.stopLossPct}%</div>
                  </td>
                  <td className="px-3 py-3 text-center hidden md:table-cell">
                    {s.futuPlanHalf?.orderType === 'fractional' ? (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        碎股 $0.99
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        整股 $1.99
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${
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
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>
            數據由 GitHub Actions 逢交易日美股開市前自動從 Yahoo Finance 抓取計算；點按股票可即時檢視詳細買賣與富途止蝕單教學。
          </span>
        </div>
      </section>
    </div>
  );
}
