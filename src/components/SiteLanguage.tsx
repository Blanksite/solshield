"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { isSiteLanguage, languageNames, type SiteLanguage } from "@/lib/site-language";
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

const selectLabels = { en: "Language", id: "Bahasa", nl: "Taal", fr: "Langue" };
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

const languages = Object.keys(languageNames) as SiteLanguage[];

function Flag({ code }: { code: SiteLanguage }) {
  return <svg aria-hidden="true" className={styles.flag} viewBox="0 0 24 16">
    <use href={"/language-flags.svg#" + code} />
  </svg>;
}

export function LanguageSelect({ className = "", above = false }: { className?: string; above?: boolean }) {
  const { lang, setLang } = useSiteLanguage();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<(HTMLButtonElement | null)[]>([]);
  const current = languages.indexOf(lang);
  useEffect(() => {
    if (!open) return;
    options.current[current]?.focus({ preventScroll: true });
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, current]);

  function closeMenu() {
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = languages.length - 1;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(); return; }
    const firstLetter = event.key.length === 1 && /^[a-z]$/i.test(event.key)
      ? languages.findIndex(code => languageNames[code][0].toLowerCase() === event.key.toLowerCase()) : -1;
    const position = event.key === "ArrowDown" ? (index + 1) % languages.length :
      event.key === "ArrowUp" ? (index + last) % languages.length :
      event.key === "Home" ? 0 : event.key === "End" ? last : firstLetter;
    if (position >= 0) { event.preventDefault(); options.current[position]?.focus(); }
  }
  return <div ref={root} className={`${styles.root} ${className}`} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button type="button" ref={trigger} className={styles.trigger} aria-label={`${selectLabels[lang]} · ${languageNames[lang]}`}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}
      onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); } }}>
      <Flag code={lang} /><span>{lang.toUpperCase()}</span><ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <div id={menuId} role="menu" aria-label={selectLabels[lang]} className={styles.menu} data-above={above || undefined}>
      {languages.map((code, i) => <button type="button" key={code} role="menuitemradio" aria-checked={code === lang}
        className={styles.option} tabIndex={-1} ref={node => { options.current[i] = node; }} onKeyDown={event => navigate(event, i)}
        onClick={() => { setLang(code); closeMenu(); }}>
        <Flag code={code} /><span lang={code}>{languageNames[code]}</span>
        {code === lang && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>;
}

export function Translated(copy: Record<SiteLanguage, string>) {
  return copy[useSiteLanguage().lang];
}
