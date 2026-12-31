import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  encodeHoldingsSync,
  evaluatePositionStop,
  parseHoldingsString,
} from '../src/utils/futuMath.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SCAN_PATH = path.join(ROOT_DIR, 'public', 'data', 'scan.json');
const NOTIFY_STATE_PATH = path.join(ROOT_DIR, 'public', 'data', 'notify-state.json');
const SITE_URL = 'https://step520-dot.github.io/futu-3k-quant/';

export function parseHoldingsEnv(rawStr) {
  return parseHoldingsString(rawStr);
}

function getNyClock(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour === '24' ? 0 : parts.hour);
  const minute = Number(parts.minute);
  return {
    dateNy: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    hour,
    minute,
    nyMins: hour * 60 + minute,
  };
}

/**
 * Decides whether a pre-market notification window is active right now:
 * - Always send on manual trigger ('workflow_dispatch') so the user can test anytime.
 * - Never send on code pushes ('push') to avoid spamming during updates.
 * - On scheduled runs ('schedule'), returns true in the NY pre-market window (09:00 - 09:29 ET).
 */
export function shouldSendNotification(eventName, now = new Date()) {
  if (eventName === 'workflow_dispatch' || eventName === 'manual') {
    return { send: true, mode: 'daily', reason: '手動觸發測試通知' };
  }
  if (eventName === 'push') {
    return { send: false, mode: 'skip', reason: '程式碼更新推送（略過通知免洗版）' };
  }
  if (eventName === 'schedule') {
    const ny = getNyClock(now);
    if (ny.weekday === 'Sat' || ny.weekday === 'Sun') {
      return { send: false, mode: 'skip', reason: '週末休市略過通知' };
    }
    // 09:00 (540) to 09:29 (569) ET = 15-30 minutes before US open (works for both EDT & EST)
    if (ny.nyMins >= 540 && ny.nyMins <= 569) {
      return { send: true, mode: 'daily', reason: '美股開市前黃金推送窗口（紐約時間 09:00-09:29）' };
    }
    return {
      send: false,
      mode: 'skip',
      reason: `非開市前推送窗口（現為紐約時間 ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')}），每日只發 1 條防洗版`,
    };
  }
  return { send: false, mode: 'skip', reason: `略過事件 ${eventName || 'unknown'}` };
}

function buildSyncTargetUrl(holdings = [], rawHoldingsStr = '') {
  const syncSource =
    rawHoldingsStr.trim() ||
    holdings
      .map((p) => {
        const base = `${p.symbol}:${p.entryPrice}:${p.shares}:${p.stopLoss}`;
        return p.targetPrice ? `${base}:${p.targetPrice}` : base;
      })
      .join(',');
  if (syncSource) {
    const token = encodeHoldingsSync(syncSource);
    if (token) {
      return `${SITE_URL}#sync=${token}`;
    }
  }
  return SITE_URL;
}

/**
 * Evaluates whether to send:
 * 1. Normal Daily Pre-Market Summary (09:00 - 09:29 ET, once per NY trading day)
 * 2. Mid-Session Emergency Alert (09:30 - 16:25 ET, every 30 min):
 *    - Fires ONLY when Market Regime turns RED, OR a held stock hits SELL_NOW / TARGET_DUAL / UPDATE_STOP
 *    - Deduplicated per NY trading day so the same alert never spams repeatedly.
 */
