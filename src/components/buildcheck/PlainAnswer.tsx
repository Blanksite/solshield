"use client";

import localFont from "next/font/local";
import { PLAIN_QUESTIONS, type PlainAnswer as Answer, type PlainPart } from "@/lib/buildcheck/plain-answer";
import { useBuildText } from "./BuildTechnicalText";
import ShieldGuard from "./ShieldGuard";
import styles from "./plain-answer.module.css";

// The same square dots as the terminal, so one answer looks alike across SolShield.
const pixel = localFont({ src: "../../app/terminal/fonts/GeistPixel-Square.woff2", variable: "--answer-pixel", display: "swap" });

function Tile({ question, part }: { question: string; part: PlainPart }) {
  const { bt } = useBuildText();
  const [reason, ...rest] = part.lines;
  return (
    <article className={styles.tile} data-tone={part.tone}>
      <h3>{bt(question)}</h3>
      <p className={styles.label}>{bt(part.label)}</p>
      {reason && <p className={styles.reason}>{bt(reason.text)}</p>}
      {rest.length > 0 && <ul>{rest.map(line => <li key={line.text}>{bt(line.text)}</li>)}</ul>}
      {part.lines.some(line => line.url) && (
        <p className={styles.sources}>
          {part.lines.filter(line => line.url).slice(0, 3).map(line => {
            const url = new URL(line.url!);
            return (
              <a key={line.url} href={line.url} target="_blank" rel="noopener noreferrer" aria-label={bt("Open source") + ": " + url.hostname}>
                {url.hostname.replace(/^www\./, "") + (url.hostname === "github.com" || url.hostname === "x.com" ? url.pathname : "")}
              </a>
            );
          })}
        </p>
      )}
    </article>
  );
}

/** Three questions, three answers. The color of a tile is its answer. */
export function PlainAnswer({ answer, trial, children }: { answer: Answer; trial?: React.ReactNode; children?: React.ReactNode }) {
  const { bt } = useBuildText();
  return (
    <section className={styles.answer + " " + pixel.variable} data-testid="plain-answer" data-tone={answer.tone}>
      <div className={styles.top}>
        <p className={styles.lead}>{answer.lead.map(line => bt(line)).join(" ")}</p>
        <ShieldGuard className={styles.guard} mood={answer.tone} lights={[answer.tech.tone, answer.token.tone, answer.coin.tone]} label={bt("SolShield guard. Press to say hello.")} />
      </div>
      <div className={styles.tiles}>
        <Tile question={PLAIN_QUESTIONS.tech} part={answer.tech} />
        <Tile question={PLAIN_QUESTIONS.token} part={answer.token} />
        <Tile question={PLAIN_QUESTIONS.coin} part={answer.coin} />
      </div>
      {trial}
      {(answer.change.length > 0 || answer.open.length > 0) && (
        <div className={styles.notes}>
          {answer.change.length > 0 && <div><h4>{bt("What would change this answer")}</h4><ul>{answer.change.map(line => <li key={line}>{bt(line)}</li>)}</ul></div>}
          {answer.open.length > 0 && <div><h4>{bt("What we could not check")}</h4><ul>{answer.open.map(line => <li key={line}>{bt(line)}</li>)}</ul></div>}
        </div>
      )}
      <div className={styles.actions}>{children}</div>
      <p className={styles.rules}>{bt("Fixed rules decide, and every source is below.")}</p>
    </section>
  );
}
