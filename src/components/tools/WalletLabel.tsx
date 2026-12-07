"use client";

import { SourceText } from "@/components/SourceText";
import type { SiteLanguage } from "@/lib/site-language";
import { useOptionalSiteLanguage } from "@/components/SiteLanguage";
import { translateWalletDisplay } from "@/lib/wallet-display-language";

export function useWalletLabel() {
  const lang = useOptionalSiteLanguage()?.lang ?? "en";
  return (value: string) => translateWalletDisplay(value, lang) ?? value;
}

export function WalletLabel({ value, source = false, sourceLang = "en" }: { value?: string | null; source?: boolean; sourceLang?: SiteLanguage }) {
  const lang = useOptionalSiteLanguage()?.lang ?? "en";
  if (!value) return null;
  if (sourceLang === lang) return <>{value}</>;
  const translated = translateWalletDisplay(value, lang);
  if (lang !== "en" && translated !== undefined) return <>{translated}</>;
  return source ? <SourceText text={value} sourceLang={sourceLang} /> : <>{value}</>;
}

export function WalletUtcTime({ when }: { when: string | number | null }) {
  const lang = useOptionalSiteLanguage()?.lang ?? "en";
  if (when === null) return <WalletLabel value="Block time unavailable" />;
  const date = new Date(typeof when === "number" ? when * 1000 : when);
  return <>{new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    second: "2-digit", hourCycle: "h23", timeZone: "UTC",
  }).format(date)} UTC</>;
}


export function WalletNumber({ value }: { value: number }) {
  const lang = useOptionalSiteLanguage()?.lang ?? "en";
  return <>{value.toLocaleString(lang)}</>;
}
