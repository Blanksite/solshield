import type { Metadata } from "next";
import EntryNotice from "@/components/EntryNotice";
import { SiteLanguageProvider, SiteUtilityFooter } from "@/components/SiteLanguage";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://sol-shield.xyz"),
  title: "SolShield: know before you sign",
  description:
    "Safety for everyone who holds crypto: check a project before you buy, a request before you sign, and your wallet while you hold. Open source, built in Venice.",
  alternates: {
    canonical: "./",
  },
  icons: {
    icon: "/logo.png?v=2",
    shortcut: "/logo.png?v=2",
    apple: "/logo.png?v=2",
  },
  openGraph: {
    title: "SolShield: know before you sign",
    description:
      "Check a project before you buy, a request before you sign, and your wallet while you hold.",
    url: "./",
    siteName: "SolShield Protocol",
    images: [
      {
        url: "/og-image.jpg?v=3",
        width: 1200,
        height: 630,
        alt: "SolShield. Know before you sign. Built in Venice.",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    creator: "@usesolshield",
    title: "SolShield: know before you sign",
    description:
      "Check a project before you buy, a request before you sign, and your wallet while you hold.",
    images: ["/og-image.jpg?v=3"],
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
        <script src="/visitor-count.js" defer />
      </head>
      <body className="font-sans antialiased selection:bg-[#2934FF] selection:text-white">
        <SiteLanguageProvider>
          <EntryNotice />
          {children}
          <SiteUtilityFooter />
        </SiteLanguageProvider>
      </body>
    </html>
  );
}
