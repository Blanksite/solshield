"use client";

import { useEffect, useRef, useState } from "react";
import type { PlainAnswer } from "@/lib/buildcheck/plain-answer";
import { isTryFresh } from "@/lib/buildcheck/site-state";
import type { ProductTry, ProductTryStep } from "@/lib/buildcheck/types";
import { BuildTime, useBuildText } from "./BuildTechnicalText";
import styles from "./product-try.module.css";

const tones: Record<ProductTryStep["outcome"], "good" | "plain" | "warn" | "bad"> = {
  answered: "good", loaded: "good", reacted: "good", opened: "plain", moved: "plain",
  wrong: "warn", nothing: "warn", login: "warn", wallet: "warn", left: "warn",
  "same-answer": "bad", "made-up": "bad", failed: "bad",
};

const headlines: Record<ProductTry["verdict"], string> = {
  works: "It works. We tried it.",
  runs: "It runs. We saw live data.",
  reacts: "It showed us a result",
  "same-answer": "Same answer every time",
  wall: "We were stopped at the door",
  quiet: "We could not confirm it",
  failed: "The website did not open",
};

const isStep = (value: unknown): value is ProductTryStep =>
  Boolean(value) && typeof (value as ProductTryStep).text === "string" && Object.hasOwn(tones, (value as ProductTryStep).outcome);
const isResult = (value: unknown): value is ProductTry =>
  Boolean(value) && Object.hasOwn(headlines, (value as ProductTry).verdict) && Array.isArray((value as ProductTry).steps) && (value as ProductTry).steps.every(isStep);

/** Our browser uses the product while the visitor watches. */
export function ProductTryPanel({ reportId, host, saved, onDone }: {
  reportId: string;
  host: string;
  saved?: ProductTry;
  onDone: (result: ProductTry, plain?: PlainAnswer) => void;
}) {
  const { bt } = useBuildText();
  const [running, setRunning] = useState(false);
  const [frame, setFrame] = useState("");
  const [aim, setAim] = useState<{ x: number; y: number; id: number } | null>(null);
  const [doing, setDoing] = useState("");
  const [steps, setSteps] = useState<ProductTryStep[]>([]);
  const [failed, setFailed] = useState<ProductTry>();
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const log = useRef<HTMLOListElement>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [steps.length]);

  const result = running ? undefined : saved ?? failed;
  const shown = running ? steps : result?.steps ?? steps;
  const old = result && !isTryFresh(result);

  async function run() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setRunning(true);
    setError("");
    setFailed(undefined);
    setSteps([]);
    setFrame("");
    setAim(null);
    setDoing("Starting our browser");
    const request = () => fetch("/api/buildcheck/try", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportId }), signal: controller.signal,
    });
    try {
      let response = await request();
      if (response.status === 401) {
        await fetch(window.location.pathname || "/buildcheck", { method: "HEAD", signal: controller.signal });
        response = await request();
      }
      if (!response.ok || !response.body) {
        const reasons: Record<number, string> = {
          404: "This report has expired. Check the coin again first.",
          409: "This project has no website that we can try.",
          429: "You reached the limit for now. Try again in a few minutes.",
          503: "Our browser is busy. Try again in a minute.",
        };
        setError(reasons[response.status] ?? "Our browser could not finish this visit. Try again in a minute.");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let rest = "";
      let finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        rest += decoder.decode(value, { stream: true });
        const parts = rest.split("\n\n");
        rest = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const event = JSON.parse(part.slice(6));
          if (event.type === "frame" && typeof event.image === "string") setFrame(event.image);
          else if (event.type === "aim" && Number.isFinite(event.x) && Number.isFinite(event.y)) setAim({ x: event.x, y: event.y, id: Date.now() });
          else if (event.type === "doing" && typeof event.text === "string") setDoing(event.text);
          else if (event.type === "step" && isStep(event.step)) setSteps(rows => [...rows, event.step]);
          else if (event.type === "error") throw new Error("stopped");
          else if (event.type === "done" && isResult(event.result)) {
            finished = true;
            if (event.result.verdict === "failed") setFailed(event.result);
            else onDone(event.result, event.plain);
          }
        }
      }
      if (!finished) throw new Error("stopped");
    } catch {
      if (!controller.signal.aborted) setError("Our browser could not finish this visit. Try again in a minute.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setRunning(false);
    }
  }

  return (
    <section className={styles.panel} data-testid="product-try" data-state={running ? "running" : result ? "done" : "idle"} aria-label={bt("Try the product live")}>
      {!running && (
        <div className={styles.head}>
          <div>
            <h3>{result ? bt(headlines[result.verdict]) : bt("See it for yourself")}</h3>
            <p>{result
              ? <>{bt("Our browser used the product like a visitor.")} <time dateTime={result.checkedAt}><BuildTime value={result.checkedAt} /> UTC</time></>
              : bt("Watch our browser use the product: it presses safe buttons and asks questions we know the answers to. No wallet, no login.")}</p>
          </div>
          {(!result || old || result.verdict === "failed") && (
            <button type="button" onClick={run}>{bt(result ? "Try it again" : "Try the product live")}</button>
          )}
        </div>
      )}
      {error && <p role="alert" className={styles.error}>{bt(error)}</p>}
      {(running || shown.length > 0) && (
        <div className={styles.stage} data-film={running || Boolean(frame)}>
          {(running || frame) && (
            <figure className={styles.window}>
              <div className={styles.bar}>
                <span className={styles.address}>{host}</span>
                <span className={styles.live} data-on={running}>{bt(running ? "Live" : "Ended")}</span>
              </div>
              <div className={styles.screen}>
                {frame
                  // The picture changes several times a second, so an optimized image would only slow it down.
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={"data:image/jpeg;base64," + frame} alt={bt("What our browser sees right now")} />
                  : <p>{bt(doing)}</p>}
                {running && frame && aim && <i key={aim.id} className={styles.cursor} style={{ left: aim.x * 100 + "%", top: aim.y * 100 + "%" }} />}
              </div>
              {running && <figcaption aria-live="polite">{bt(doing)}</figcaption>}
            </figure>
          )}
          <ol ref={log} className={styles.log}>
            {shown.map((step, index) => <li key={index} data-tone={tones[step.outcome]}>{bt(step.text)}</li>)}
          </ol>
        </div>
      )}
      {result && result.chosenBy === "venice" && <p className={styles.note}>{bt("Venice AI chose what to press from our list of safe buttons. Fixed rules judged the result.")}</p>}
    </section>
  );
}
