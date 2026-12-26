"use client";

import { useEffect, useRef } from "react";

/** "ready" waits, "scan" is checking, and the rest is the colour of the result. */
export type Signal = "ready" | "scan" | "danger" | "look" | "clear";

const SIZE = 256;
const TINT: Record<Signal, [number, number, number]> = {
  ready: [122, 136, 255], scan: [150, 162, 255], danger: [255, 118, 72], look: [255, 190, 84], clear: [84, 232, 178],
};
/** On a light page the dots are ink on paper, so every colour is a darker one. */
const INK: typeof TINT = { ready: [41, 52, 255], scan: [41, 52, 255], danger: [214, 48, 6], look: [178, 100, 0], clear: [0, 124, 88] };
const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21].map(value => (value + 0.5) / 64);

/** The logo is a drawing of 256 × 256 dots. Averaging neighbours gives back the shades it was made from. */
function shades(image: HTMLImageElement): { grey: Float32Array; halo: number[] } | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const draw = canvas.getContext("2d", { willReadFrequently: true });
  if (!draw) return null;
  draw.imageSmoothingEnabled = false;
  draw.drawImage(image, 0, 0, SIZE, SIZE);
  const { data } = draw.getImageData(0, 0, SIZE, SIZE), dots = new Float32Array(SIZE * SIZE), halo: number[] = [];
  for (let i = 0; i < dots.length; i++) {
    const red = data[i * 4], blue = data[i * 4 + 2];
    if (red > 120) dots[i] = 1; else if (blue > 150 && i % SIZE < 220) halo.push(i); // The few on the right would land in the text.
  }
  const grey = new Float32Array(dots.length);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    let sum = 0, weight = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const px = x + dx, py = y + dy;
      if (px < 0 || py < 0 || px >= SIZE || py >= SIZE) continue;
      const w = 1 / (1 + dx * dx + dy * dy);
      sum += dots[py * SIZE + px] * w; weight += w;
    }
    grey[y * SIZE + x] = sum / weight;
  }
  return { grey, halo };
}

