import Link from "next/link";
import ScanFigure from "@/app/terminal/ScanFigure";
import { docIcons } from "@/lib/docs/icons";
import { loadDoc } from "@/lib/docs/load";
import type { Doc } from "@/lib/docs/markdown";
import { docHref, docPages, type DocSlug } from "@/lib/docs/nav";
import type { SiteLanguage } from "@/lib/site-language";
import { CopyPage } from "./CopyButtons";
import DocBlocks, { DocText } from "./DocBlocks";
import DocContents from "./DocContents";
import InLanguage from "./InLanguage";
import { DocWord } from "./DocWord";
import s from "./docs.module.css";

function Page({ slug, doc }: { slug: DocSlug; doc: Doc }) {
  const contents = doc.blocks.flatMap(block => block.type === "heading" && block.level === 2 ? [{ id: block.id, text: block.text }] : []);
  const first = slug === "introduction";
  return <div className={s.columns}>
    <article className={s.article}>
      <header data-first={first || undefined}>
        {first ? <ScanFigure signal="ready" className={s.statue} /> : <svg className={s.mark} viewBox="0 0 11 11" shapeRendering="crispEdges" aria-hidden="true"><path d={docIcons[slug]} /></svg>}
        <h1>{doc.title}</h1>
        <p className={s.lead}><DocText nodes={doc.lead} /></p>
      </header>
      <DocBlocks blocks={doc.blocks} />
    </article>
    {contents.length > 1 ? <DocContents items={contents} /> : <span />}
  </div>;
}

export default function DocArticle({ slug }: { slug: DocSlug }) {
  const { source, docs } = loadDoc(slug);
  const at = docPages.findIndex(page => page.slug === slug), before = docPages[at - 1], after = docPages[at + 1];
  const copies = Object.fromEntries(Object.entries(docs).map(([lang, doc]) => [lang, <Page key={lang} slug={slug} doc={doc} />])) as Partial<Record<SiteLanguage, React.ReactNode>> & { en: React.ReactNode };
  return <>
    <InLanguage copies={copies} />
    <footer className={s.end}>
      <nav className={s.steps} aria-label="Docs">
        {before ? <Link href={docHref(before.slug)} rel="prev"><span><DocWord text="Previous" /></span><DocWord text={before.title} /></Link> : <span />}
        {after ? <Link href={docHref(after.slug)} rel="next"><span><DocWord text="Next" /></span><DocWord text={after.title} /></Link> : null}
      </nav>
      <p><a href={"https://github.com/Blanksite/solshield/edit/main/src/content/docs/en/" + slug + ".md"} target="_blank" rel="noreferrer"><DocWord text="Found a mistake? Fix this page on GitHub" /></a><CopyPage text={source} /></p>
    </footer>
  </>;
}
