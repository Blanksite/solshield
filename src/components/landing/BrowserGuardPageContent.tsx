"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSiteLanguage } from "@/components/SiteLanguage";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import ArchitecturalProofStrip from "./ArchitecturalProofStrip";
import { landingCopy } from "./landing-copy";

export default function BrowserGuardPageContent() {
  const { lang } = useSiteLanguage();
  const [darkMode, setDarkMode] = useState(true);

  useEffect(() => {
    const root = document.documentElement;
    const syncTheme = () => setDarkMode(root.classList.contains("dark"));
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    syncTheme();
    return () => observer.disconnect();
  }, []);

  return (
    <div className="hexacore-canvas min-h-[calc(100vh-4rem)]">
      <header className="hexacore-hairline-b">
        <nav className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-5 sm:px-8 xl:px-12">
          <Link href="/" className="inline-flex items-center gap-2 font-semibold">
            <img src="/logo.jpg" alt="" width={32} height={32} className="rounded-lg" />
            SolShield
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/tools" className="text-sm hover:underline">{landingCopy[lang].suite}</Link>
            <ThemeToggleButton />
          </div>
        </nav>
      </header>
      <ArchitecturalProofStrip lang={lang} darkMode={darkMode} standalone />
    </div>
  );
}