/** The statue from the logo, drawn again from its own dots under a moving light. A beam crosses it while a check runs. */
export default function ScanFigure({ signal, className }: { signal: Signal; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = useRef({ signal, changed: 0 });
  const redraw = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (state.current.signal !== signal) state.current = { signal, changed: performance.now() };
    redraw.current?.();
  }, [signal]);

  useEffect(() => {
    const element = canvas.current, draw = element?.getContext("2d");
    if (!element || !draw) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const image = new Image(), frame = draw.createImageData(SIZE, SIZE), out = frame.data;
    let source: ReturnType<typeof shades> = null, id = 0, last = 0, visible = true;
    const colour = [...TINT.ready], heat = new Float32Array(SIZE);
    let lightX = 0.62, lightY = 0.2, aimX = lightX, aimY = lightY, pointed = 0;

    function paint(now: number) {
      if (!source) return;
      const { signal: mode, changed } = state.current, time = still ? 2400 : now, since = still ? 9999 : now - changed;
      const dark = document.documentElement.classList.contains("dark"), target = (dark ? TINT : INK)[mode], [baseR, baseG, baseB] = dark ? [236, 239, 255] : [14, 22, 92];
      for (let i = 0; i < 3; i++) colour[i] += (target[i] - colour[i]) * (still ? 1 : 0.12);
      if (now - pointed > 2500) { aimX = 0.5 + 0.42 * Math.cos(time / 2600); aimY = 0.32 + 0.24 * Math.sin(time / 3400); }
      lightX += (aimX - lightX) * 0.08; lightY += (aimY - lightY) * 0.08;

      // The beam goes down and up again. Rows stay warm for a while after it has passed.
      const scanning = mode === "scan" && !still, turn = (time % 2600) / 1300, beam = scanning ? (turn < 1 ? turn : 2 - turn) * (SIZE + 24) - 12 : -99;
      for (let y = 0; y < SIZE; y++) heat[y] = Math.max(heat[y] * 0.93, scanning ? Math.max(0, 1 - Math.abs(y - beam) / 5) : 0);
      // A result spreads from the middle, and a warning shakes for a moment.
      const wave = since / 3.2, shaking = mode === "danger" && since < 620;
      const [r, g, b] = colour;
      out.fill(0);
      for (let y = 0; y < SIZE; y++) {
        const warm = heat[y], slip = shaking && Math.sin(y * 0.35 + Math.floor(since / 60) * 9) > 0.72 ? Math.round(Math.sin(since + y) * 9) : warm > 0.6 && scanning ? Math.round(Math.sin(y * 1.7 + time / 40) * 2) : 0;
        const dy = y / SIZE - lightY;
        for (let x = 0; x < SIZE; x++) {
          const sx = x - slip;
          if (sx < 0 || sx >= SIZE) continue;
          const shade = source.grey[y * SIZE + sx];
          if (shade < 0.02) continue;
          const dx = x / SIZE - lightX, light = 1.28 - 1.35 * (dx * dx + dy * dy) + warm * 0.9;
          if (shade * light <= BAYER[(y & 7) * 8 + (x & 7)]) continue;
          const reach = Math.hypot(x - SIZE / 2, y - SIZE / 2), edge = mode !== "ready" && mode !== "scan" ? Math.max(0, 1 - Math.abs(reach - wave) / 16) : 0;
          const soaked = mode === "ready" ? 0.1 : mode === "scan" ? 0.12 + warm * 0.8 : reach < wave ? 0.84 : 0.1, mix = Math.min(1, soaked + edge * 0.4), i = (y * SIZE + x) * 4;
          out[i] = baseR + (r - baseR) * mix; out[i + 1] = baseG + (g - baseG) * mix; out[i + 2] = baseB + (b - baseB) * mix; out[i + 3] = 255;
        }
      }
      for (const at of source.halo) {
        const x = at % SIZE, y = (at / SIZE) | 0, flicker = Math.sin(at * 12.9898 + Math.floor(time / 140) * 0.7) * 0.5 + 0.5;
        if (flicker < (mode === "ready" ? 0.4 : 0.15)) continue;
        const drift = Math.round(Math.sin(time / 900 + y * 0.09) * 2) * (x < SIZE / 2 ? -1 : 1), i = (y * SIZE + Math.min(SIZE - 1, Math.max(0, x + drift))) * 4;
        out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255;
      }
      draw!.putImageData(frame, 0, 0);
    }

    const loop = (now: number) => {
      id = requestAnimationFrame(loop);
      if (!visible || now - last < 32) return;
      last = now;
      paint(now);
    };
    const start = () => { source = shades(image); if (still) paint(0); else id = requestAnimationFrame(loop); };
    image.onload = start;
    image.src = "/logo.png";
    redraw.current = still ? () => paint(0) : null;
    const theme = new MutationObserver(() => redraw.current?.());
    theme.observe(document.documentElement, { attributeFilter: ["class"] });

    // Every dot covers a whole number of screen pixels. Anything else turns the pattern into ripples.
    const box = element.parentElement!, fit = () => {
      const ratio = window.devicePixelRatio || 1, times = Math.max(1, Math.round(Math.min(box.clientWidth, box.clientHeight) * ratio / SIZE));
      element.style.width = element.style.height = times * SIZE / ratio + "px";
    };
    const resize = new ResizeObserver(fit);
    resize.observe(box);
    fit();
    const watch = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    watch.observe(element);
    const point = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      if (event.pointerType !== "mouse" || !box.width) return;
      aimX = Math.min(1.2, Math.max(-0.2, (event.clientX - box.left) / box.width)); aimY = Math.min(1.2, Math.max(-0.2, (event.clientY - box.top) / box.height));
      pointed = performance.now();
    };
    if (!still) window.addEventListener("pointermove", point, { passive: true });
    return () => { cancelAnimationFrame(id); watch.disconnect(); resize.disconnect(); theme.disconnect(); window.removeEventListener("pointermove", point); redraw.current = null; image.onload = null; };
  }, []);

  return <div className={className} aria-hidden="true"><canvas ref={canvas} width={SIZE} height={SIZE} /></div>;
}
