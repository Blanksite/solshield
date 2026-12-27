"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Share2, X } from "lucide-react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import { shareContent } from "@/lib/terminal-share";
import type { Line, TerminalFacts } from "@/lib/wallet-terminal";
import { readouts } from "./readouts";
import { drawCard } from "./share-card";
import s from "./terminal.module.css";

const NAME = "solshield-check.png";

/** Turns a result into a picture. It is drawn in the browser, so nothing is uploaded and there is no page to find. */
export default function ShareResult({ facts, tokenAddress, example, say }: { facts: TerminalFacts; tokenAddress?: string; example?: boolean; say: (line: Line) => string }) {
  const { lang } = useSiteLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | "busy" | "failed" | null>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const url = typeof picture === "object" ? picture?.url : undefined;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const content = shareContent(facts, tokenAddress);
  if (!content) return null;

  async function open() {
    if (!content || !dialog.current) return;
    dialog.current.showModal();
    dialog.current.focus();
    setCopied(null);
    setPicture("busy");
    try {
      const date = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { day: "numeric", month: "short", year: "numeric" }).format(new Date());
      const blob = await drawCard({
        level: content.level, subject: example ? say(["Example, not a real wallet"]) : say(content.subject), address: content.address, title: say(content.title),
        // The age of a link is only a number without its context, and its points already say when that matters.
        numbers: facts.kind === "link" ? [] : readouts(facts).map(({ value, label }) => ({ value, label: say(label) })), points: content.points.map(say),
        early: say(["Early version"]), date, invite: say(["Check yours: {0}", "sol-shield.xyz/terminal"]),
      }, dialog.current);
      setPicture({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setPicture("failed");
    }
  }

  const ready = typeof picture === "object" ? picture : null;
  const file = ready && new File([ready.blob], NAME, { type: "image/png" });
  // Phones open their own share menu. Computers mostly don't, and there copying is quicker.
  const canShare = !!file && matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [file] });
  const canCopy = !!ready && typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;

  async function copy() {
    if (!ready) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": ready.blob })]);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return <>
    <button type="button" className={s.share} onClick={() => void open()}><Share2 size={19} aria-hidden="true" /> {say(["Share result"])}</button>
    <dialog ref={dialog} tabIndex={-1} className={s.sheet} aria-label={say(["Share result"])} onClose={() => setPicture(null)} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div>
        <button type="button" className={s.close} onClick={() => dialog.current?.close()} aria-label={say(["Close"])}><X size={24} aria-hidden="true" /></button>
        <div className={s.preview}>{ready ? <img src={ready.url} alt={say(content.title)} width="1200" height="1200" /> : <p role="status">{say([picture === "failed" ? "We couldn’t make the picture. Close this and try again." : "Making your picture…"])}</p>}</div>
        <p className={s.actions}>
          {canShare && <button type="button" onClick={() => void navigator.share({ files: [file] }).catch(() => { /* Closing the menu is not an error. */ })}><Share2 size={20} aria-hidden="true" /> {say(["Send it"])}</button>}
          {canCopy && !canShare && <button type="button" onClick={() => void copy()}>{copied === "yes" ? <Check size={20} aria-hidden="true" /> : <Copy size={20} aria-hidden="true" />} {say([copied === "yes" ? "Copied" : "Copy picture"])}</button>}
          {ready && <a href={ready.url} download={NAME}><Download size={20} aria-hidden="true" /> {say(["Save picture"])}</a>}
        </p>
        <p className={s.sheetNote} role="status">{say([copied === "yes" ? "Now paste it in a chat or a post." : copied === "no" ? "Your browser didn’t allow copying. Save the picture instead."
          : facts.kind === "wallet" || facts.kind === "transaction" ? "The wallet address isn’t in the picture. We don’t store it." : facts.kind === "image" ? "Your screenshot isn’t in the picture. We don’t store it." : "The picture is made on your device. We don’t store it."])}</p>
      </div>
    </dialog>
  </>;
}
