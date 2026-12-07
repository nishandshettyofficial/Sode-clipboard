import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Sode-clipboard — Your clipboard, across devices",
  description:
    "Transfer text, images, and files between devices in seconds using a six-digit retrieval code. No sign-up required.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased scroll-smooth`}
    >
      <body className="min-h-full flex flex-col bg-[#F7F8FA] text-[#0B162C] dark:bg-black dark:text-neutral-100 font-sans selection:bg-[#0B162C] selection:text-white dark:selection:bg-neutral-200 dark:selection:text-black">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
