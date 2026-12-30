"use client";

import { useRef, useState } from "react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import { DocWord } from "./DocWord";
import type { InEach } from "./InLanguage";
import s from "./docs.module.css";

function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { return; }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };
  return { copied, copy };
}

export function CopyCode({ text }: { text: string }) {
  const { copied, copy } = useCopy(text);
  return <button type="button" className={s.copy} onClick={copy}><span aria-live="polite"><DocWord text={copied ? "Copied" : "Copy"} /></span></button>;
}

/** Copies the page as plain text, so people can paste it into an AI chat, and links to its file. */
export function PageTools({ slug, sources }: { slug: string; sources: InEach<string> }) {
  const { lang } = useSiteLanguage();
  const shown = sources[lang] ? lang : "en";
  const { copied, copy } = useCopy(sources[shown] ?? sources.en);
  return <p>
    <a href={"https://github.com/Blanksite/solshield/edit/main/src/content/docs/" + shown + "/" + slug + ".md"} target="_blank" rel="noreferrer"><DocWord text="Found a mistake? Fix this page on GitHub" /></a>
    <button type="button" className={s.copyPage} onClick={copy}><span aria-live="polite"><DocWord text={copied ? "Page copied" : "Copy this page"} /></span></button>
  </p>;
}
