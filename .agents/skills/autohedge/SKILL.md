---
name: autohedge
description: >-
  Run a 5-agent hedge fund trading review pipeline (Director, Quant, Sentiment,
  Risk Manager, and Execution) adapted from The-Swarm-Corporation/AutoHedge.
  Use when evaluating US stocks, pre-market scan candidates, trade theses,
  position sizing, stop-loss levels, or generating structured JSON trade plans.
license: MIT
metadata:
  source: https://github.com/The-Swarm-Corporation/AutoHedge
  adapted_for: US equities & small-account quantitative risk management
---

# AutoHedge — Multi-Agent Hedge Fund Review Pipeline

Run a disciplined, risk-first 5-agent investment committee workflow adapted from
[The-Swarm-Corporation/AutoHedge](https://github.com/The-Swarm-Corporation/AutoHedge)
to evaluate trade ideas, validate quantitative and sentiment signals, enforce
strict position sizing and stop-loss rules, and produce structured trade plans.

> **Important:** This skill produces research, risk evaluations, and structured
> trade plans only. It never places live broker orders automatically.

For full role prompt definitions and templates, see
[references/agent-prompts.md](./references/agent-prompts.md).

## Pipeline Overview

```text
User Task / Watchlist
        │
        ▼
[1] Director Agent ───────► Market thesis + preliminary direction & levels
        │
        ├──────────────────────────────┐
        ▼                              ▼
[2a] Quant Agent              [2b] Sentiment Agent
(indicators, stats,           (news, social, institutional
 VaR, key levels,              0-1 score, themes,
 probability score)            contrarian signals)
        │                              │
        └──────────────┬───────────────┘
                       ▼
[3] Risk Manager Agent ───► Position sizing, max drawdown, risk score, VETO gate
                       │
                       ▼
[4] Execution Agent + Director Final Sign-off ──► Structured JSON order plan
```

## Execution Steps

### Step 0: Gather Inputs & Account Constraints
1. Identify target US ticker(s). If none are specified, inspect `watchlist.json`
   or recent scanner outputs in the workspace.
2. Confirm capital budget and risk constraints (for `futu-3k-quant`, default to
   the configured small-account capital, e.g. HK$3,000 / ~US$385, unless the
   user specifies another amount).
3. Fetch current/recent price, volume, technical context, and latest news/events
   before forming opinions. Never fabricate prices or metrics—mark missing data
   explicitly.

### Step 1: Director Agent (Thesis Generation)
Adopt the **Director Agent** role from [references/agent-prompts.md](./references/agent-prompts.md):
- Produce a concise market thesis (overall market position, trend, catalysts).
- Identify key technical and fundamental drivers.
- Propose directional bias (`LONG` / `SHORT` / `NO_TRADE`), timeframe, and
  preliminary entry, stop-loss, and take-profit zones.

### Step 2: Quant & Sentiment Agents (Run in Parallel When Possible)
When subagents are available, run **Quant** and **Sentiment** in parallel;
otherwise complete both sections sequentially with clear separation:

- **Quant Agent** — output numerical analysis:
  ```json
  {
    "ticker": "NVDA",
    "technical_score": 0.0,
    "volume_score": 0.0,
    "trend_strength": 0.0,
    "volatility": 0.0,
    "probability_score": 0.0,
    "key_levels": {
      "support": 0.0,
      "resistance": 0.0,
      "pivot": 0.0
    }
  }
  ```
  Include moving averages, RSI, Bollinger Bands, momentum/mean-reversion regime,
  and an estimate of downside tail risk (e.g. ATR-based or historical VaR).

- **Sentiment Agent** — output:
  - `overall_sentiment_score` (0.0 = extremely negative to 1.0 = extremely positive)
  - Breakdown across **News**, **Social**, and **Institutional/Analyst** sentiment
  - Key narratives, critical upcoming events (earnings, FOMC, guidance), trend
    direction (improving / deteriorating / stable), and any contrarian warning
    if sentiment is overcrowded.

### Step 3: Risk Manager Agent (Position Sizing & VETO Gate)
Adopt the **Risk Assessment Agent** role:
- Calculate recommended position size in **USD and share count** (supporting
  fractional shares only if the user's broker/account allows them; otherwise
  round down to whole shares and flag if 1 share exceeds max risk).
- Compute **stop-loss distance (%)**, **max dollar loss**, **max account
  drawdown (%)**, **risk-to-reward ratio (R:R)**, and estimated broker
  commission/platform fee drag on small accounts.
- Assess volatility, liquidity, event/gap risk (e.g. pre-market or earnings gap
  through stop-loss), and correlation with existing holdings.
- Assign an overall risk rating (`LOW` / `MEDIUM` / `HIGH` / `EXTREME`).
- **Hard VETO rule:** Recommend `REJECT` or `WATCH` (do not force a trade) if
  R:R < 1.5, stop-loss is undefined, imminent binary earnings risk breaks the
  max loss limit, or commission drag erodes expected edge.

### Step 4: Execution Agent & Final Director Sign-Off
Produce the final structured JSON trade plan plus a concise summary in the
user's language:

```json
{
  "ticker": "SYMBOL",
  "decision": "APPROVE | WATCH | REJECT",
  "direction": "LONG | SHORT | NONE",
  "order_type": "LIMIT | MARKET | STOP_LIMIT",
  "quantity": 0,
  "entry_price": 0.0,
  "stop_loss": 0.0,
  "take_profit": 0.0,
  "time_in_force": "DAY | GTC",
  "risk_reward_ratio": 0.0,
  "max_loss_usd": 0.0,
  "overall_risk_score": 0.0,
  "confidence": 0.0,
  "rationale": "One-paragraph synthesis of Director, Quant, Sentiment, and Risk views."
}
```

## Pairing With Other Skills
- Pair with `vibe-trading`, `yfinance`, `technical-basic`, or `edgar-sec-filings`
  when gathering market data or backtesting a thesis.
- Pair with `risk-analysis` or `trading-plan` for deeper portfolio-level review.
