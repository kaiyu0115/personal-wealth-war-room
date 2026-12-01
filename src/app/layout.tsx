import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Personal Wealth War Room | 個人投資戰情室",
  description: "台股、美股雙市場個人投資配置儀表板與 AI 戰情室",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "WarRoom",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#090d16",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant" className="dark">
      <body className="min-h-screen bg-[#090d16] text-slate-100 selection:bg-sky-500/30">
        {children}
      </body>
    </html>
  );
}
