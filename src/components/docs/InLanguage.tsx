"use client";

import type { ReactNode } from "react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import type { SiteLanguage } from "@/lib/site-language";

/** Shows the page in the visitor's language, or in English until that translation exists. */
export default function InLanguage({ copies }: { copies: Partial<Record<SiteLanguage, ReactNode>> & { en: ReactNode } }) {
  const { lang } = useSiteLanguage();
  const shown = copies[lang] ? lang : "en";
  return <div lang={shown} key={shown}>{copies[shown]}</div>;
}
