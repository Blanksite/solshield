"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./shield-guard.module.css";

export type GuardMood = "idle" | "work" | "good" | "warn" | "bad" | "none";
type Face = "open" | "blink" | "wink" | "work" | "happy" | "doubt" | "alarm" | "sleep";

/* The face is a small dot display. Each eye is drawn on five by five dots. */
const EYES: Record<Face, [string[], string[]]> = {
  open: [[".###.", ".###.", ".###.", ".###.", "....."], [".###.", ".###.", ".###.", ".###.", "....."]],
  work: [[".....", ".###.", ".###.", ".###.", "....."], [".....", ".###.", ".###.", ".###.", "....."]],
  blink: [[".....", ".....", "#####", ".....", "....."], [".....", ".....", "#####", ".....", "....."]],
  sleep: [[".....", ".....", ".....", "#####", "....."], [".....", ".....", ".....", "#####", "....."]],
  wink: [[".###.", ".###.", ".###.", ".###.", "....."], [".....", ".....", "#####", ".....", "....."]],
  happy: [["..#..", ".###.", "##.##", "#...#", "....."], ["..#..", ".###.", "##.##", "#...#", "....."]],
  doubt: [[".###.", ".###.", ".###.", ".###.", "....."], ["#####", ".....", ".###.", ".###.", "....."]],
  alarm: [["#####", "#...#", "#...#", "#...#", "#####"], ["#####", "#...#", "#...#", "#...#", "#####"]],
};
const MOOD_FACE: Record<GuardMood, Face> = { idle: "open", work: "work", good: "happy", warn: "doubt", bad: "alarm", none: "open" };
const DOT = 6;

function dots(face: Face, dx: number, dy: number): Array<[number, number]> {
  const lit: Array<[number, number]> = [];
  EYES[face].forEach((eye, side) => {
    const left = (side ? 9 : 3) + dx;
    eye.forEach((row, y) => [...row].forEach((dot, x) => { if (dot === "#") lit.push([left + x, 2 + y + dy]); }));
    if (face === "alarm") lit.push([left + 2 + Math.sign(dx), 4 + dy]);
  });
  return lit;
}

interface Props {
  mood: GuardMood;
  /** What the guard looks at. Without it, the guard follows the pointer. */
  focus?: HTMLElement | null;
  /** One light for every answer that is in. */
  lights?: Array<"good" | "warn" | "bad" | "none" | null>;
  label: string;
  /** Siaga, who reads commands, has the shape of a stop sign. */
  shape?: "shield" | "stop";
  onPoke?: () => void;
  className?: string;
}

