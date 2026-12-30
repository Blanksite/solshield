import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { parseDoc, type Doc } from "./markdown";
import { languageNames, type SiteLanguage } from "@/lib/site-language";

const languages = Object.keys(languageNames) as SiteLanguage[];
const file = (lang: SiteLanguage, slug: string) => path.join(process.cwd(), "src/content/docs", lang, slug + ".md");

/** Reads one page in every language that has it. Runs while the site is built. */
export function loadDoc(slug: string): { source: string; docs: Partial<Record<SiteLanguage, Doc>> & { en: Doc } } {
  const source = readFileSync(file("en", slug), "utf8");
  const en = parseDoc(source);
  const ids = en.blocks.flatMap(block => block.type === "heading" ? [block.id] : []);
  const docs: Partial<Record<SiteLanguage, Doc>> & { en: Doc } = { en };
  for (const lang of languages) if (lang !== "en" && existsSync(file(lang, slug))) docs[lang] = parseDoc(readFileSync(file(lang, slug), "utf8"), ids);
  return { source, docs };
}
