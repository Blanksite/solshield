"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useSiteLanguage } from "@/components/SiteLanguage";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { docIcons } from "@/lib/docs/icons";
import { docGroups, docHref, docPages } from "@/lib/docs/nav";
import { findInDocs, type SearchPart } from "@/lib/docs/search";
import { docWord } from "@/lib/docs/words";
import { DocWord } from "./DocWord";
import s from "./docs.module.css";

function DocMenu({ current, onPick }: { current: string; onPick?: () => void }) {
  return <nav className={s.menu} aria-label="Docs">{docGroups.map(group => <section key={group.title}>
    <h2><DocWord text={group.title} /></h2>
    <ul>{group.pages.map(page => <li key={page.slug}>
      <Link href={docHref(page.slug)} aria-current={docHref(page.slug) === current ? "page" : undefined} onClick={onPick}><DocWord text={page.title} /></Link>
    </li>)}</ul>
  </section>)}</nav>;
}

function Search({ onClose }: { onClose: () => void }) {
  const { lang } = useSiteLanguage();
  const router = useRouter();
  const [index, setIndex] = useState<SearchPart[] | null>(null);
  const [words, setWords] = useState("");
  const [at, setAt] = useState(0);
  useEffect(() => {
    let open = true;
    fetch("/docs-search/" + lang + ".json").then(reply => reply.ok ? reply.json() : null).then(parts => { if (open && Array.isArray(parts)) setIndex(parts); }).catch(() => undefined);
    return () => { open = false; };
  }, [lang]);
  const found = useMemo(() => index && words.trim() ? findInDocs(index, words) : [], [index, words]);
  const shown = words.trim() ? found.map(part => ({ slug: part.slug, href: docHref(part.slug) + (part.id ? "#" + part.id : ""), title: part.heading, about: part.snippet, page: part.id ? part.page : "" }))
    : docPages.map(page => ({ slug: page.slug, href: docHref(page.slug), title: docWord(lang, page.title), about: docWord(lang, page.about), page: "" }));
  const steer = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = shown.length ? (at + (event.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length : 0;
      setAt(next);
      document.getElementById("docs-hit-" + next)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && shown[at]) { event.preventDefault(); onClose(); router.push(shown[at].href); }
  };
  return <>
    <div className={s.searchTop}>
      <input autoFocus type="search" role="combobox" aria-expanded="true" aria-controls="docs-hits" aria-activedescendant={shown.length ? "docs-hit-" + at : undefined}
        aria-label={docWord(lang, "Search the docs")} placeholder={docWord(lang, "Search the docs")} value={words} autoComplete="off" spellCheck={false}
        onChange={event => { setWords(event.target.value); setAt(0); }} onKeyDown={steer} />
      <button type="button" onClick={onClose}><DocWord text="Close" /></button>
    </div>
    <ul id="docs-hits" role="listbox" className={s.hits}>{shown.map((hit, index) => <li key={hit.href} id={"docs-hit-" + index} role="option" aria-selected={index === at} onMouseMove={() => setAt(index)}>
      <Link href={hit.href} tabIndex={-1} onClick={onClose}>
        <svg viewBox="0 0 11 11" width="22" height="22" shapeRendering="crispEdges" aria-hidden="true"><path d={docIcons[hit.slug]} /></svg>
        <span><strong>{hit.title}</strong>{hit.page ? <em>{hit.page}</em> : null}<span>{hit.about}</span></span>
      </Link>
    </li>)}</ul>
    {index && words.trim() && !found.length ? <p className={s.nothing} role="status"><DocWord text="Nothing found. Try another word." /></p> : null}
  </>;
}

export default function DocsShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { lang } = useSiteLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<"menu" | "search" | null>(null);
  const close = useCallback(() => dialog.current?.close(), []);
  const show = useCallback((what: "menu" | "search") => { setOpen(what); if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));
      if ((event.key === "k" && (event.metaKey || event.ctrlKey)) || (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey)) { event.preventDefault(); show("search"); }
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [show]);
  return <>
    <a className={s.skip} href="#docs-page">{docWord(lang, "Skip to content")}</a>
    <header className={s.bar}>
      <a className={s.brand} href="/"><img src="/logo.png" width="32" height="32" alt="" />SolShield</a>
      <Link className={s.where} href="/docs"><DocWord text="Docs" /></Link>
      <button type="button" className={s.searchButton} onClick={() => show("search")}><span><DocWord text="Search the docs" /></span><kbd>/</kbd></button>
      <a className={s.tools} href="/tools"><DocWord text="All tools" /></a>
      <ThemeToggleButton className={s.theme} />
      <button type="button" className={s.menuButton} onClick={() => show("menu")}><DocWord text="Menu" /></button>
    </header>
    <div className={s.frame}>
      <div className={s.side}><DocMenu current={path} /></div>
      <main id="docs-page" className={s.main}>{children}</main>
    </div>
    <dialog ref={dialog} className={s.dialog} data-open={open ?? undefined} aria-label={docWord(lang, open === "menu" ? "Menu" : "Search the docs")}
      onClose={() => setOpen(null)} onClick={event => { if (event.target === dialog.current) close(); }}>
      {open === "search" ? <Search onClose={close} /> : open === "menu" ? <>
        <button type="button" className={s.closeMenu} onClick={close}><DocWord text="Close" /></button>
        <DocMenu current={path} onPick={close} />
      </> : null}
    </dialog>
  </>;
}
