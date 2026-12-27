import React, { useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Download,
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
  const fileInputRef = useRef(null);

  function handleSave(e) {
    e.preventDefault();
    onSaveSettings({
      ...draft,
      initialCapitalHkd: Math.max(500, Number(draft.initialCapitalHkd) || 3000),
      usdHkd: Math.max(7.0, Math.min(8.5, Number(draft.usdHkd) || 7.78)),
      maxPositions: Math.max(1, Math.min(5, Number(draft.maxPositions) || 2)),
      maxStopLossPct: Math.max(3, Math.min(15, Number(draft.maxStopLossPct) || 7)),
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
      {/* 3K Strategy Quick Playbook */}
      <section className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-slate-50 p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            HK$3,000 富途牛牛「3K 波段動能複利策略」核心守則
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">1. 善用富途「碎股 (&lt;1 股)」費率紅利</div>
            <p className="text-slate-600">
              富途美股整股單邊最低收費 <strong>US$1.99</strong>（來回 US$3.98），但買賣 <strong>&lt;1 股碎股</strong> 免佣金兼平台費封頂 <strong>US$0.99</strong>（平一半！）。本金只有 HK$3,000（約 US$385）時，嚴禁高頻當沖，每個月出手控制在 2–6 次以內。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">2. 紅綠燈先過濾大市，唔逆市硬撞</div>
            <p className="text-slate-600">
              當納指 QQQ 跌穿 50 日均線或恐慌指數 VIX ≥ 28，系統亮<strong>紅燈</strong>直接建議「現金為王」。小本金無新資金補充，避開一次大跌市勝過贏三次短線。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">3. 集中火力 1–2 隻，跟階段放大</div>
            <p className="text-slate-600">
              淨值低於 US$600 時最多同時持倉 1–2 隻（每筆至少 US$180），確保單筆手續費佔比壓低至 1% 以內；本金滾大至 US$600 及 US$1,500 以上再逐步解鎖 2–3 隻分散風險。
            </p>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-1.5">
            <div className="font-bold text-slate-900 text-sm">4. 三段式止蝕紀律（唔使捱夜睇盤）</div>
            <p className="text-slate-600">
              進場即於富途掛好<strong>硬止蝕（上限 -7%，約 HK$180–210）</strong>；浮盈達 <strong>+8%</strong> 上移止蝕至保本價（+1.5% 包手續費）；浮盈達 <strong>+15%</strong> 啟動移動止盈（最高價回撤 6% 離場）。
            </p>
          </div>
        </div>
      </section>

      {/* Parameter Settings Form */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-indigo-600" />
            資金與風控參數設定
          </h3>
          {savedNotice && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-800">
              已儲存設定 ✓
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
            <label className="block text-xs font-semibold text-slate-700 mb-1">最大同時持倉數</label>
            <select
              value={draft.maxPositions}
              onChange={(e) => setDraft({ ...draft, maxPositions: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value={1}>1 隻（全倉集中火力）</option>
              <option value={2}>2 隻（推薦・平衡費率與風險）</option>
              <option value={3}>3 隻（適合本金滾大至 US$1,000+）</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">單筆最大止蝕上限 (%)</label>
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
        </div>

        {/* Optional Finnhub API Key for Real-Time Browser Quote Refresh */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2">
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <KeyRound className="h-4 w-4 text-indigo-600" />
            可選：Finnhub 免費即時報價 API Key（僅保存在你本機瀏覽器）
          </label>
          <input
            type="password"
            placeholder="留空亦可正常使用 GitHub Actions 每日盤前數據；填入免費 Key 可於盤中一鍵即時刷新持倉價"
            value={draft.finnhubApiKey || ''}
            onChange={(e) => setDraft({ ...draft, finnhubApiKey: e.target.value.trim() })}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono focus:border-indigo-500 focus:outline-none"
          />
          <p className="text-[11px] text-slate-500">
            Finnhub 免費版（finnhub.io）提供每分鐘 60 次美股即時報價；若不填寫，系統會自動使用每日開市前 GitHub Actions 掃描報價及支援手動輸入現價檢查止蝕。
          </p>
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
            {draft.enableBrowserAlerts ? '瀏覽器止蝕彈窗通知：已開啟' : '開啟瀏覽器止蝕通知'}
          </button>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition shadow-sm"
          >
            <Save className="h-4 w-4" />
            儲存設定
          </button>
        </div>
      </form>

      {/* Local Backup Export / Import */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            本地資料備份與手機／電腦轉移
          </h4>
          <p className="text-xs text-slate-500">
            所有持倉與交易紀錄均安全保存在你瀏覽器本地，無需註冊帳號。換手機或清理瀏覽器前可一鍵匯出 JSON 備份。
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            <Download className="h-3.5 w-3.5" />
            匯出備份
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition"
          >
            <Upload className="h-3.5 w-3.5" />
            匯入還原
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </section>
    </div>
  );
}
