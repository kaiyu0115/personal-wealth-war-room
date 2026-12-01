# 雲端零成本部署完整流程（$0 Serverless Architecture）

本專案支援「**地端零設定模式（Local Mode）**」與「**雲端正式模式（Supabase + Vercel + GitHub Actions）**」。
當你在地端驗證完畢後，依以下 5 個步驟即可在約 15 分鐘內完成全自動雲端上線。

---

## Step 1：建立 Supabase 專案與執行 SQL Migration

1. 前往 [Supabase Dashboard](https://supabase.com/dashboard) 建立新專案（選擇 `Northeast Asia (Tokyo)` 或 `Southeast Asia (Singapore)` 區域，免費方案 $0）。
2. 進入左側 **SQL Editor** → 點選 **New query**。
3. 完整複製整合版安裝腳本 [`supabase/full_setup.sql`](../supabase/full_setup.sql) 的內容貼上並點擊 **Run**（已整合 `001` 與 `002` 所有資料管線欄位，支援重複執行）。
   - 此腳本會自動建立 `accounts`、`asset_metadata`、`transactions`、`holdings_summary`、`quote_cache`（含盤前盤後報價欄位）、`cash_flows`（外部出入金現金流）、`daily_snapshots`、`ai_briefs` 八張表與嚴格的 **Row Level Security (RLS)** 策略。
4. 前往 **Project Settings → API**，記下三個值：
   - `Project URL` → 對應 `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → 對應 `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role secret key` → 對應 `SUPABASE_SERVICE_ROLE_KEY`（**僅供後端與 GitHub Actions 使用，切勿暴露至前端**）

---

## Step 2：設定 Google OAuth 單一使用者白名單

1. 前往 [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials)：
   - 建立 **OAuth 2.0 Client ID**（類型選 Web application）。
   - **Authorized redirect URIs** 加入 Supabase 的 Callback URL：
     `https://<你的-supabase-project-ref>.supabase.co/auth/v1/callback`
   - 記下 `Client ID` 與 `Client Secret`。
2. 回到 Supabase Dashboard → **Authentication → Providers → Google**：
   - 啟用 Google Provider，填入剛剛的 `Client ID` 與 `Client Secret`。
3. 進入 Supabase → **Authentication → URL Configuration**：
   - `Site URL` 填入你的 Vercel 網址（例如 `https://your-war-room.vercel.app`）。
   - `Redirect URLs` 加入：
     - `http://localhost:3000/auth/callback`
     - `https://your-war-room.vercel.app/auth/callback`
4. 在環境變數設定 `ALLOWED_EMAIL=你的Google信箱@gmail.com`，[`src/middleware.ts`](../src/middleware.ts) 會於伺服器端雙重驗證白名單，非本人帳號直接攔截。

---

## Step 3：取得 Gemini API Key

1. 前往 [Google AI Studio](https://aistudio.google.com/apikey) 點擊 **Create API Key**。
2. 記下金鑰填入 `GEMINI_API_KEY`（預設模型 `gemini-2.5-flash`，同時負責截圖 OCR、自然語言記帳與 300 字戰情簡報）。

---

## Step 4：部署至 Vercel（PWA 手機一鍵安裝）

1. 將 `stock-agent` 推送至你的 GitHub 私有（Private）或公開 Repository。
2. 前往 [Vercel Dashboard](https://vercel.com/new) → Import 該 GitHub Repo（Framework 自動偵測為 Next.js，Root Directory 維持預設）。
3. 在 **Environment Variables** 填入：
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `ALLOWED_EMAIL`
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL=gemini-2.5-flash`
4. 點擊 **Deploy**。
5. 部署完成後，在手機 Safari（iOS）或 Chrome（Android）開啟網址 → **「加入主畫面」**，即可獲得原生全螢幕暗黑 PWA 看盤體驗。

---

## Step 5：啟用 GitHub Actions 每日盤後排程（兼作 Supabase 保活）

1. 進入你的 GitHub Repo → **Settings → Secrets and variables → Actions → New repository secret**。
2. 新增兩組 Secret：
   - `SUPABASE_URL`（同 `NEXT_PUBLIC_SUPABASE_URL`）
   - `SUPABASE_SERVICE_ROLE_KEY`
3. 排程檔 [`.github/workflows/daily_sync.yml`](../.github/workflows/daily_sync.yml) 會在每個交易日台灣時間 **14:30** 與 **06:00** 自動執行：
   - 寫入 `daily_snapshots`（用於淨值 vs. TWII / S&P 500 績效圖）。
   - 偵測持倉除息事件並建立 `PENDING_CONFIRM` 草稿。
   - 每日固定存取資料庫，確保 Supabase Free Tier 永不因 7 天閒置而休眠。
4. 你也可以在 GitHub Actions 頁面手動點選 **Run workflow** 立即測試一次。
