import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Clock,
  Palette,
  Radar,
  Settings,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import PreMarketScan from './components/PreMarketScan.jsx';
import PortfolioTracker from './components/PortfolioTracker.jsx';
import StrategySettings from './components/StrategySettings.jsx';
import StockDetailModal from './components/StockDetailModal.jsx';
import {
  calculateFutuFee,
  decodeHoldingsSync,
  DEFAULT_SETTINGS,
  evaluatePositionStop,
  getUsMarketCountdownHkt,
  loadLocalJson,
  resolvePositionPrice,
  round2,
  saveLocalJson,
  STORAGE_KEYS,
} from './utils/futuMath.js';

class ModalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, errorMsg: error?.message || '顯示圖表時發生錯誤' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={this.props.onClose}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-bold text-rose-700">圖表彈窗載入異常</h4>
            <p className="text-xs text-slate-600">{this.state.errorMsg}</p>
            <button
              onClick={this.props.onClose}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              關閉返回
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function getInitialPositionsWithHashSync() {
  const local = loadLocalJson(STORAGE_KEYS.POSITIONS, []);
  try {
    const hash = window.location.hash || '';
    const match = hash.match(/[#&]sync=([^&]+)/);
    if (!match) return { positions: local, syncedSymbols: [] };
    const synced = decodeHoldingsSync(match[1]);
    if (synced.length === 0) return { positions: local, syncedSymbols: [] };

    // Merge synced holdings into local positions without losing higher peakPrice or updated stop
    const realLocal = local.filter((p) => !p.isDemo);
    const bySymbol = new Map(realLocal.map((p) => [p.symbol, p]));
    for (const item of synced) {
      const existing = bySymbol.get(item.symbol);
      if (existing) {
        bySymbol.set(item.symbol, {
          ...existing,
          entryPrice: item.entryPrice,
          shares: item.shares,
          buyFeeUsd: item.buyFeeUsd,
          stopLoss: item.stopLoss,
          currentStopLoss: Math.max(Number(existing.currentStopLoss || 0), item.stopLoss),
          targetPrice: item.targetPrice || existing.targetPrice,
        });
      } else {
        bySymbol.set(item.symbol, item);
      }
    }
    const merged = Array.from(bySymbol.values());
    saveLocalJson(STORAGE_KEYS.POSITIONS, merged);
    // Clean URL hash so bookmarking stays neat
    if (window.history?.replaceState) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    return { positions: merged, syncedSymbols: synced.map((s) => s.symbol) };
  } catch {
    return { positions: local, syncedSymbols: [] };
  }
}

export default function App() {
  const [initialBoot] = useState(() => getInitialPositionsWithHashSync());
  const [activeTab, setActiveTab] = useState('scan'); // 'scan' | 'portfolio' | 'settings'
  const [scanData, setScanData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [syncNotice, setSyncNotice] = useState(() =>
    initialBoot.syncedSymbols.length > 0
      ? `已自動同步你嘅持倉：${initialBoot.syncedSymbols.join('、')}（轉去「持倉與止蝕」即睇最新盈虧）`
      : ''
  );

  const [settings, setSettings] = useState(() => {
    const saved = loadLocalJson(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS);
    if (saved.strategyVersion !== 'v2') {
      return {
        ...DEFAULT_SETTINGS,
        ...saved,
        strategyVersion: 'v2',
        maxStopLossPct: saved.maxStopLossPct === 7 || !saved.maxStopLossPct ? 9 : saved.maxStopLossPct,
        targetProfitPct: saved.targetProfitPct === 15 || !saved.targetProfitPct ? 16 : saved.targetProfitPct,
      };
    }
    return { ...DEFAULT_SETTINGS, ...saved };
  });
  const [positions, setPositions] = useState(() => initialBoot.positions);
  const [trades, setTrades] = useState(() => loadLocalJson(STORAGE_KEYS.TRADES, []));

  const [selectedStock, setSelectedStock] = useState(null);
  const [prefillBuy, setPrefillBuy] = useState(null);
  const [liveQuotes, setLiveQuotes] = useState({});
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [marketClock, setMarketClock] = useState(() => getUsMarketCountdownHkt());

  // Persist local state
  useEffect(() => saveLocalJson(STORAGE_KEYS.SETTINGS, settings), [settings]);
  useEffect(() => saveLocalJson(STORAGE_KEYS.POSITIONS, positions), [positions]);
  useEffect(() => saveLocalJson(STORAGE_KEYS.TRADES, trades), [trades]);

  // Update HKT US market countdown every 30s
  useEffect(() => {
    const id = setInterval(() => setMarketClock(getUsMarketCountdownHkt()), 30000);
    return () => clearInterval(id);
  }, []);

  const fetchScanJson = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`./data/scan.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setScanData(json);
    } catch (err) {
      setLoadError(`未能讀取最新盤前掃描檔案（${err.message}）。請稍後重試或檢查 GitHub Actions 狀態。`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchScanJson();
  }, [fetchScanJson]);

  // Auto-refresh latest scan.json when user switches back to this browser tab / unlocks phone
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        fetchScanJson();
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [fetchScanJson]);

  const scanMap = useMemo(() => {
    const map = {};
    for (const s of scanData?.stocks || []) {
      map[s.symbol] = s;
    }
    return map;
  }, [scanData]);

  // When a newer scan.json arrives, automatically refresh peakPrice and clear stale manual test prices
  useEffect(() => {
    if (!scanData?.generatedAt || !scanData?.stocks?.length) return;
    const scanTs = Date.parse(scanData.generatedAt);
    if (!scanTs) return;

    setPositions((prev) => {
      let changed = false;
      const next = prev.map((pos) => {
        const scanned = scanMap[pos.symbol];
        if (!scanned || typeof scanned.price !== 'number' || scanned.price <= 0) return pos;

        const manualTs = pos.manualPriceAt ? Date.parse(pos.manualPriceAt) : 0;
        const staleManual = Boolean(pos.manualPrice) && (!manualTs || scanTs >= manualTs);
        const higherPeak = scanned.price > Number(pos.peakPrice || pos.entryPrice || 0);

        if (!staleManual && !higherPeak) return pos;
        changed = true;
        return {
          ...pos,
          ...(staleManual ? { manualPrice: null, manualPriceAt: null } : {}),
          ...(higherPeak ? { peakPrice: round2(scanned.price) } : {}),
        };
      });
      return changed ? next : prev;
    });
  }, [scanData?.generatedAt, scanMap]);

  // Optional live quote refresh via user's own free Finnhub key
  const refreshLiveQuotes = useCallback(async () => {
    const apiKey = settings.finnhubApiKey?.trim();
    if (!apiKey || positions.length === 0) return;
    setRefreshingQuotes(true);
    try {
      const uniqueSymbols = Array.from(new Set(positions.map((p) => p.symbol)));
      const fetchedQuotes = {};
      await Promise.all(
        uniqueSymbols.map(async (sym) => {
          try {
            const res = await fetch(
              `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(apiKey)}`
            );
            if (!res.ok) return;
            const data = await res.json();
            if (typeof data.c === 'number' && data.c > 0) {
              fetchedQuotes[sym] = { price: round2(data.c), updatedAt: Date.now() };
            }
          } catch {
            // Skip failed quote
          }
        })
      );
      if (Object.keys(fetchedQuotes).length > 0) {
        setLiveQuotes((prev) => ({ ...prev, ...fetchedQuotes }));
      }
    } finally {
      setRefreshingQuotes(false);
    }
  }, [settings.finnhubApiKey, positions]);

  // Auto-refresh scan data (and live Finnhub quotes if configured) when opening Portfolio tab
  useEffect(() => {
    if (activeTab === 'portfolio') {
      fetchScanJson();
      if (settings.finnhubApiKey?.trim()) {
        refreshLiveQuotes();
      }
    }
  }, [activeTab, fetchScanJson, settings.finnhubApiKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Evaluate stop-loss & sell verdicts across all open positions
  const activeAlerts = useMemo(() => {
    const alerts = [];
    for (const pos of positions) {
      const { price: currentPrice } = resolvePositionPrice(pos, {
        liveQuotes,
        scanMap,
        scanGeneratedAt: scanData?.generatedAt,
      });
      const ev = evaluatePositionStop(pos, currentPrice, {
        stockScan: scanMap[pos.symbol] || null,
        marketRegime: scanData?.marketRegime || null,
        profitMode: settings.profitMode || 'both',
        targetProfitPct: settings.targetProfitPct || 15,
      });
      if (
        ev.alertLevel !== 'OK' ||
        ev.sellDecision?.action === 'SELL_NOW' ||
        ev.sellDecision?.action === 'TARGET_DUAL'
      ) {
        alerts.push({
          symbol: pos.symbol,
          level:
            ev.sellDecision?.action === 'SELL_NOW'
              ? 'TRIGGERED'
              : ev.sellDecision?.action === 'TARGET_DUAL'
                ? 'TARGET_HIT'
                : ev.alertLevel,
          text: `${ev.sellDecision?.badge || ''} ${ev.alertText}`.trim(),
        });
      }
    }
    return alerts;
  }, [positions, liveQuotes, scanMap, scanData, settings.profitMode, settings.targetProfitPct]);

  // Trigger optional browser notification on critical stop-loss hit
  useEffect(() => {
    if (!settings.enableBrowserAlerts || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    const critical = activeAlerts.filter((a) => a.level === 'TRIGGERED' || a.level === 'TARGET_HIT');
    if (critical.length > 0) {
      new Notification('🚨 3K 富途止蝕／止盈提醒', {
        body: critical.map((c) => `${c.symbol}: ${c.text}`).join('\n'),
      });
    }
  }, [activeAlerts, settings.enableBrowserAlerts]);

  // Compute available cash for position sizing
  const usdHkd = settings.usdHkd || scanData?.usdHkd || 7.78;
  const initialCapitalUsd = round2(settings.initialCapitalHkd / usdHkd);
  const realizedNetPnlUsd = round2(trades.reduce((acc, t) => acc + Number(t.netPnlUsd || 0), 0));
  const investedCostUsd = round2(
    positions.reduce((acc, pos) => acc + pos.shares * pos.entryPrice + (pos.buyFeeUsd || 0), 0)
  );
  const availableCashUsd = round2(
    Math.max(0, initialCapitalUsd + realizedNetPnlUsd - investedCostUsd)
  );

  function handleQuickLogBuy(stock, orderPlan) {
    setSelectedStock(null);
    setPrefillBuy({
      symbol: stock.symbol,
      entryPrice: stock.price,
      shares: orderPlan?.shares || stock.futuPlanHalf?.shares || '',
      stopLoss: stock.tradePlan.stopLoss,
      targetPrice: stock.tradePlan.target1,
      note: `量化評分 ${stock.score} 分`,
    });
    setActiveTab('portfolio');
  }

  function handleAddPosition(pos) {
    setPositions((prev) => [pos, ...prev]);
  }

  function handleUpdatePosition(id, patch) {
    setPositions((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  function handleClosePosition(pos, exitPrice) {
    const sellFee = calculateFutuFee(pos.shares, exitPrice).totalFee;
    const buyFee = Number(pos.buyFeeUsd ?? calculateFutuFee(pos.shares, pos.entryPrice).totalFee);
    const totalFeesUsd = round2(buyFee + sellFee);
    const costBasis = pos.shares * pos.entryPrice + buyFee;
    const proceeds = pos.shares * exitPrice - sellFee;
    const netPnlUsd = round2(proceeds - costBasis);
    const netPnlPct = costBasis > 0 ? round2((netPnlUsd / costBasis) * 100) : 0;

    const closedRecord = {
      id: `tr_${Date.now()}`,
      symbol: pos.symbol,
      shares: pos.shares,
      entryPrice: pos.entryPrice,
      exitPrice: round2(exitPrice),
      totalFeesUsd,
      netPnlUsd,
      netPnlPct,
      openedAt: pos.openedAt,
      closedAt: new Date().toISOString(),
    };

    setTrades((prev) => [closedRecord, ...prev]);
    setPositions((prev) => prev.filter((p) => p.id !== pos.id));
  }

  function handleDeletePosition(id) {
    setPositions((prev) => prev.filter((p) => p.id !== id));
  }

  function handleImportBackup(data) {
    if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
    if (Array.isArray(data.positions)) setPositions(data.positions);
    if (Array.isArray(data.trades)) setTrades(data.trades);
  }

  const urgentCount = activeAlerts.filter(
    (a) => a.level === 'TRIGGERED' || a.level === 'WARNING'
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900">
                  3K 富途美股量化雷達
                </h1>
                <span className="rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                  V2.0 財報避雷＋低吸
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Clock className="h-3 w-3 text-indigo-500" />
                <span className="font-semibold text-indigo-700">{marketClock.badge}</span>
                <span className="hidden sm:inline">・{marketClock.detail}</span>
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                setSettings((s) => ({ ...s, colorMode: s.colorMode === 'us' ? 'hk' : 'us' }))
              }
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 transition"
              title="切換漲跌顏色顯示習慣"
            >
              <Palette className="h-3.5 w-3.5" />
              {settings.colorMode === 'us' ? '美股綠升紅跌' : '港股紅升綠跌'}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto max-w-6xl px-4">
          <nav className="flex gap-1 -mb-px">
            {[
              { id: 'scan', label: '每日盤前掃描', icon: Radar },
              { id: 'portfolio', label: '持倉與止蝕', icon: Wallet, badge: urgentCount },
              { id: 'settings', label: '策略與設定', icon: Settings },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs sm:text-sm font-semibold transition ${
                    active
                      ? 'border-indigo-600 text-indigo-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {tab.badge > 0 && (
                    <span className="ml-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white animate-pulse">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Global Stop-Loss / Trailing-Stop Alert Strip */}
      {activeAlerts.length > 0 && (
        <div
          className={`${
            urgentCount > 0 ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
          } px-4 py-2.5`}
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs font-semibold">
            <div className="flex items-center gap-2">
              {urgentCount > 0 ? (
                <AlertOctagon className="h-4 w-4 shrink-0" />
              ) : (
                <ShieldAlert className="h-4 w-4 shrink-0" />
              )}
              <span>
                {activeAlerts.map((a) => `【${a.symbol}】${a.text}`).join(' ｜ ')}
              </span>
            </div>
            {activeTab !== 'portfolio' && (
              <button
                onClick={() => setActiveTab('portfolio')}
                className="rounded-lg bg-white/20 px-2.5 py-1 text-xs font-bold hover:bg-white/30 transition"
              >
                立即查看持倉 →
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {syncNotice && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
            <span>✅ {syncNotice}</span>
            <div className="flex items-center gap-2">
              {activeTab !== 'portfolio' && (
                <button
                  onClick={() => {
                    setActiveTab('portfolio');
                    setSyncNotice('');
                  }}
                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-white font-bold hover:bg-emerald-700"
                >
                  即睇持倉 →
                </button>
              )}
              <button
                onClick={() => setSyncNotice('')}
                className="text-emerald-700 hover:underline"
              >
                關閉
              </button>
            </div>
          </div>
        )}

        {loadError && (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {loadError}
          </div>
        )}

        {activeTab === 'scan' && (
          <PreMarketScan
            scanData={scanData}
            loading={loading}
            positions={positions}
            scanMap={scanMap}
            liveQuotes={liveQuotes}
            availableCashUsd={availableCashUsd}
            openPositionsCount={positions.length}
            settings={settings}
            onRefresh={fetchScanJson}
            onSelectStock={setSelectedStock}
            onQuickLogBuy={handleQuickLogBuy}
            onGoToPortfolio={() => setActiveTab('portfolio')}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioTracker
            positions={positions}
            trades={trades}
            scanMap={scanMap}
            scanGeneratedAt={scanData?.generatedAt}
            scanGeneratedAtHkt={scanData?.generatedAtHkt}
            marketRegime={scanData?.marketRegime}
            liveQuotes={liveQuotes}
            settings={settings}
            loadingScan={loading}
            refreshingQuotes={refreshingQuotes}
            prefillBuy={prefillBuy}
            onClearPrefill={() => setPrefillBuy(null)}
            onAddPosition={handleAddPosition}
            onUpdatePosition={handleUpdatePosition}
            onClosePosition={handleClosePosition}
            onDeletePosition={handleDeletePosition}
            onRefreshScan={fetchScanJson}
            onRefreshLiveQuotes={refreshLiveQuotes}
          />
        )}

        {activeTab === 'settings' && (
          <StrategySettings
            settings={settings}
            positions={positions}
            trades={trades}
            onSaveSettings={setSettings}
            onImportBackup={handleImportBackup}
          />
        )}
      </main>

      {/* Footer Disclaimer */}
      <footer className="border-t border-slate-200 bg-white py-4 px-4 text-center text-[11px] text-slate-400">
        3K 富途美股量化雷達｜僅供量化數據分析與紀律止蝕輔助，不構成投資建議。投資涉及風險，落單前請於富途牛牛 APP 再次核實即時報價與收費。
      </footer>

      {/* Stock Detail Modal */}
      {selectedStock && (
        <ModalErrorBoundary key={selectedStock.symbol} onClose={() => setSelectedStock(null)}>
          <StockDetailModal
            stock={selectedStock}
            availableCashUsd={availableCashUsd}
            settings={settings}
            onClose={() => setSelectedStock(null)}
            onQuickLogBuy={handleQuickLogBuy}
          />
        </ModalErrorBoundary>
      )}
    </div>
  );
}
