import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { languageNames, type SiteLanguage } from "@/lib/site-language";
import { parseDoc, type Doc } from "./markdown";

const languages = Object.keys(languageNames) as SiteLanguage[];
const file = (lang: SiteLanguage, slug: string) => path.join(process.cwd(), "src/content/docs", lang, slug + ".md");

export interface LoadedDoc { lang: SiteLanguage; source: string; doc: Doc }

/** Reads one page in every language that has it, English first. Runs while the site is built. */
export function loadDoc(slug: string): LoadedDoc[] {
  const source = readFileSync(file("en", slug), "utf8"), doc = parseDoc(source);
  const ids = doc.blocks.flatMap(block => block.type === "heading" ? [block.id] : []);
  return [{ lang: "en", source, doc }, ...languages.filter(lang => lang !== "en" && existsSync(file(lang, slug))).map(lang => {
    const text = readFileSync(file(lang, slug), "utf8");
    return { lang, source: text, doc: parseDoc(text, ids) };
  })];
}
