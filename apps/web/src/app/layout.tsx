import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Tollbooth — AI Crawler Paywall & HTTP 402 Control Plane",
  description:
    "Detect AI bots, monitor Shadow Mode revenue leakage, and monetize agent traffic with HTTP 402 + Clean Markdown.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
