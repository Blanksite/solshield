import type { SiteLanguage } from "../site-language";
import { loadDoc } from "./load";
import { searchParts } from "./markdown";
import { docPages } from "./nav";
import type { SearchPart } from "./search";

/** The content of public/docs-search/<lang>.json. */
export function docsSearchFile(lang: SiteLanguage): string {
  const parts: SearchPart[] = docPages.flatMap(({ slug }) => {
    const copies = loadDoc(slug), { doc } = copies.find(copy => copy.lang === lang) ?? copies[0];
    return searchParts(doc).map(part => ({ slug, page: doc.title, ...part }));
  });
  return JSON.stringify(parts) + "\n";
}
