import type { ReactNode } from "react";
import Link from "next/link";
import ThemeToggleButton from "@/components/ThemeToggleButton";
import styles from "./research-guide.module.css";

export type GuideSection = { id: string; title: string; body: ReactNode };

type Props = {
  current: "Docs" | "Methodology";
  title: string;
  intro: string;
  sections: GuideSection[];
};

export default function ResearchGuide({ current, title, intro, sections }: Props) {
  const inDocs = current === "Docs";
  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <Link href="/" className={styles.brand}><img src="/logo.png" width="32" height="32" alt="" />SolShield</Link>
          <nav aria-label="Research guides" className={styles.tabs}>
            <Link href="/docs" aria-current={inDocs ? "page" : undefined}>Docs</Link>
            <Link href="/methodology" aria-current={inDocs ? undefined : "page"}>Methodology</Link>
            <ThemeToggleButton />
          </nav>
        </header>
        <main>
          <div className={styles.hero}>
            <p>{current}</p>
            <h1>{title}</h1>
            <p>{intro}</p>
          </div>
          <div className={styles.reader}>
            <nav aria-label="On this page" className={styles.contents}>
              <h2>On this page</h2>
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
          <Link href={inDocs ? "/methodology" : "/docs"}>{inDocs ? "Read the methodology" : "Open the user guide"} →</Link>
          <Link href="/privacy">Privacy Policy</Link>
        </footer>
      </div>
    </div>
  );
}
