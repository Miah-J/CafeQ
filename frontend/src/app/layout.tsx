import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const funnel = localFont({
  src: "../fonts/FunnelDisplay.woff2",
  weight: "300 800",
  variable: "--font-funnel",
});

export const metadata: Metadata = {
  title: { default: "CafeQ: order at 11:50, eat at 12:40", template: "CafeQ: %s" },
  description:
    "Order your campus lunch ahead, pay from your phone and collect it without queueing.",
};

export const viewport: Viewport = { themeColor: "#bfe0ff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={funnel.variable} data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
