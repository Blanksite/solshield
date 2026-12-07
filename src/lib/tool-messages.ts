import type { SiteLanguage } from "./site-language";
import messages from "./tool-messages.json";

type Entries = Readonly<Record<string, readonly string[]>>;
const catalog: Entries = messages;
const columns = { id: 0, nl: 1, fr: 2 };
const slot = /\{(\d+)\}/g;
const escapePattern = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// API reports carry canonical evidence strings. Match complete authored messages
// at the presentation boundary and keep addresses, hashes and quantities intact.
const templates = Object.keys(catalog).filter(key => key.includes("{0}")).map(key => ({
  key,
  pattern: new RegExp("^" + key.split(/\{\d+\}/).map(escapePattern).join("(.+?)") + "$", "u"),
}));

const interpolate = (pattern: string, args: (string | number)[]) =>
  pattern.replace(slot, (raw: string, index: string) => String(args[Number(index)] ?? raw));

function translateEvidence(lang: Exclude<SiteLanguage, "en">, text: string, depth = 0): string {
  if (text.length > 4096 || depth > 4) return text;
  if (Object.hasOwn(catalog, text)) return catalog[text][columns[lang]];
  const nested = (part: string) => translateEvidence(lang, part, depth + 1);
  for (const { key, pattern } of templates) {
    const match = pattern.exec(text);
    if (match) return interpolate(catalog[key][columns[lang]], match.slice(1).map(nested));
  }
  // Returned evidence can contain a list of named fields or several verified facts.
  if (text.includes(" · ")) return text.split(" · ").map(nested).join(" · ");
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/u);
  return sentences.length > 1 ? sentences.map(nested).join(" ") : text;
}

export function toolMessage(lang: SiteLanguage, text: string, ...values: (string | number)[]): string {
  if (lang === "en") return interpolate(text, values);
  if (values.length) {
    // Explicitly supplied variables are verbatim user input or protocol data.
    return interpolate(Object.hasOwn(catalog, text) ? catalog[text][columns[lang]] : text, values);
  }
  return translateEvidence(lang, text);
}
