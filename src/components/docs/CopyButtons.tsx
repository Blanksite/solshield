"use client";

import { useRef, useState } from "react";
import { DocWord } from "./DocWord";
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

/** Copies the page as plain text, so people can paste it into an AI chat. */
export function CopyPage({ text }: { text: string }) {
  const { copied, copy } = useCopy(text);
  return <button type="button" className={s.copyPage} onClick={copy}><span aria-live="polite"><DocWord text={copied ? "Page copied" : "Copy this page"} /></span></button>;
}
