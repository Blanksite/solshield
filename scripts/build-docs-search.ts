import { mkdirSync, writeFileSync } from "node:fs";
import { docsSearchFile } from "../src/lib/docs/search-file";
import { languageNames, type SiteLanguage } from "../src/lib/site-language";

/** The docs are plain files on the server, so their search list is one too. Run this after you change a docs page. */
mkdirSync("public/docs-search", { recursive: true });
for (const lang of Object.keys(languageNames) as SiteLanguage[]) writeFileSync("public/docs-search/" + lang + ".json", docsSearchFile(lang));
