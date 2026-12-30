import { docPages } from "@/lib/docs/nav";
import { loadDoc } from "@/lib/docs/load";
import { searchParts } from "@/lib/docs/markdown";
import type { SearchPart } from "@/lib/docs/search";
import { isSiteLanguage, languageNames } from "@/lib/site-language";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(languageNames).map(lang => ({ lang }));

export async function GET(_request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const parts: SearchPart[] = docPages.flatMap(({ slug }) => {
    const { docs } = loadDoc(slug);
    const doc = (isSiteLanguage(lang) && docs[lang]) || docs.en;
    return searchParts(doc).map(part => ({ slug, page: doc.title, ...part }));
  });
  return Response.json(parts);
}
