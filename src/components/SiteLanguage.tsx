"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, createElement, type ReactNode } from "react";
import Script from "next/script";
import { isSiteLanguage, type SiteLanguage } from "@/lib/site-language";
import styles from "./site-language.module.css";
import { localizePageTitle } from "@/lib/page-titles";

const preferenceKey = "solshield_site_language";
function readCookieLanguage(): SiteLanguage | null {
  try {
    const value = document.cookie.split("; ").find(item => item.startsWith(preferenceKey + "="))?.slice(preferenceKey.length + 1);
    return isSiteLanguage(value) ? value : null;
  } catch { return null; }
}

function rememberLanguage(lang: SiteLanguage) {
  try {
    if (window.localStorage.getItem(preferenceKey) !== lang) window.localStorage.setItem(preferenceKey, lang);
  } catch { /* A session can run without local storage. */ }
  try {
    if (readCookieLanguage() !== lang) {
      document.cookie = preferenceKey + "=" + lang + "; Path=/; SameSite=Lax; Max-Age=31536000" + (location.protocol === "https:" ? "; Secure" : "");
    }
  } catch { /* The tab still has its in-memory preference. */ }
}

const LanguageContext = createContext<{ lang: SiteLanguage; setLang: (lang: SiteLanguage) => void } | null>(null);

export function SiteLanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLanguage] = useState<SiteLanguage>("en");
  useEffect(() => {
    const applyStored = () => {
      let value: string | null = readCookieLanguage();
      if (!value) {
        try { value = window.localStorage.getItem(preferenceKey); } catch { /* Storage can be blocked. */ }
      }
      if (isSiteLanguage(value)) {
        rememberLanguage(value);
        setLanguage(value);
      }
    };
    const synchronize = (event: StorageEvent) => {
      if (event.key === preferenceKey && isSiteLanguage(event.newValue)) {
        rememberLanguage(event.newValue);
        setLanguage(event.newValue);
      } else if (event.key === preferenceKey || event.key === null) applyStored();
    };
    applyStored();
    window.addEventListener("storage", synchronize);
    window.addEventListener("pageshow", applyStored);
    window.addEventListener("focus", applyStored);
    return () => {
      window.removeEventListener("storage", synchronize);
      window.removeEventListener("pageshow", applyStored);
      window.removeEventListener("focus", applyStored);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    const updateTitle = () => {
      const current = document.title;
      const localized = localizePageTitle(current, lang);
      if (localized !== current) document.title = localized;
    };
    updateTitle();
    // App Router can stream the next route's title after the page content.
    const observer = new MutationObserver(updateTitle);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [lang]);
  const setLang = useCallback((next: SiteLanguage) => {
    if (!isSiteLanguage(next)) return;
    setLanguage(next);
    rememberLanguage(next);
  }, []);

  return <LanguageContext.Provider value={{ lang, setLang }}>{children}</LanguageContext.Provider>;
}

export function useOptionalSiteLanguage() {
  return useContext(LanguageContext);
}

export function useSiteLanguage() {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("SiteLanguageProvider is required");
  return value;
}

export function SiteUtilityFooter() {
  const { lang, setLang } = useSiteLanguage();
  const menu = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = menu.current;
    const select = (event: Event) => {
      const code = (event as CustomEvent<unknown>).detail;
      if (isSiteLanguage(code)) setLang(code);
    };
    element?.addEventListener("languagepick", select);
    return () => element?.removeEventListener("languagepick", select);
  }, [setLang]);
  return <footer className={styles.footer}>
    <a href="/" className={styles.brand}><img src="/logo.png" width="24" height="24" alt="" />SolShield</a>
    {createElement("solshield-language-menu", { ref: menu, value: lang })}
    <Script src="/language-menu.js" strategy="afterInteractive" />
  </footer>;
}

export function Translated(copy: Record<SiteLanguage, string>) {
  return copy[useSiteLanguage().lang];
}
