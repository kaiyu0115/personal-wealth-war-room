---
name: wealth-war-room
description: >-
  Personal Wealth War Room Wall Street research & portfolio briefing skill for Claude Code.
  Use when asked to analyze the user's TW/US portfolio, run a daily war room brief,
  verify live market catalysts, or audit risk & position sizing.
---

# Personal Wealth War Room — Institutional Brief & Verification SOP

Follow the exact same 4-step institutional workflow defined in `.agents/skills/wealth-war-room/SKILL.md`:

1. **Pull Deterministic Context**: Run `npm run war-room:context` to read exact positions, accounts, cash, macro indicators, and alerts. Never invent prices or P&L.
2. **Verify Live Catalysts**: Use WebSearch / WebFetch to verify real-time news, earnings dates, and macro drivers for every stop-loss breach, target breakout, `>=3%` mover, and top-3 holding.
3. **Synthesize Structured Brief (Traditional Chinese)**: Cover 【總經與匯兌歸因】, 【停損/目標價紅燈與新聞查證】, 【風險結構與配置檢核】(HHI, 2330+TSM overlap, Cash Ratio, ADR Premium), and 【具體操作檢核清單】.
4. **Push to War Room UI**: Run `npm run war-room:save-brief -- --file <temp-brief.md>` so the verified brief appears immediately inside the web & mobile PWA dashboard.