export function evaluateNotificationPlan({
  eventName = 'schedule',
  now = new Date(),
  scan = null,
  holdings = [],
  prevState = null,
} = {}) {
  const ny = getNyClock(now);
  const sameDay = prevState?.dateNy === ny.dateNy;
  const sentKeys = new Set(sameDay && Array.isArray(prevState?.sentKeys) ? prevState.sentKeys : []);
  const dailySent = sameDay ? Boolean(prevState?.dailySent) : false;

  const baseNextState = {
    dateNy: ny.dateNy,
    dailySent,
    lastRegime: scan?.marketRegime?.status || prevState?.lastRegime || null,
    sentKeys: Array.from(sentKeys),
  };

  if (eventName === 'workflow_dispatch' || eventName === 'manual') {
    return {
      send: true,
      mode: 'daily',
      reason: '手動觸發測試通知',
      triggers: [],
      nextState: baseNextState,
    };
  }

  if (eventName === 'push') {
    return {
      send: false,
      mode: 'skip',
      reason: '程式碼更新推送（略過通知免洗版）',
      triggers: [],
      nextState: baseNextState,
    };
  }

  if (eventName !== 'schedule') {
    return {
      send: false,
      mode: 'skip',
      reason: `略過事件 ${eventName || 'unknown'}`,
      triggers: [],
      nextState: baseNextState,
    };
  }

  if (ny.weekday === 'Sat' || ny.weekday === 'Sun') {
    return {
      send: false,
      mode: 'skip',
      reason: '週末休市略過通知',
      triggers: [],
      nextState: baseNextState,
    };
  }

  const regime = scan?.marketRegime || {};
  const stocks = Array.isArray(scan?.stocks) ? scan.stocks : [];
  const stockMap = new Map(stocks.map((s) => [s.symbol, s]));

  // Pre-market daily summary window: 09:00 - 09:29 ET
  if (ny.nyMins >= 540 && ny.nyMins <= 569) {
    if (dailySent) {
      return {
        send: false,
        mode: 'skip',
        reason: `今日（${ny.dateNy}）盤前摘要已發送，略過重複發送`,
        triggers: [],
        nextState: baseNextState,
      };
    }
    // Also mark current regime & holding triggers as seen so mid-session won't immediately repeat them
    if (regime.status === 'RED') sentKeys.add('REGIME_RED');
    for (const pos of holdings) {
      const scanStock = stockMap.get(pos.symbol) || null;
      const ev = evaluatePositionStop(pos, scanStock?.price ?? pos.entryPrice, {
        stockScan: scanStock,
        marketRegime: regime,
        profitMode: 'both',
        targetProfitPct: 15,
      });
      const action = ev.sellDecision?.action;
      if (action === 'SELL_NOW' || action === 'TARGET_DUAL' || action === 'UPDATE_STOP') {
        sentKeys.add(`${pos.symbol}:${action}`);
      }
    }
    return {
      send: true,
      mode: 'daily',
      reason: '美股開市前黃金推送窗口（紐約時間 09:00-09:29）',
      triggers: [],
      nextState: {
        ...baseNextState,
        dailySent: true,
        sentKeys: Array.from(sentKeys),
      },
    };
  }

  // US Mid-Session & Close Emergency Monitor: 09:30 - 16:25 ET (570..985)
  if (ny.nyMins >= 570 && ny.nyMins <= 985) {
    const triggers = [];

    // Trigger 1: Market Regime flipped to RED mid-session!
    if (regime.status === 'RED' && !sentKeys.has('REGIME_RED')) {
      triggers.push({
        key: 'REGIME_RED',
        type: 'REGIME_RED',
        label: '🔴 大市盤中突然轉紅燈（跌穿中期均線或恐慌飆升）',
      });
    }

    // Trigger 2: Any held stock newly hits SELL_NOW, TARGET_DUAL (+15%), or UPDATE_STOP (+8%)
    for (const pos of holdings) {
      const scanStock = stockMap.get(pos.symbol) || null;
      const ev = evaluatePositionStop(pos, scanStock?.price ?? pos.entryPrice, {
        stockScan: scanStock,
        marketRegime: regime,
        profitMode: 'both',
        targetProfitPct: 15,
      });
      const action = ev.sellDecision?.action;
      if (action === 'SELL_NOW' || action === 'TARGET_DUAL' || action === 'UPDATE_STOP') {
        const key = `${pos.symbol}:${action}`;
        if (!sentKeys.has(key)) {
          triggers.push({
            key,
            type: action,
            symbol: pos.symbol,
            pos,
            ev,
            label: `${pos.symbol}：${ev.sellDecision.badge}`,
          });
        }
      }
    }

    if (triggers.length === 0) {
      return {
        send: false,
        mode: 'skip',
        reason: `美股盤中例行掃描正常（大市 ${regime.status || '未知'}，無新增緊急賣出／轉紅燈信號），靜音不打擾`,
        triggers: [],
        nextState: baseNextState,
      };
    }

    for (const t of triggers) sentKeys.add(t.key);
    return {
      send: true,
      mode: 'emergency',
      reason: `美股盤中觸發緊急警報：${triggers.map((t) => t.key).join(', ')}`,
      triggers,
      nextState: {
        ...baseNextState,
        sentKeys: Array.from(sentKeys),
      },
    };
  }

  return {
    send: false,
    mode: 'skip',
    reason: `非美股開市／監察時段（紐約時間 ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')}），靜音不打擾`,
    triggers: [],
    nextState: baseNextState,
  };
}

