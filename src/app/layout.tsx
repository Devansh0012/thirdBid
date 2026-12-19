import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "ThirdBid", description: "Fair, private quotations against buyer policy" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
