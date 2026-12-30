"use client";

import { useSiteLanguage } from "@/components/SiteLanguage";
import { docWord } from "@/lib/docs/words";

export function DocWord({ text }: { text: string }) {
  return <>{docWord(useSiteLanguage().lang, text)}</>;
}