/**
 * Formats an urgent mid-session WhatsApp alert when the market suddenly turns RED
 * or a held stock hits a sell / profit-taking / breakeven-stop milestone.
 */
export function buildMidSessionAlertMessage(scan, holdings = [], triggers = [], rawHoldingsStr = '') {
  const regime = scan?.marketRegime || {};
  const usdHkd = Number(scan?.usdHkd) || 7.78;
  const timeStr = scan?.generatedAtHkt || '';
  const stocks = Array.isArray(scan?.stocks) ? scan.stocks : [];
  const stockMap = new Map(stocks.map((s) => [s.symbol, s]));
  const hasRedFlip = triggers.some((t) => t.type === 'REGIME_RED');
  const emoji =
    regime.status === 'GREEN' ? '🟢' : regime.status === 'YELLOW' ? '🟡' : '🔴';

  const lines = [
    hasRedFlip
      ? '🚨【緊急警報：美股盤中突然轉紅燈！】'
      : '🚨【美股盤中持倉賣出／止蝕警報！】',
    `🕒 ${timeStr}`,
    `大市：${emoji} ${regime.label || '紅燈警戒'}`,
  ];

  if (hasRedFlip && regime.indicators?.qqq) {
    lines.push(
      `⚠️ QQQ $${regime.indicators.qqq.price}（50日線 $${regime.indicators.qqq.ema50}）｜VIX ${regime.indicators.vix?.price ?? '-'}`
    );
  }

  if (Array.isArray(holdings) && holdings.length > 0) {
    lines.push('');
    lines.push(`💼【你手持嘅 ${holdings.length} 隻股票即時判定】`);
    for (const pos of holdings) {
      const scanStock = stockMap.get(pos.symbol) || null;
      const latestPrice = scanStock?.price ?? pos.entryPrice;
      const ev = evaluatePositionStop(pos, latestPrice, {
        stockScan: scanStock,
        marketRegime: regime,
        profitMode: 'both',
        targetProfitPct: 15,
      });
      const pnlHkd = Math.round(ev.netPnlUsd * usdHkd);
      const sign = pnlHkd >= 0 ? '+' : '';
      lines.push(`• ${pos.symbol}：現價 US$${ev.price.toFixed(2)}｜淨盈虧 ${sign}HK$${pnlHkd} (${ev.netPnlPct >= 0 ? '+' : ''}${ev.netPnlPct}%)`);
      lines.push(`  判定：${ev.sellDecision.badge}`);
      if (ev.sellDecision.action === 'SELL_NOW') {
        lines.push(`  👉 ${ev.sellDecision.headline}`);
      } else if (ev.sellDecision.action === 'TARGET_DUAL') {
        const floorHkd = Math.max(0, Math.round(ev.guaranteedFloorPnlUsd * usdHkd));
        lines.push(`  👉 可即沽袋 +HK$${pnlHkd}，或將止蝕改高至 $${ev.recommendedStop}（保底 +HK$${floorHkd}）`);
      } else if (ev.sellDecision.action === 'UPDATE_STOP') {
        lines.push(`  👉 建議將富途止蝕／提醒改高至 US$${ev.recommendedStop}`);
      } else {
        lines.push(`  止蝕：$${ev.activeStop}（未跌穿可守實，唔使恐慌亂斬）`);
      }
    }
  } else if (hasRedFlip) {
    lines.push('');
    lines.push('🛡️ 大市轉紅燈，今晚唔好開新倉，保留現金最穩陣！');
  }

  const targetUrl = buildSyncTargetUrl(holdings, rawHoldingsStr);
  lines.push('');
  lines.push(`🔗 立即打開查看詳情：${targetUrl}`);
  return lines.join('\n');
}

/**
 * Formats a concise, beginner-friendly Cantonese pre-market summary message,
 * including live tracking of user's held positions and an auto-sync URL hash.
 */
