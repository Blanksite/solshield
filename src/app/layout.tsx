import type { Metadata } from "next";
import Script from "next/script";
import EntryNotice from "@/components/EntryNotice";
import { SiteLanguageProvider } from "@/components/SiteLanguage";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://sol-shield.xyz"),
  title: "SolShield® — BuildCheck Forensics, Pre-Sign Tx Firewall & Venice AI Guard",
  description:
    "Open-source forensic BuildCheck V2 audits, non-custodial pre-sign Solana transaction firewall, Blinks inspector, Dev Lineage, and MCP agent guard powered by zero-retention Venice AI.",
  alternates: {
    canonical: "./",
  },
  icons: {
    icon: "/logo.png?v=2",
    shortcut: "/logo.png?v=2",
    apple: "/logo.png?v=2",
  },
  openGraph: {
    title: "SolShield® — BuildCheck Forensics & Non-Custodial Tx Firewall",
    description:
      "Forensic BuildCheck V2 audits, pre-sign bytecode firewall, Solana Blinks inspector, Dev Lineage & MCP agent guard powered by zero-retention Venice AI.",
    url: "./",
    siteName: "SolShield Protocol",
    images: [
      {
        url: "/og-image.jpg?v=2",
        width: 1200,
        height: 630,
        alt: "SolShield® — Built in Venice Forensic BuildCheck & Transaction Firewall",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    creator: "@usesolshield",
    title: "SolShield® — BuildCheck Forensics & Non-Custodial Tx Firewall",
    description:
      "Open-source BuildCheck V2 audits, pre-sign Solana tx firewall, Blinks inspector & MCP agent guard powered by zero-retention Venice AI.",
    images: ["/og-image.jpg?v=2"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('solshield_theme_v3');if(t==='light'){document.documentElement.classList.remove('dark');document.documentElement.dataset.theme='light';}else{document.documentElement.classList.add('dark');document.documentElement.dataset.theme='dark';}}catch(e){}})();`,
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans antialiased selection:bg-[#2934FF] selection:text-white">
        <SiteLanguageProvider>
          <div className="app-return-bar" data-return-bar hidden>
            <a data-return-to-landing href="/"><span aria-hidden="true">←</span> <span>Back to landing</span></a>
          </div>
          <Script src="/return-to-landing.js" strategy="afterInteractive" />
          <EntryNotice />
          {children}
        </SiteLanguageProvider>
      </body>
    </html>
  );
}
