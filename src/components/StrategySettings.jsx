import React, { useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  KeyRound,
  Save,
  ShieldCheck,
  Sliders,
  Upload,
} from 'lucide-react';

export default function StrategySettings({
  settings,
  positions,
  trades,
  onSaveSettings,
  onImportBackup,
}) {
  const [draft, setDraft] = useState(settings);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const fileInputRef = useRef(null);

  function handleSave(e) {
    e.preventDefault();
    onSaveSettings({
      ...draft,
      initialCapitalHkd: Math.max(500, Number(draft.initialCapitalHkd) || 3000),
      usdHkd: Math.max(7.0, Math.min(8.5, Number(draft.usdHkd) || 7.78)),
      maxPositions: Math.max(1, Math.min(5, Number(draft.maxPositions) || 2)),
      maxStopLossPct: Math.max(3, Math.min(15, Number(draft.maxStopLossPct) || 9)),
      targetProfitPct: Math.max(8, Math.min(40, Number(draft.targetProfitPct) || 16)),
      profitMode: draft.profitMode || 'both',
    });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  }

  async function handleToggleBrowserNotify() {
    if (!('Notification' in window)) {
      alert('你的瀏覽器不支援系統通知功能。');
      return;
    }
    if (Notification.permission !== 'granted') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        alert('未獲得通知權限，請於瀏覽器設定中允許通知。');
        return;
      }
    }
    const next = { ...draft, enableBrowserAlerts: !draft.enableBrowserAlerts };
    setDraft(next);
    onSaveSettings(next);
  }

  function handleExportJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings,
      positions,
      trades,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `futu-3k-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed && typeof parsed === 'object') {
          onImportBackup(parsed);
          alert('備份匯入成功！');
        }
      } catch {
        alert('備份檔格式錯誤，請確認選擇正確的 JSON 備份檔。');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="space-y-6">
      {/* V2.0 Backtest-Verified Upgrade Banner */}
      <section className="rounded-2xl border-2 border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-indigo-50/40 p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-extrabold text-white">
              V2.0 已生效
            </span>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              2 年真實回測優化升級摘要（2025–2027）
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-emerald-700">
            手續費拖累大減 83%・回撤低過 QQQ
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl bg-white border border-emerald-100 p-3 space-y-1">
            <div className="font-bold text-emerald-900">1. 新低相關選股池</div>
            <p className="text-slate-600 leading-snug">
              踢走高重疊／負夏普 <span className="line-through text-slate-400">XLK・COIN・NFLX</span>，換入{' '}
              <strong className="text-indigo-700">LLY（醫療）・GLD（黃金）・COST（消費）</strong>，相關性由 0.46 降至 0.36。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-emerald-100 p-3 space-y-1">
            <div className="font-bold text-emerald-900">2. 真實財報前 7 日自動避雷</div>
            <p className="text-slate-600 leading-snug">
              每日自動拉取美股財報日曆，未來 <strong>7 日內公布業績</strong> 自動封鎖開倉，並在持倉卡顯示財報倒數。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-emerald-100 p-3 space-y-1">
            <div className="font-bold text-emerald-900">3. V2 回踩低吸＋減頻止蝕</div>
            <p className="text-slate-600 leading-snug">
              改買回踩 EMA20 附近、止蝕擴至 <strong>9%（收市確認）</strong>、+10% 保本 / +16% 移止 8%，2 年回報由{' '}
              <strong className="text-rose-600">-33.3%</strong> 翻正至 <strong className="text-emerald-700">+5.0%</strong>！
            </p>
          </div>
        </div>
      </section>

      {/* Beginner 4 Golden Rules */}
      <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-slate-50 p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            HK$3,000 富途美股滾雪球・4 條新手鐵律
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">1. 善用富途碎股（&lt;1 股），手續費平一半</div>
            <p className="text-slate-600">
              富途買整股每次最少收 <strong>約 HK$16</strong>，但買 <strong>不足 1 股嘅碎股</strong> 免佣兼封頂只收 <strong>約 HK$8</strong>！而且唔好日日買賣，等贏夠波段先換股。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">2. 見到「紅燈」即刻忍手唔買</div>
            <p className="text-slate-600">
              三千蚊冇額外本金補充，最怕撞正大跌市。只要首頁亮紅燈，就安心揸住現金等市況轉綠先出手。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">3. 最多集中買 1–2 隻，唔好太分散</div>
            <p className="text-slate-600">
              本金三千如果買 5 隻股票，每隻得幾百蚊，手續費已經蝕晒。起步期集中 1–2 隻強勢股，滾到五六千港元以上先慢慢加多隻。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">4. 買完即掛富途止蝕單，安心瞓覺</div>
            <p className="text-slate-600">
              V2 減頻優化：每單止蝕上限 <strong>9%（收市確認防假跌穿）</strong>；一旦升夠 <strong>+10%</strong> 就上移止蝕變「必賺保本單」；升夠 <strong>+16%</strong> 就用 8% 移動鎖利一路跟上！
            </p>
          </div>
        </div>
      </section>

      {/* Simple Basic Settings */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-indigo-600" />
            基本本金與風控設定
          </h3>
          {savedNotice && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              已儲存 ✓
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">初始本金 (HK$)</label>
            <input
              type="number"
              min="500"
              step="100"
              value={draft.initialCapitalHkd}
              onChange={(e) => setDraft({ ...draft, initialCapitalHkd: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">最多同時買幾隻？</label>
            <select
              value={draft.maxPositions}
              onChange={(e) => setDraft({ ...draft, maxPositions: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value={1}>1 隻（全倉集中火力）</option>
              <option value={2}>2 隻（推薦・最平衡）</option>
              <option value={3}>3 隻（本金滾大後適用）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">每單最多止蝕幾多 (%)</label>
            <input
              type="number"
              min="3"
              max="15"
              step="0.5"
              value={draft.maxStopLossPct}
              onChange={(e) => setDraft({ ...draft, maxStopLossPct: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              升到目標價點處理？（止盈模式）
            </label>
            <select
              value={draft.profitMode || 'both'}
              onChange={(e) => setDraft({ ...draft, profitMode: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="both">雙軌模式（推薦：同時顯示「即放落袋」同「改高止蝕博大浪」任揀）</option>
              <option value="target_exit">到目標價即叫我沽出（落袋為安最安心）</option>
              <option value="trailing">純移動止蝕（唔叫賣，一路推高止蝕食大波段）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">止盈目標升幅 (%)</label>
            <input
              type="number"
              min="8"
              max="40"
              step="1"
              value={draft.targetProfitPct ?? 15}
              onChange={(e) => setDraft({ ...draft, targetProfitPct: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            onClick={handleToggleBrowserNotify}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              draft.enableBrowserAlerts
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Bell className="h-4 w-4" />
            {draft.enableBrowserAlerts ? '止蝕彈窗提醒：已開啟' : '開啟止蝕彈窗提醒'}
          </button>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 transition shadow-sm"
          >
            <Save className="h-4 w-4" />
            儲存設定
          </button>
        </div>

        {/* Collapsible Advanced Options (Hidden by default so beginners are not overwhelmed!) */}
        <div className="rounded-xl border border-slate-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
          >
            <span>進階選項（新手可略過：換機備份、即時價 API、手動重掃）</span>
            {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {showAdvanced && (
            <div className="p-4 space-y-4 bg-white border-t border-slate-100">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">美元兌港元匯率</label>
                  <input
                    type="number"
                    min="7.5"
                    max="8.0"
                    step="0.01"
                    value={draft.usdHkd}
                    onChange={(e) => setDraft({ ...draft, usdHkd: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1 text-xs font-semibold text-slate-700 mb-1">
                    <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                    Finnhub 免費即時價 API Key（可留空）
                  </label>
                  <input
                    type="password"
                    placeholder="唔填亦可每日自動掃描"
                    value={draft.finnhubApiKey || ''}
                    onChange={(e) => setDraft({ ...draft, finnhubApiKey: e.target.value.trim() })}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex items-center gap-1.5 text-xs text-slate-600">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>換手機前可匯出紀錄備份</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    匯出備份
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    匯入還原
                  </button>
                  <a
                    href={`https://github.com/${settings.repoSlug}/actions/workflows/daily-scan.yml`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    前往 GitHub 手動重掃
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