/** The SolShield guard: a shield that looks around, watches the work and shows what it thinks of the result. */
export default function ShieldGuard({ mood, focus = null, lights = [null, null, null], label, shape = "shield", onPoke, className = "" }: Props) {
  const root = useRef<HTMLButtonElement>(null);
  const focusRef = useRef<HTMLElement | null>(focus);
  const wake = useRef<() => void>(() => undefined);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [short, setShort] = useState<Face | null>(null);
  const [asleep, setAsleep] = useState(false);
  const [poked, setPoked] = useState(0);

  useEffect(() => {
    focusRef.current = focus;
    wake.current();
  }, [focus]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const now = { x: 0, y: 0 };
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;
    let nap = 0;
    const step = () => {
      frame = 0;
      const box = element.getBoundingClientRect();
      const middle = { x: box.left + box.width / 2, y: box.top + box.height * .42 };
      const seen = focusRef.current?.getBoundingClientRect();
      const point = seen ? { x: seen.left + seen.width / 2, y: seen.top + seen.height / 2 } : pointer;
      const reach = (distance: number, range: number) => Math.max(-1, Math.min(1, distance / range));
      const goal = point ? { x: reach(point.x - middle.x, 240), y: reach(point.y - middle.y, 200) } : { x: 0, y: 0 };
      const ease = still.matches ? 1 : .16;
      now.x += (goal.x - now.x) * ease;
      now.y += (goal.y - now.y) * ease;
      element.style.setProperty("--look-x", now.x.toFixed(3));
      element.style.setProperty("--look-y", now.y.toFixed(3));
      const next = { x: Math.round(now.x * 2), y: Math.round(now.y) };
      setGaze(old => old.x === next.x && old.y === next.y ? old : next);
      if (Math.abs(goal.x - now.x) > .004 || Math.abs(goal.y - now.y) > .004) frame = requestAnimationFrame(step);
    };
    const move = () => { if (!frame) frame = requestAnimationFrame(step); };
    const rest = () => {
      setAsleep(false);
      window.clearTimeout(nap);
      nap = window.setTimeout(() => setAsleep(true), 25_000);
    };
    const follow = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
      rest();
      move();
    };
    const leave = () => { pointer = null; move(); };
    wake.current = () => { rest(); move(); };
    wake.current();
    window.addEventListener("pointermove", follow, { passive: true });
    window.addEventListener("pointerdown", follow, { passive: true });
    window.addEventListener("scroll", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(nap);
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerdown", follow);
      window.removeEventListener("scroll", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  // A blink now and then keeps it alive.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = 0;
    const later = () => {
      timer = window.setTimeout(() => {
        setShort(old => old ?? "blink");
        timer = window.setTimeout(() => { setShort(old => old === "blink" ? null : old); later(); }, 130);
      }, 2_300 + Math.random() * 3_200);
    };
    later();
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!poked) return;
    setShort("wink");
    const timer = window.setTimeout(() => setShort(null), 750);
    return () => window.clearTimeout(timer);
  }, [poked]);

  const sleeping = asleep && mood === "idle" && !focus;
  const face = short ?? (sleeping ? "sleep" : MOOD_FACE[mood]);
  return (
    <button ref={root} type="button" aria-label={label} data-mood={mood} data-shape={shape} data-asleep={sleeping || undefined}
      className={styles.guard + " " + className} onClick={() => { setPoked(count => count + 1); onPoke?.(); }}>
      <span key={poked} className={styles.body} data-poked={poked > 0 || undefined}>
        <svg viewBox="0 -24 200 262" aria-hidden="true" focusable="false">
          <defs>
            <pattern id="guard-dots" width={DOT} height={DOT} patternUnits="userSpaceOnUse"><rect width={DOT - 1.4} height={DOT - 1.4} fill="#141b52" /></pattern>
          </defs>
          <ellipse className={styles.shadow} cx="100" cy={shape === "stop" ? 219 : 229} rx="46" ry="6" />
          <circle className={styles.ring} cx="100" cy="106" r="96" />
          <g className={styles.fins}>
            {shape === "stop" ? <><path d="M12 82 1 89v34l11 7z" /><path d="m188 82 11 7v34l-11 7z" /><rect x="4" y="101" width="5" height="9" /><rect x="191" y="101" width="5" height="9" /></>
              : <><path d="M17 58 5 66v38l12 10z" /><path d="m183 58 12 8v38l-12 10z" /><rect x="8.5" y="80" width="5" height="9" /><rect x="186.5" y="80" width="5" height="9" /></>}
          </g>
          {shape === "stop" ? <g className={styles.plate}>
            <path className={styles.left} d="M100 18H64L12 70v72l52 52h36z" />
            <path className={styles.right} d="M100 18h36l52 52v72l-52 52h-36z" />
            <path className={styles.edge} d="M64 18h72l52 52v72l-52 52H64l-52-52V70z" />
            <path className={styles.inner} d="M70.500 34h59l42.500 42.500v59L129.500 178h-59L28 135.500v-59z" />
          </g> : <g className={styles.plate}>
            <path className={styles.left} d="M100 6 22 34v70c0 54 36 90 78 108z" />
            <path className={styles.right} d="m100 6 78 28v70c0 54-36 90-78 108z" />
            <path className={styles.edge} d="m100 6 78 28v70c0 54-36 90-78 108-42-18-78-54-78-108V34z" />
            <path className={styles.inner} d="m100 22 64 23v59c0 45-29 75-64 91-35-16-64-46-64-91V45z" />
          </g>}
          <rect className={styles.tip} x="94" y={shape === "stop" ? -6 : -18} width="12" height="12" />
          <g className={styles.visor}>
            <path className={styles.glass} d="M50 56h100l8 8v54l-10 10H52l-10-10V64z" />
            <g className={styles.face} transform="translate(49 64)">
              <rect width={DOT * 17} height={DOT * 9} fill="url(#guard-dots)" />
              {dots(face, gaze.x, gaze.y).map(([x, y]) => <rect key={x + "." + y} className={styles.dot} x={x * DOT} y={y * DOT} width={DOT - 1.2} height={DOT - 1.2} />)}
            </g>
            <path className={styles.scan} d="M46 66h108" />
          </g>
          <g className={styles.lights}>
            {lights.map((light, index) => <rect key={index} data-tone={light ?? undefined} x={73 + index * 21} y="147" width="12" height="12" />)}
          </g>
        </svg>
      </span>
    </button>
  );
}
