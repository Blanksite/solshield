import { ToolText } from "@/components/ToolText";
import type { ReactNode } from "react";
import Link from "next/link";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import { LanguageSelect, Translated } from "@/components/SiteLanguage";
import styles from "./research-guide.module.css";

export type GuideSection = { id: string; title: ReactNode; body: ReactNode };

type Props = {
  current: "Docs" | "Methodology";
  title: ReactNode;
  intro: ReactNode;
  sections: GuideSection[];
};

export default function ResearchGuide({ current, title, intro, sections }: Props) {
  const inDocs = current === "Docs";
  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <Link href="/" className={styles.brand}><img src="/logo.png" width="32" height="32" alt="" />SolShield</Link>
          <nav aria-labelledby="research-guide-nav" className={styles.tabs} style={{ flexWrap: "wrap" }}>
            <span id="research-guide-nav" className="sr-only"><Translated en="Research guides" id="Panduan riset" nl="Onderzoeksgidsen" fr="Guides de recherche" /></span>
            <Link href="/docs" aria-current={inDocs ? "page" : undefined}><ToolText text={"Docs"} /></Link>
            <Link href="/methodology" aria-current={inDocs ? undefined : "page"}><ToolText text={"Methodology"} /></Link>
            <LanguageSelect />
            <ThemeToggleButton />
          </nav>
        </header>
        <main>
          <div className={styles.hero}>
            <p><ToolText text={current} /></p>
            <h1>{title}</h1>
            <p>{intro}</p>
          </div>
          <div className={styles.reader}>
            <nav aria-labelledby="guide-contents" className={styles.contents}>
              <h2 id="guide-contents"><ToolText text={"On this page"} /></h2>
              <ul>{sections.map(section => <li key={section.id}><a href={`#${section.id}`}>{section.title}</a></li>)}</ul>
            </nav>
            <div className={styles.article}>
              {sections.map(section => (
                <section key={section.id} id={section.id} aria-labelledby={`heading-${section.id}`}>
                  <h2 id={`heading-${section.id}`}>{section.title}</h2>
                  {section.body}
                </section>
              ))}
            </div>
          </div>
        </main>
        <footer className={styles.footer}>
          <Link href={inDocs ? "/methodology" : "/docs"}>{inDocs ? <ToolText text={"Read the methodology"} /> : <ToolText text={"Open the user guide"} />} →</Link>
          <Link href="/privacy"><ToolText text={"Privacy Policy"} /></Link>
        </footer>
      </div>
    </div>
  );
}
