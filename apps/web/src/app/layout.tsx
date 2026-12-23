import type { Metadata, Viewport } from "next";
import { Lexend } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const lexend = Lexend({ subsets: ["latin"], variable: "--font-lexend", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Oncare HRMS", template: "%s · Oncare" },
  description: "Oncare Cancer Care Centre: people operations in one place.",
  robots: { index: false, follow: false },
  icons: { icon: "/brand/favicon.png" },
};

export const viewport: Viewport = { themeColor: "#7126D9", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={lexend.variable}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
