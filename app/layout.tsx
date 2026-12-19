import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "RiskRadar",
  description: "Check if a message, job offer, link or payment request looks like a scam.",
};

const NAV = [
  { href: "/", label: "Check a message" },
  { href: "/merchant", label: "Check a CSV" },
  { href: "/dashboard", label: "Dashboard" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="border-b border-slate-200 bg-white">
          <nav className="mx-auto flex max-w-3xl items-center gap-6 px-4 py-3">
            <Link href="/" className="text-lg font-semibold">
              Risk<span className="text-indigo-600">Radar</span>
            </Link>
            <div className="flex gap-4 text-sm text-slate-600">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="hover:text-slate-900">
                  {n.label}
                </Link>
              ))}
            </div>
          </nav>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-8">{children}</main>
        <footer className="mx-auto max-w-3xl px-4 pb-8 text-xs text-slate-500">
          RiskRadar gives a second opinion, not a guarantee: it can miss scams, and it is not financial or legal advice. Demo data is synthetic. Messages are checked in memory and not stored; CSV files are read in your browser and never uploaded.
        </footer>
      </body>
    </html>
  );
}
