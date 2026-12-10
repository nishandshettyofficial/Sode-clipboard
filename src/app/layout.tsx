import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const GA_MEASUREMENT_ID =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "G-4NH4W0MC4K";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://www.sitenet.in"),
  applicationName: "Clipzo",
  title: "Clipzo — Your clipboard, across devices",
  description:
    "Transfer text, images, files, and folders between devices in seconds using a six-digit retrieval code. No sign-up required.",
  openGraph: {
    type: "website",
    url: "https://www.sitenet.in",
    siteName: "Clipzo",
    title: "Clipzo — Your clipboard, across devices",
    description:
      "Transfer text, images, files, and folders between devices in seconds using a six-digit retrieval code.",
  },
  twitter: {
    card: "summary",
    title: "Clipzo — Your clipboard, across devices",
    description:
      "Transfer text, images, files, and folders between devices in seconds using a six-digit retrieval code.",
  },
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Clipzo",
  alternateName: "sitenet.in",
  url: "https://www.sitenet.in",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased scroll-smooth`}
    >
      <body className="min-h-full flex flex-col bg-[#F7F8FA] text-[#0B162C] dark:bg-black dark:text-neutral-100 font-sans selection:bg-[#0B162C] selection:text-white dark:selection:bg-neutral-200 dark:selection:text-black">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
        {children}
        <Analytics />
        <Script
          id="ga4-gtag-src"
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
        <Script id="ga4-gtag-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_MEASUREMENT_ID}');`}
        </Script>
      </body>
    </html>
  );
}
