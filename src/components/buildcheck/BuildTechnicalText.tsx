"use client";

import { useOptionalSiteLanguage } from "@/components/SiteLanguage";
import { SourceText } from "@/components/SourceText";
import { buildTechnicalText } from "@/lib/buildcheck/technical-copy";
import type { SiteLanguage } from "@/lib/site-language";

const localeNames = { en: "en-US", id: "id-ID", nl: "nl-NL", fr: "fr-FR" } as const;

function forLanguage(lang: SiteLanguage) {
  return {
    lang,
    locale: localeNames[lang],
    bt: (text?: string | null) => text == null ? "" : buildTechnicalText(lang, text),
  };
}

const localizers = { en: forLanguage("en"), id: forLanguage("id"), nl: forLanguage("nl"), fr: forLanguage("fr") };

export function useBuildText() {
  return localizers[useOptionalSiteLanguage()?.lang ?? "en"];
}

export function BuildLabel({ text }: { text?: string | number | null }) {
  const { bt } = useBuildText();
  return typeof text === "number" ? text : bt(text);
}

/** BuildCheck stores canonical report prose in English. Keep the archived record intact. */
export function BuildEvidence({ text }: { text?: string | null }) {
  const lang = useOptionalSiteLanguage()?.lang ?? "en";
  if (!text || lang === "en") return text ?? null;
  const translated = buildTechnicalText(lang, text);
  return translated === text ? <SourceText text={text} sourceLang="en" /> : translated;
}

export function BuildTime({ value }: { value: string }) {
  const { locale } = useBuildText();
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(value));
}

export function BuildNumber({ value, style = "amount", signed = false }: {
  value?: number | null; style?: "amount" | "percent" | "points"; signed?: boolean;
}) {
  const { locale, bt } = useBuildText();
  if (value == null || !Number.isFinite(value)) return bt("Unavailable");
  const percentage = style === "percent";
  const number = new Intl.NumberFormat(locale, {
    style: percentage ? "percent" : "decimal",
    minimumFractionDigits: style === "amount" ? 0 : 2,
    maximumFractionDigits: style === "amount" ? 9 : 2,
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(percentage ? value / 100 : value);
  return style === "points" ? number + " " + bt("percentage points") : number;
}
