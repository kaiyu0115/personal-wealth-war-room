#!/usr/bin/env node
/**
 * Personal Wealth War Room — Desktop Agent CLI (for Antigravity / Claude Code)
 * Usage:
 *   npm run war-room:context                -> prints deterministic portfolio & quant JSON
 *   npm run war-room:save-brief -- --file brief.md  -> persists agent-verified brief into War Room UI
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";

const BASE_URL = process.env.WAR_ROOM_URL || "http://localhost:3000";
const LOCAL_DB_PATH = path.join(process.cwd(), "data", "local_db.json");

async function cmdContext() {
  try {
    const res = await fetch(`${BASE_URL}/api/portfolio`, { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      const output = {
        source: "LIVE_SERVER",
        fetched_at: new Date().toISOString(),
        mode: json.mode,
        quote_meta: json.quoteMeta,
        macro: json.macro,
        accounts: json.accounts,
        summary: {
          total_equity_twd: json.summary.total_equity_twd,
          total_stock_value_twd: json.summary.total_stock_value_twd,
          total_cash_twd: json.summary.total_cash_twd,
          today_pnl_twd: json.summary.today_pnl_twd,
          today_pnl_pct: json.summary.today_pnl_pct,
          unrealized_pnl_twd: json.summary.unrealized_pnl_twd,
          unrealized_pnl_pct: json.summary.unrealized_pnl_pct,
          total_realized_pnl_twd: json.summary.total_realized_pnl_twd,
          total_dividends_twd: json.summary.total_dividends_twd,
          invested_ratio_pct: json.summary.invested_ratio_pct,
          cash_ratio_pct: json.summary.cash_ratio_pct,
          usd_twd_rate: json.summary.usd_twd_rate,
        },
        positions: json.summary.positions,
        pending_transactions: json.pendingTransactions,
        daily_snapshots_count: json.dailySnapshots?.length ?? 0,
      };
      console.log(JSON.stringify(output, null, 2));
      return;
    }
  } catch {
    // Fallback to direct local_db.json read if dev server is not running
  }

  if (fs.existsSync(LOCAL_DB_PATH)) {
    const raw = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, "utf-8"));
    console.log(
      JSON.stringify(
        {
          source: "LOCAL_DB_FILE_FALLBACK",
          note: "Dev server not reachable on localhost:3000; returning raw local_db.json",
          ...raw,
        },
        null,
        2
      )
    );
    return;
  }

  console.error("Error: Could not connect to War Room server or find data/local_db.json.");
  process.exit(1);
}

async function cmdSaveBrief(args) {
  let content = "";
  let accountId = "ALL";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--file" && args[i + 1]) {
      content = fs.readFileSync(args[i + 1], "utf-8").trim();
      i++;
    } else if (args[i] === "--text" && args[i + 1]) {
      content = args[i + 1].trim();
      i++;
    } else if (args[i] === "--account" && args[i + 1]) {
      accountId = args[i + 1];
      i++;
    }
  }

  if (!content) {
    console.error("Usage: node scripts/war_room_cli.mjs save-brief --file <path> | --text <brief>");
    process.exit(1);
  }

  try {
    const res = await fetch(`${BASE_URL}/api/brief`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, accountId }),
    });
    if (res.ok) {
      const json = await res.json();
      console.log(`[ok] Saved AGENT_SKILL brief via API (id=${json.record?.id}).`);
      return;
    }
  } catch {
    // Fallback to direct local_db.json write
  }

  if (fs.existsSync(LOCAL_DB_PATH)) {
    const db = JSON.parse(fs.readFileSync(LOCAL_DB_PATH, "utf-8"));
    const record = {
      id: `brief-${crypto.randomUUID().slice(0, 8)}`,
      content,
      source: "AGENT_SKILL",
      account_id: accountId,
      created_at: new Date().toISOString(),
    };
    db.ai_briefs = [record, ...(db.ai_briefs || [])].slice(0, 20);
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(db, null, 2), "utf-8");
    console.log(`[ok] Saved AGENT_SKILL brief directly to data/local_db.json (id=${record.id}).`);
    return;
  }

  console.error("Error: Could not persist brief.");
  process.exit(1);
}

const [subcmd, ...rest] = process.argv.slice(2);
if (subcmd === "context") {
  cmdContext();
} else if (subcmd === "save-brief") {
  cmdSaveBrief(rest);
} else {
  console.error("Unknown command. Use: context | save-brief");
  process.exit(1);
}
