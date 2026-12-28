"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import localFont from "next/font/local";
import { PLAIN_QUESTIONS, type PlainAnswer, type PlainPart } from "@/lib/buildcheck/plain-answer";
import {
  SWARM_ANSWERS as ANSWERS, SWARM_CHECKERS as CHECKERS, SWARM_DONE as DONE, SWARM_IDLE, SWARM_INPUTS as INPUTS, SWARM_POKES as POKES, SWARM_READY, SWARM_WORKING,
  inputKind, stepLine, type AnswerId, type CheckerStates,
} from "@/lib/buildcheck/swarm";
import type { BuildCheckerId } from "@/lib/buildcheck/types";
import { useBuildText } from "./BuildTechnicalText";
import ShieldGuard, { type GuardMood } from "./ShieldGuard";
import styles from "./checker-swarm.module.css";

const pixel = localFont({ src: "../../app/terminal/fonts/GeistPixel-Square.woff2", variable: "--answer-pixel", display: "swap" });

const NOTHING: CheckerStates = {};
interface Line { id: string; from: string; to: string; d: string }

export function CheckerSwarm({ running, input, checkers: reported, answer, status, field }: {
  running: boolean;
  input: string;
  checkers: CheckerStates;
  answer: PlainAnswer | null;
  /** The latest real step of the scan. */
  status?: string | null;
  /** The box people type in. The guard looks at it while they do. */
  field?: RefObject<HTMLInputElement | null>;
}) {
  const { bt } = useBuildText();
  const root = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<Line[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [poke, setPoke] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const typed = useRef(input);
  // After a scan that stopped early nothing is at work any more.
  const checkers = running || answer ? reported : NOTHING;

  const kind = inputKind(input);
  const shown = useMemo(() => CHECKERS.filter(row => row.id !== "xpost" || kind === "x" || checkers.xpost), [kind, checkers.xpost]);
  const working = shown.filter(row => checkers[row.id] === "working");
  const parts: Record<AnswerId, PlainPart | null> = { tech: answer?.tech ?? null, token: answer?.token ?? null, coin: answer?.coin ?? null };

  const keep = useCallback((id: string) => (element: HTMLElement | null) => {
    if (element) nodes.current.set(id, element);
    else nodes.current.delete(id);
  }, []);

  const draw = useCallback(() => {
    const element = stage.current;
    if (!element) return;
    const base = element.getBoundingClientRect();
    const at = (id: string) => {
      const box = nodes.current.get(id)?.getBoundingClientRect();
      return box && { left: box.left - base.left, right: box.right - base.left, top: box.top - base.top, bottom: box.bottom - base.top, x: box.left - base.left + box.width / 2, y: box.top - base.top + box.height / 2 };
    };
    const guard = at("guard");
    if (!guard) return;
    const stacked = getComputedStyle(element).getPropertyValue("--stacked").trim() === "1";
    const next: Line[] = [];
    const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
    for (const { id } of INPUTS) {
      const box = at("in-" + id);
      if (!box) continue;
      next.push({ id: "in-" + id, from: id, to: "guard", d: stacked
        ? `M${box.x} ${box.bottom}C${box.x} ${(box.bottom + guard.top) / 2} ${guard.x} ${(box.bottom + guard.top) / 2} ${guard.x} ${guard.top}`
        : curve(box.right, box.y, guard.left + 4, guard.y) });
    }
    shown.forEach(({ id, answers }) => {
      const box = at(id);
      const end = at("out-" + answers);
      if (!box || !end) return;
      if (stacked) {
        // On a phone the lines run down the side, like the rails of a circuit board.
        const rail = 7;
        next.push({ id: "to-" + id, from: "guard", to: id, d: `M${guard.x} ${guard.bottom}V${guard.bottom + 8}H${rail}V${box.y}H${box.left}` });
        next.push({ id: "out-" + id, from: id, to: answers, d: `M${box.right} ${box.y}H${base.width - rail}V${end.y}H${end.right}` });
      } else {
        next.push({ id: "to-" + id, from: "guard", to: id, d: curve(guard.right - 4, guard.y, box.left, box.y) });
        next.push({ id: "out-" + id, from: id, to: answers, d: curve(box.right, box.y, end.left, end.y) });
      }
    });
    setSize({ width: base.width, height: base.height });
    setLines(next);
  }, [shown]);

  useLayoutEffect(() => {
    draw();
    const element = stage.current;
    if (!element) return;
    const watch = new ResizeObserver(draw);
    watch.observe(element);
    nodes.current.forEach(node => watch.observe(node));
    return () => watch.disconnect();
  }, [draw]);

  // With several checkers busy, the guard looks at one after the other.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setTurn(value => value + 1), 1_150);
    return () => window.clearInterval(timer);
  }, [running]);

  // A phone shows only the top of the picture, so bring the work into view.
  useEffect(() => {
    const element = root.current;
    if (!running || !element || !window.matchMedia("(max-width: 860px)").matches) return;
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }, [running]);

  useEffect(() => {
    if (typed.current === input) return;
    typed.current = input;
    setTyping(true);
    const timer = window.setTimeout(() => setTyping(false), 1_400);
    return () => window.clearTimeout(timer);
  }, [input]);

  useEffect(() => {
    if (!poke) return;
    const timer = window.setTimeout(() => setPoke(null), 3_200);
    return () => window.clearTimeout(timer);
  }, [poke]);

  const target = hovered ?? (answer ? null : working.length ? working[turn % working.length].id : running && kind ? "in-" + kind : null);
  const [focus, setFocus] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setFocus(target ? nodes.current.get(target) ?? null : typing && !running && !answer ? field?.current ?? null : null);
  }, [target, lines, typing, running, answer, field]);

  const mood: GuardMood = answer ? answer.tone : running ? "work" : "idle";
  const explained = hovered && (shown.find(row => row.id === hovered)?.more ?? ANSWERS.find(row => "out-" + row.id === hovered)?.more);
  const says = explained ? bt(explained) : poke ? bt(poke) : answer ? bt(DONE[answer.tone]) : running ? bt(stepLine(status))
    : bt(kind ? SWARM_READY : SWARM_IDLE);

  const hover = (id: string) => ({
    onPointerEnter: () => setHovered(id), onPointerLeave: () => setHovered(old => old === id ? null : old),
    onFocus: () => setHovered(id), onBlur: () => setHovered(old => old === id ? null : old),
    onClick: () => setHovered(id),
  });
  const lineState = (line: Line) => {
    if (line.id.startsWith("in-")) return (running || answer) && line.from === kind ? "busy" : undefined;
    const state = checkers[(line.id.startsWith("to-") ? line.to : line.from) as BuildCheckerId];
    if (state === "working") return line.id.startsWith("to-") ? "busy" : undefined;
    return state === "done" ? (line.id.startsWith("out-") && !answer ? "send" : "done") : undefined;
  };

  return (
    <section ref={root} className={styles.swarm + " " + pixel.variable} aria-label={bt("How SolShield checks a project")} data-running={running || undefined}>
      <div className={styles.stage} ref={stage}>
        <svg className={styles.lines} width={size.width} height={size.height} viewBox={`0 0 ${size.width || 1} ${size.height || 1}`} aria-hidden="true">
          {lines.map(line => {
            const tone = line.id.startsWith("out-") ? parts[line.to as AnswerId]?.tone : undefined;
            return <g key={line.id} data-state={lineState(line)} data-tone={tone}><path className={styles.wire} d={line.d} /><path className={styles.packet} d={line.d} /></g>;
          })}
        </svg>
        <ul className={styles.inputs}>
          {INPUTS.map(row => <li key={row.id} ref={keep("in-" + row.id)} data-on={kind === row.id || undefined}>{bt(row.label)}</li>)}
        </ul>
        <div className={styles.center}>
          <div className={styles.guard} ref={keep("guard")}>
            <ShieldGuard mood={mood} focus={focus} lights={ANSWERS.map(row => parts[row.id]?.tone ?? null)}
              label={bt("SolShield guard. Press to say hello.")}
              onPoke={() => setPoke(running ? SWARM_WORKING : POKES[(POKES.indexOf(poke ?? "") + 1) % POKES.length])} />
          </div>
          <p className={styles.says}>{says}</p>
          <p className={styles.venice}><img src="/evidence/tech/venice.svg" width={14} height={14} alt="" />{bt("with Venice AI")}</p>
        </div>
        <ul className={styles.checkers}>
          {shown.map(row => (
            <li key={row.id}>
              <button type="button" ref={keep(row.id)} data-state={checkers[row.id]} {...hover(row.id)}>
                <span className={styles.mark} aria-hidden="true" />
                <strong>{bt(row.name)}</strong>
                <small>{bt(checkers[row.id] === "skipped" ? "Not needed here" : row.job)}</small>
              </button>
            </li>
          ))}
        </ul>
        <ul className={styles.answers}>
          {ANSWERS.map(row => (
            <li key={row.id}>
              <button type="button" ref={keep("out-" + row.id)} data-tone={parts[row.id]?.tone} {...hover("out-" + row.id)}>
                <span>{bt(PLAIN_QUESTIONS[row.id])}</span>
                <strong>{parts[row.id] ? bt(parts[row.id]!.label) : ""}</strong>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
