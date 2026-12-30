"use client";

import { useEffect, type ReactNode } from "react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import type { SiteLanguage } from "@/lib/site-language";

export type InEach<T> = Partial<Record<SiteLanguage, T>> & { en: T };

const tabTitle = (title: string) => title + " | SolShield Docs";

/** Shows the page and its tab title in the visitor's language, or in English when that translation is missing. */
export default function InLanguage({ copies, titles }: { copies: InEach<ReactNode>; titles: InEach<string> }) {
  const { lang } = useSiteLanguage();
  const shown = copies[lang] ? lang : "en";
  useEffect(() => {
    const own = Object.values(titles).map(tabTitle), wanted = tabTitle(titles[shown] ?? titles.en);
    const update = () => { if (document.title !== wanted && own.includes(document.title)) document.title = wanted; };
    update();
    // The English title can arrive after the page itself.
    const observer = new MutationObserver(update);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [shown, titles]);
  return <div lang={shown} key={shown}>{copies[shown]}</div>;
}
