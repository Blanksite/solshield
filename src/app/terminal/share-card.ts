import type { VerdictLevel } from "@/lib/wallet-terminal";
import type { Readout } from "./readouts";
import { BAYER, shades, SIZE } from "./statue";

export interface CardText {
  level: VerdictLevel;
  subject: string;
  address: string | null;
  title: string;
  numbers: { value: Readout["value"]; label: string }[];
  points: string[];
  early: string;
  date: string;
  invite: string;
}

/** One flat colour with dark ink, so the answer reads from across a chat. Blue means there is no clear direction. */
const PAPER: Record<VerdictLevel, [paper: string, ink: string]> = {
  danger: ["#ff5424", "#280600"], look: ["#ffb83c", "#2c1800"], clear: ["#3ae2a4", "#002419"],
  info: ["#a3aeff", "#0a1040"], unfinished: ["#a3aeff", "#0a1040"], unused: ["#a3aeff", "#0a1040"],
};
const W = 1200, EDGE = 64, FOOT = 1072;

const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("Picture not loaded"));
  image.src = src;
});

/** Words that fit the width. A single long word, such as a web address, is broken where it has to. */
function wrap(draw: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/)) {
    if (line && draw.measureText(line + " " + word).width <= width) { line += " " + word; continue; }
    if (line) lines.push(line);
    while (draw.measureText(word).width > width) {
      let cut = word.length - 1;
      while (cut > 1 && draw.measureText(word.slice(0, cut)).width > width) cut--;
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    line = word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Two large lines if possible, three smaller ones if not. */
function fitTitle(draw: CanvasRenderingContext2D, text: string, family: string, width: number) {
  let result = { size: 80, lines: [text] };
  for (const [most, sizes] of [[2, [150, 138, 126, 114, 104]], [3, [112, 100, 90, 80]]] as const) for (const size of sizes) {
    draw.font = `400 ${size}px ${family}`;
    draw.letterSpacing = size * -0.045 + "px";
    result = { size, lines: wrap(draw, text, width) };
    if (result.lines.length <= most) return result;
  }
  return result;
}

/** The end of a web address says who owns it, so a long one is shortened at the front. */
function tail(draw: CanvasRenderingContext2D, text: string, width: number): string {
  let shown = text;
  while (shown.length > 8 && draw.measureText(shown).width > width) shown = "…" + shown.slice(shown.startsWith("…") ? 2 : 1);
  return shown;
}

/** Draws the picture people pass on: 1200 × 1200, which every chat and feed shows whole. */
export async function drawCard(card: CardText, page: Element): Promise<Blob> {
  const style = getComputedStyle(page), family = (name: string, rest: string) => (style.getPropertyValue(name).trim() || rest) + ", " + rest;
  // Loading asks for our own font alone. A phone without the fallback font would report an error.
  const own = (name: string) => style.getPropertyValue(name).split(",")[0].trim() || "sans-serif";
  const pixel = family("--pixel", "monospace"), sans = family("--sans", "sans-serif"), mono = family("--mono", "monospace");
  const [logo, venice] = await Promise.all([load("/logo.png"), load("/venice-logo.svg"),
    ...[`400 100px ${own("--pixel")}`, `500 40px ${own("--sans")}`, `500 40px ${own("--mono")}`].map(font => document.fonts.load(font, card.title + card.subject).catch(() => { /* The fallback font still makes a readable picture. */ }))]) as [HTMLImageElement, HTMLImageElement];

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = W;
  const draw = canvas.getContext("2d");
  if (!draw) throw new Error("No canvas");
  const [paper, ink] = PAPER[card.level], wide = W - EDGE * 2;
  const say = (text: string, x: number, y: number, font: string, spacing = 0, align: CanvasTextAlign = "left") => {
    draw.font = font; draw.letterSpacing = spacing + "px"; draw.textAlign = align; draw.fillText(text, x, y);
  };
  draw.fillStyle = paper;
  draw.fillRect(0, 0, W, W);
  draw.fillStyle = ink;
  draw.textBaseline = "alphabetic";

  // Who made it, and what it runs on.
  draw.imageSmoothingQuality = "high";
  draw.drawImage(logo, EDGE, 56, 60, 60);
  say("SolShield", EDGE + 78, 100, `600 40px ${sans}`, -1.4);
  const after = EDGE + 78 + draw.measureText("SolShield").width + 18;
  draw.font = `500 26px ${sans}`; draw.letterSpacing = "-0.4px";
  const early = draw.measureText(card.early).width + 26;
  draw.globalAlpha = 0.16; draw.fillRect(after, 66, early, 42); draw.globalAlpha = 1;
  say(card.early, after + 13, 96, `500 26px ${sans}`, -0.4);
  say("Built in Venice", W - EDGE, 100, `600 40px ${sans}`, -1.4, "right");
  const mark = document.createElement("canvas"), stamp = mark.getContext("2d")!;
  mark.width = mark.height = 104;
  stamp.drawImage(venice, 0, 0, 104, 104);
  stamp.globalCompositeOperation = "source-in";
  stamp.fillStyle = ink;
  stamp.fillRect(0, 0, 104, 104);
  draw.drawImage(mark, W - EDGE - draw.measureText("Built in Venice").width - 70, 60, 52, 52);

  // What was checked, and the answer.
  let y = 214;
  draw.textAlign = "left"; draw.font = `500 38px ${mono}`; draw.letterSpacing = "-1.2px";
  say(tail(draw, card.subject, wide), EDGE, y, `500 38px ${mono}`, -1.2);
  if (card.address) { y += 42; say(card.address, EDGE, y, `500 27px ${mono}`, -0.8); }
  const title = fitTitle(draw, card.title, pixel, wide);
  y += 34;
  for (const line of title.lines) { y += title.size * 0.98; say(line, EDGE, y, `400 ${title.size}px ${pixel}`, title.size * -0.045); }
  y += title.size * 0.34;

  // The statue fills what is left on the right. It dissolves towards the text and is cut off by the footer like a print.
  const source = shades(logo), dot = 3, column = 590, left = EDGE + column;
  if (source) {
    const top = Math.round(Math.max(y + 10, FOOT - 205 * dot)), first = 44;
    for (let row = 0; row < SIZE; row++) for (let at = first; at < SIZE; at++) {
      const shade = source.grey[row * SIZE + at], x = left + (at - first) * dot, down = top + row * dot;
      if (shade < 0.02 || x > W || down > FOOT) continue;
      const dx = at / SIZE - 0.6, dy = row / SIZE - 0.26, light = 1.3 - 1.2 * (dx * dx + dy * dy);
      if (shade * light * Math.min(1, (at - first) / 34) > BAYER[(row & 7) * 8 + (at & 7)]) draw.fillRect(x, down, dot, dot);
    }
  }

  // Big enough to read on a phone first. The numbers only join when there is room for them.
  const room = FOOT - 44 - y, sizes = [44, 41, 38, 35, 32];
  const measure = (size: number) => {
    draw.font = `500 ${size}px ${sans}`; draw.letterSpacing = size * -0.022 + "px";
    const blocks = card.points.map(point => wrap(draw, point, column - 24));
    return { blocks, height: blocks.reduce((sum, lines) => sum + lines.length * size * 1.24, 0) + (blocks.length - 1) * size * 0.72 };
  };
  const NUMBERS = 150, withNumbers = card.numbers.length > 0 && measure(38).height + NUMBERS <= room, free = room - (withNumbers ? NUMBERS : 0);
  if (withNumbers) {
    let x = EDGE;
    for (const { value, label } of card.numbers) {
      draw.font = `400 72px ${pixel}`; draw.letterSpacing = "-2px";
      const size = draw.measureText(value).width;
      draw.font = `500 32px ${sans}`; draw.letterSpacing = "-0.7px";
      const need = Math.max(size, draw.measureText(label).width);
      if (x > EDGE && x + need > EDGE + column) break;
      say(value, x, y + 66, `400 72px ${pixel}`, -2);
      say(label, x, y + 110, `500 32px ${sans}`, -0.7);
      x += need + 48;
    }
    y += NUMBERS;
  }
  const size = sizes.find(item => measure(item).height <= free) ?? sizes[sizes.length - 1];
  for (const lines of measure(size).blocks) {
    for (const line of lines) { y += size * 1.24; say(line, EDGE, y, `500 ${size}px ${sans}`, size * -0.022); }
    y += size * 0.72;
  }

  // Anyone can fake a picture, so it sends people to check for themselves.
  draw.fillRect(0, FOOT, W, W - FOOT);
  draw.fillStyle = paper;
  say(card.invite, EDGE, FOOT + 79, `600 40px ${sans}`, -1.2);
  say(card.date, W - EDGE, FOOT + 79, `500 32px ${sans}`, -0.6, "right");

  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("No picture")), "image/png"));
}
