import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluatePositionStop, round2 } from '../src/utils/futuMath.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SCAN_PATH = path.join(ROOT_DIR, 'public', 'data', 'scan.json');
const SITE_URL = 'https://step520-dot.github.io/futu-3k-quant/';

/**
 * Parses MY_HOLDINGS secret string into normalized position objects.
 * Format examples:
 *   "AMZN:273.15:0.7:254.03"
 *   "AMZN:273.15:0.7:254.03:314.12, META:732:0.26:695.10"
 */
export function parseHoldingsEnv(rawStr) {
  if (!rawStr || typeof rawStr !== 'string') return [];
  const entries = rawStr
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed = [];
  for (const entry of entries) {
    const parts = entry.split(':').map((p) => p.trim());
    const symbol = (parts[0] || '').toUpperCase();
    const entryPrice = Number(parts[1]);
    const shares = Number(parts[2]);
    if (!symbol || !entryPrice || !shares || entryPrice <= 0 || shares <= 0) continue;

    const stopLoss =
      parts[3] && Number(parts[3]) > 0 ? round2(Number(parts[3])) : round2(entryPrice * 0.93);
    const targetPrice =
      parts[4] && Number(parts[4]) > entryPrice ? round2(Number(parts[4])) : null;

    parsed.push({
      symbol,
      entryPrice: round2(entryPrice),
      shares,
      stopLoss,
      currentStopLoss: stopLoss,
      targetPrice,
      peakPrice: round2(entryPrice),
      openedAt: new Date().toISOString(),
    });
  }
  return parsed;
}

/**
 * Decides whether a notification should be sent right now:
 * - Always send on manual trigger ('workflow_dispatch') so the user can test anytime.
 * - Never send on code pushes ('push') to avoid spamming during updates.
 * - On scheduled runs ('schedule'), only send once per trading day right before US market open
 *   (09:00 - 09:29 America/New_York time — automatically adapts to US Summer/Winter DST!).
 */
export function shouldSendNotification(eventName, now = new Date()) {
  if (eventName === 'workflow_dispatch' || eventName === 'manual') {
    return { send: true, reason: '手動觸發測試通知' };
  }
  if (eventName === 'push') {
    return { send: false, reason: '程式碼更新推送（略過通知免洗版）' };
  }
  if (eventName === 'schedule') {
    const nyFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(nyFmt.formatToParts(now).map((p) => [p.type, p.value]));
    const weekday = parts.weekday;
    if (weekday === 'Sat' || weekday === 'Sun') {
      return { send: false, reason: '週末休市略過通知' };
    }
    const hour = Number(parts.hour === '24' ? 0 : parts.hour);
    const minute = Number(parts.minute);
    const nyMins = hour * 60 + minute;
    // 09:00 (540) to 09:29 (569) ET = 15-30 minutes before US open (works for both EDT & EST)
    if (nyMins >= 540 && nyMins <= 569) {
      return { send: true, reason: '美股開市前黃金推送窗口（紐約時間 09:00-09:29）' };
    }
    return {
      send: false,
      reason: `非開市前推送窗口（現為紐約時間 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}），每日只發 1 條防洗版`,
    };
  }
  return { send: false, reason: `略過事件 ${eventName || 'unknown'}` };
}

/**
 * Formats a concise, beginner-friendly Cantonese pre-market summary message,
 * including live tracking of user's held positions (when MY_HOLDINGS is configured).
 */
export function buildPreMarketMessage(scan, holdings = []) {
  const regime = scan?.marketRegime || {};
  const usdHkd = Number(scan?.usdHkd) || 7.78;
  const timeStr = scan?.generatedAtHkt || '';
  const stocks = Array.isArray(scan?.stocks) ? scan.stocks : [];
  const stockMap = new Map(stocks.map((s) => [s.symbol, s]));
  const buys = stocks.filter((s) => s.verdict === 'BUY');
  const heldSet = new Set(holdings.map((h) => h.symbol));
  // Recommend top BUY stock the user doesn't already hold (fall back to overall top1 if all held)
  const top1 = buys.find((s) => !heldSet.has(s.symbol)) || buys[0];
  const backups = buys.filter((s) => s.symbol !== top1?.symbol && !heldSet.has(s.symbol)).slice(0, 2);

  const emoji =
    regime.status === 'GREEN' ? '🟢' : regime.status === 'YELLOW' ? '🟡' : '🔴';

  const lines = [
    '📊【3K 富途美股盤前雷達】',
    `🕒 ${timeStr}`,
    `大市：${emoji} ${regime.label || '未知'}`,
  ];

  // Section 1: User's Active Holdings Tracking (Right at the top!)
  if (Array.isArray(holdings) && holdings.length > 0) {
    lines.push('');
    lines.push('💼【我的持倉盯盤】');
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
      } else {
        lines.push(`  止蝕：$${ev.activeStop}｜目標：$${ev.targetPrice}`);
      }
    }
  }

  lines.push('');

  // Section 2: Today's New Opportunity
  if (!regime.allowNewEntries || !top1) {
    lines.push('🛡️ 今日新倉建議：唔好開新倉，留住現金最安全！');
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

    const heading = holdings.length > 0 ? '🔥 今日新倉推介' : '🔥 今日首選 No.1';
    lines.push(`${heading}：${top1.symbol}（${top1.name}・${top1.score}分）`);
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

  lines.push('');
  lines.push(`🔗 打開睇詳情：${SITE_URL}`);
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

async function sendNtfy(topic, text) {
  const url = `https://ntfy.sh/${encodeURIComponent(topic.trim())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Title: '3K Futu US Pre-Market Radar',
      Priority: 'high',
      Tags: 'chart_with_upwards_trend',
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

async function main() {
  const eventName = process.env.GITHUB_EVENT_NAME || 'manual';
  const decision = shouldSendNotification(eventName);
  if (!decision.send) {
    console.log(`ℹ️ 略過推送：${decision.reason}`);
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

  const raw = await fs.readFile(SCAN_PATH, 'utf8');
  const scan = JSON.parse(raw);
  const holdings = parseHoldingsEnv(process.env.MY_HOLDINGS || '');
  const message = buildPreMarketMessage(scan, holdings);

  console.log(
    `📣 觸發每日盤前通知（原因：${decision.reason}，追蹤持倉數：${holdings.length}）`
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
      sendNtfy(ntfyTopic, message).catch((err) => {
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
}

// Only auto-run when invoked directly via CLI (not when imported by unit tests)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.warn('⚠️ 通知模組執行異常（不影響網站部署）：', err?.message || err);
  });
}
