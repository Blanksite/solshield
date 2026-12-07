"use client";

import { useEffect, useState } from "react";
import { useOptionalSiteLanguage } from "./SiteLanguage";
import type { SiteLanguage } from "@/lib/site-language";
import { preservesEvidence } from "@/lib/translation-evidence";

type Options = { sourceLanguage: SiteLanguage; targetLanguage: SiteLanguage };
type Translator = { translate: (source: string) => Promise<string> };
type LocalApi = {
  availability: (options: Options) => Promise<string>;
  create: (options: Options) => Promise<Translator>;
};
const messages = {
  en: { original: "Original", translated: "On-device translation", enable: "Enable on-device translation", show: "Show original" },
  id: { original: "Teks asli", translated: "Terjemahan di perangkat", enable: "Aktifkan terjemahan di perangkat", show: "Lihat teks asli" },
  nl: { original: "Originele tekst", translated: "Op dit apparaat vertaald", enable: "Vertaling op dit apparaat inschakelen", show: "Origineel tonen" },
  fr: { original: "Texte original", translated: "Traduction sur cet appareil", enable: "Activer la traduction sur cet appareil", show: "Voir l’original" },
};

// Keep one engine per language pair in this tab. Source text is never cached or sent to a service.
const engines = new Map<string, Promise<Translator>>();
function start(api: LocalApi, opts: Options) {
  const key = opts.sourceLanguage + "/" + opts.targetLanguage;
  const existing = engines.get(key);
  if (existing) return existing;
  const engine = api.create(opts).then(value => {
    window.dispatchEvent(new Event("solshield-translator-ready"));
    return value;
  }).catch(error => { engines.delete(key); throw error; });
  engines.set(key, engine);
  return engine;
}

export function SourceText({ text, sourceLang = "en" }: { text: string; sourceLang?: SiteLanguage }) {
  const lang = useOptionalSiteLanguage()?.lang ?? "en";
  const [originalFor, setOriginalFor] = useState<{ text: string; pair: string } | null>(null);
  const [result, setResult] = useState<{ text: string; pair: string; value?: string; enable?: boolean } | null>(null);
  const pair = sourceLang + "/" + lang;
  const labels = messages[lang];
  useEffect(() => {
    if (sourceLang === lang || !text.trim()) return;
    const api = (window as Window & { Translator?: LocalApi }).Translator;
    if (!api) return;
    let active = true;
    let pending = false;
    const translate = async () => {
      if (pending) return;
      pending = true;
      try {
        const opts = { sourceLanguage: sourceLang, targetLanguage: lang };
        let engine = engines.get(pair);
        if (!engine) {
          const status = await api.availability(opts);
          if (!active) return;
          if (status !== "available") {
            setResult({ text, pair, enable: status === "downloadable" }); return;
          }
          engine = start(api, opts);
        }
        const local = await engine;
        if (!active) return;
        const value = await local.translate(text);
        if (active) setResult({ text, pair, value: preservesEvidence(text, value) ? value : undefined });
      } catch { if (active) setResult({ text, pair }); }
      finally { pending = false; }
    };
    void translate();
    window.addEventListener("solshield-translator-ready", translate);
    return () => { active = false; window.removeEventListener("solshield-translator-ready", translate); };
  }, [text, sourceLang, lang, pair]);
  if (lang === sourceLang || !text.trim()) return text;
  const current = result?.text === text && result.pair === pair ? result : null;
  const original = <span lang={sourceLang}>{text}</span>;
  if (current?.value) {
    const showingOriginal = originalFor?.text === text && originalFor.pair === pair;
    return <span>{showingOriginal ? original : <><small>{labels.translated} · </small>{current.value}</>}{" "}
      <button type="button" className="underline text-xs" aria-pressed={showingOriginal}
        onClick={() => setOriginalFor(showingOriginal ? null : { text, pair })}>{showingOriginal ? labels.translated : labels.show}</button></span>;
  }
  return <span><small>{labels.original} ({sourceLang.toUpperCase()}) · </small>{original}{current?.enable && <>{" "}<button type="button" className="underline text-xs" onClick={() => {
    const api = (window as Window & { Translator?: LocalApi }).Translator;
    if (api) void start(api, { sourceLanguage: sourceLang, targetLanguage: lang }).catch(() => setResult({ text, pair }));
  }}>{labels.enable}</button></>}</span>;
}

