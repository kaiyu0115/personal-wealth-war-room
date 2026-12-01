"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck, TrendingUp } from "lucide-react";
import { createSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";

const ERROR_MESSAGES: Record<string, string> = {
  unauthorized_email: "此 Google 帳號不在個人白名單內，已自動登出。請改用授權的個人信箱登入。",
  auth_failed: "Google 驗證交換失敗，請重試登入。",
  access_denied: "已取消 Google 授權登入。",
};

function LoginCard() {
  const searchParams = useSearchParams();
  const queryError = searchParams.get("error");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    queryError ? ERROR_MESSAGES[queryError] || `登入驗證失敗 (${queryError})` : null
  );

  async function handleGoogleLogin() {
    if (!isSupabaseConfigured()) {
      setError("尚未設定 Supabase 環境變數，請直接返回首頁使用本地模式。");
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const supabase = createSupabaseBrowserClient();
      const { error: authErr } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (authErr) throw authErr;
    } catch (err) {
      setError(err instanceof Error ? err.message : "登入失敗");
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#111827] p-6 shadow-2xl">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
          <TrendingUp className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold tracking-tight text-white">
            Personal Wealth War Room
          </h1>
          <p className="text-xs text-slate-400">單一使用者白名單保護</p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      <button
        onClick={handleGoogleLogin}
        disabled={loading}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-200 disabled:opacity-60"
      >
        <ShieldCheck className="h-4 w-4 text-sky-600" />
        {loading ? "跳轉 Google 驗證中..." : "使用 Google 帳號登入"}
      </button>
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#090d16] px-5">
      <Suspense
        fallback={
          <div className="text-xs text-slate-400">載入登入介面中...</div>
        }
      >
        <LoginCard />
      </Suspense>
    </main>
  );
}