export function buildPreMarketMessage(scan, holdings = [], rawHoldingsStr = '') {
  const regime = scan?.marketRegime || {};
  const usdHkd = Number(scan?.usdHkd) || 7.78;
  const timeStr = scan?.generatedAtHkt || '';
  const stocks = Array.isArray(scan?.stocks) ? scan.stocks : [];
  const stockMap = new Map(stocks.map((s) => [s.symbol, s]));
  const buys = stocks.filter((s) => s.verdict === 'BUY');
  const top1 = buys[0] || null;
  const backups = buys.slice(1, 3);
  const hasHoldings = Array.isArray(holdings) && holdings.length > 0;

  const emoji =
    regime.status === 'GREEN' ? '🟢' : regime.status === 'YELLOW' ? '🟡' : '🔴';

  const lines = [
    hasHoldings ? '💼【3K 富途持倉專注盯盤】' : '📊【3K 富途美股盤前雷達】',
    `🕒 ${timeStr}`,
    `大市：${emoji} ${regime.label || '未知'}`,
  ];

  if (hasHoldings) {
    // Focus Mode: Only track user's held stocks; pause new stock picks until sold out
    lines.push('');
    lines.push(`🎯【我的持倉盯盤（${holdings.length} 隻）】`);
    for (const pos of holdings) {
      const scanStock = stockMap.get(pos.symbol) || null;
      const latestPrice = scanStock?.price ?? pos.entryPrice;
      const ev = evaluatePositionStop(pos, latestPrice, {
        stockScan: scanStock,
        marketRegime: regime,
        profitMode: 'both',
        targetProfitPct: 15,
      });
      const pnlHkd = Math.round(ev.netPnlUsd * usdHkd);
      const sign = pnlHkd >= 0 ? '+' : '';
      lines.push(`• ${pos.symbol}（${pos.shares}股 @ $${pos.entryPrice}）`);
      lines.push(
        `  現價：US$${ev.price.toFixed(2)}｜淨盈虧 ${sign}HK$${pnlHkd} (${ev.netPnlPct >= 0 ? '+' : ''}${ev.netPnlPct}%)`
      );
      lines.push(`  判定：${ev.sellDecision.badge}`);
      if (ev.sellDecision.action === 'TARGET_DUAL') {
        const floorHkd = Math.max(0, Math.round(ev.guaranteedFloorPnlUsd * usdHkd));
        lines.push(`  👉 可即沽袋 +HK$${pnlHkd}，或將止蝕改高至 $${ev.recommendedStop}（保底 +HK$${floorHkd}）`);
      } else if (ev.sellDecision.action === 'UPDATE_STOP') {
        lines.push(`  👉 建議將富途止蝕／提醒改高至 US$${ev.recommendedStop}`);
      } else if (ev.sellDecision.action === 'SELL_NOW') {
        lines.push(`  🚨 ${ev.sellDecision.headline}`);
      } else {
        lines.push(`  止蝕：$${ev.activeStop}｜目標：$${ev.targetPrice}`);
      }
    }
    lines.push('');
    lines.push('⏸️ 持股期間專心盯實手中股票，已暫停推介新股；盤中如大市突轉紅燈或觸及止蝕／目標價會即時發緊急警報！');
  } else {
    // Empty Portfolio Mode: Recommend today's best new stock entry
    lines.push('');
    if (!regime.allowNewEntries || !top1) {
      lines.push('🛡️ 今日建議：唔好開新倉，留住現金最安全！');
    } else {
      const plan = top1.futuPlanHalf;
      const investUsd = plan?.investAmountUsd ?? 190;
      const investHkd = Math.round(investUsd * usdHkd);
      const feeLabel =
        plan?.orderType === 'fractional'
          ? `碎股免佣 US$${plan.estimatedBuyFeeUsd}`
          : `整股 US$${plan?.estimatedBuyFeeUsd ?? 1.99}`;
      const maxLossHkd = Math.round(
        (investUsd * ((top1.tradePlan?.stopLossPct || 7) / 100) + (plan?.estimatedRoundTripFeeUsd || 1.98)) *
          usdHkd
      );

      lines.push(`🔥 今日首選 No.1：${top1.symbol}（${top1.name}・${top1.score}分）`);
      lines.push(
        `現價：US$${top1.price.toFixed(2)} (${top1.dayChangePct >= 0 ? '+' : ''}${top1.dayChangePct.toFixed(2)}%)`
      );
      lines.push(`建議落單：約 US$${investUsd}（HK$${investHkd}・${feeLabel}）`);
      lines.push(`止蝕價：US$${top1.tradePlan.stopLoss.toFixed(2)}（最多蝕約 HK$${maxLossHkd}）`);
      lines.push(`目標價：US$${top1.tradePlan.target1.toFixed(2)} (+${top1.tradePlan.target1Pct}%)`);

      if (backups.length > 0) {
        lines.push(`📌 後備：${backups.map((b) => `${b.symbol}(${b.score}分)`).join('、')}`);
      }
    }
  }

  const targetUrl = buildSyncTargetUrl(holdings, rawHoldingsStr);

  lines.push('');
  lines.push(
    hasHoldings
      ? `🔗 打開睇持倉詳情：${targetUrl}`
      : `🔗 打開睇完整掃描與落單步驟：${targetUrl}`
  );
  return lines.join('\n');
}

async function sendWhatsAppCallMeBot(phone, apiKey, text) {
  const cleanPhone = phone.replace(/[\s-]/g, '');
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(cleanPhone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`CallMeBot HTTP ${res.status}: ${body.slice(0, 150)}`);
  }
  console.log('✅ WhatsApp (CallMeBot) 通知已發送！');
}

async function sendNtfy(topic, text, isUrgent = false) {
  const url = `https://ntfy.sh/${encodeURIComponent(topic.trim())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Title: isUrgent ? 'URGENT: 3K Futu US Market Alert' : '3K Futu US Pre-Market Radar',
      Priority: isUrgent ? 'urgent' : 'high',
      Tags: isUrgent ? 'rotating_light' : 'chart_with_upwards_trend',
      Click: SITE_URL,
    },
    body: text,
  });
  if (!res.ok) {
    throw new Error(`ntfy HTTP ${res.status}`);
  }
  console.log('✅ ntfy 手機推送通知已發送！');
}

async function sendTelegram(botToken, chatId, text) {
  const url = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Telegram HTTP ${res.status}: ${body.slice(0, 150)}`);
  }
  console.log('✅ Telegram 通知已發送！');
}

async function loadNotifyState() {
  try {
    const raw = await fs.readFile(NOTIFY_STATE_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function saveNotifyState(state) {
  await fs.mkdir(path.dirname(NOTIFY_STATE_PATH), { recursive: true });
  await fs.writeFile(NOTIFY_STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

async function main() {
  const eventName = process.env.GITHUB_EVENT_NAME || 'manual';
  const raw = await fs.readFile(SCAN_PATH, 'utf8');
  const scan = JSON.parse(raw);
  const rawHoldings = process.env.MY_HOLDINGS || '';
  const holdings = parseHoldingsEnv(rawHoldings);
  const prevState = await loadNotifyState();

  const plan = evaluateNotificationPlan({
    eventName,
    now: new Date(),
    scan,
    holdings,
    prevState,
  });

  if (!plan.send) {
    console.log(`ℹ️ 略過推送：${plan.reason}`);
    return;
  }

  const waPhone = process.env.WHATSAPP_PHONE?.trim();
  const waKey = process.env.WHATSAPP_API_KEY?.trim();
  const ntfyTopic = process.env.NTFY_TOPIC?.trim();
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();

  const hasAnyChannel = Boolean((waPhone && waKey) || ntfyTopic || (tgToken && tgChatId));
  if (!hasAnyChannel) {
    console.log('ℹ️ 尚未於 GitHub Secrets 設定 WHATSAPP_PHONE / WHATSAPP_API_KEY（或 NTFY_TOPIC / TELEGRAM），略過通知推送。');
    return;
  }

  const message =
    plan.mode === 'emergency'
      ? buildMidSessionAlertMessage(scan, holdings, plan.triggers, rawHoldings)
      : buildPreMarketMessage(scan, holdings, rawHoldings);

  console.log(
    `📣 觸發${plan.mode === 'emergency' ? '盤中緊急警報' : '每日盤前通知'}（原因：${plan.reason}，追蹤持倉數：${holdings.length}）`
  );

  const tasks = [];
  if (waPhone && waKey) {
    tasks.push(
      sendWhatsAppCallMeBot(waPhone, waKey, message).catch((err) => {
        console.warn(`⚠️ WhatsApp 推送失敗（不影響網站部署）：${err.message}`);
      })
    );
  }
  if (ntfyTopic) {
    tasks.push(
      sendNtfy(ntfyTopic, message, plan.mode === 'emergency').catch((err) => {
        console.warn(`⚠️ ntfy 推送失敗（不影響網站部署）：${err.message}`);
      })
    );
  }
  if (tgToken && tgChatId) {
    tasks.push(
      sendTelegram(tgToken, tgChatId, message).catch((err) => {
        console.warn(`⚠️ Telegram 推送失敗（不影響網站部署）：${err.message}`);
      })
    );
  }

  await Promise.all(tasks);

  if (eventName === 'schedule') {
    await saveNotifyState(plan.nextState);
  }
}

// Only auto-run when invoked directly via CLI (not when imported by unit tests)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.warn('⚠️ 通知模組執行異常（不影響網站部署）：', err?.message || err);
  });
}

