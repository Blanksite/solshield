/** A small reader for the docs pages. It knows only what those pages use, and it never outputs HTML. */
export type Inline = string | { type: "strong"; children: Inline[] } | { type: "code"; text: string }
  | { type: "link"; href: string; children: Inline[] } | { type: "swatch"; color: string };
export type CalloutKind = "tip" | "warning" | "note";
export type Block =
  | { type: "heading"; level: 2 | 3; id: string; text: string; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "button"; href: string; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "code"; language: string; text: string }
  | { type: "callout"; kind: CalloutKind; title: string; children: Inline[] }
  | { type: "figure"; src: string; alt: string; width: number; height: number };
export interface Doc { title: string; lead: Inline[]; blocks: Block[] }

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\{(red|amber|green|blue)\}\s?/;
const SAFE_LINK = /^(?:https:\/\/|\/(?!\/)|#)/;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  for (let rest = text; rest;) {
    const match = INLINE.exec(rest);
    if (!match) { out.push(rest); break; }
    if (match.index) out.push(rest.slice(0, match.index));
    const [whole, strong, code, label, href, color] = match;
    if (strong) out.push({ type: "strong", children: parseInline(strong) });
    else if (code) out.push({ type: "code", text: code });
    else if (color) out.push({ type: "swatch", color });
    else {
      if (!SAFE_LINK.test(href)) throw new Error("A docs link must start with https://, / or #: " + href);
      out.push({ type: "link", href, children: parseInline(label) });
    }
    rest = rest.slice(match.index + whole.length);
  }
  return out;
}

export const plain = (nodes: Inline[]): string => nodes.map(node => typeof node === "string" ? node
  : node.type === "code" ? node.text : node.type === "swatch" ? "" : plain(node.children)).join("");

export const slugify = (text: string) => text.toLowerCase().replace(/[’'“”"]/g, "").replace(/[^a-z0-9$]+/g, "-").replace(/\$/g, "").replace(/^-+|-+$/g, "");

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => parseInline(cell.trim()));
const starts = /^(?:#{1,3} |```|> |\||- |\d+\. |!\[)/;

/** `ids` are the heading ids of the English page, so a link to a heading works in every language. */
export function parseDoc(source: string, ids?: string[]): Doc {
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  let title = "", headings = 0;
  for (let at = 0; at < lines.length;) {
    const line = lines[at];
    const take = (keep: (text: string) => boolean) => { const from = at; while (at < lines.length && keep(lines[at])) at++; return lines.slice(from, at); };
    if (!line.trim()) { at++; continue; }
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading) {
      at++;
      if (heading[1].length === 1) { title = heading[2]; continue; }
      const children = parseInline(heading[2]), text = plain(children);
      blocks.push({ type: "heading", level: heading[1].length as 2 | 3, id: ids?.[headings] ?? slugify(text), text, children });
      headings++;
    } else if (line.startsWith("```")) {
      at++;
      const text = take(next => !next.startsWith("```")).join("\n");
      at++;
      blocks.push({ type: "code", language: line.slice(3).trim() || "text", text });
    } else if (line.startsWith("> ")) {
      const [first, ...body] = take(next => next.startsWith(">")).map(next => next.replace(/^>\s?/, ""));
      const mark = /^\[!(tip|warning|note)\] (.+)$/.exec(first);
      if (!mark) throw new Error("A docs callout needs a kind and a title: " + first);
      blocks.push({ type: "callout", kind: mark[1] as CalloutKind, title: mark[2], children: parseInline(body.join(" ")) });
    } else if (line.startsWith("|")) {
      const rows = take(next => next.startsWith("|"));
      blocks.push({ type: "table", head: cells(rows[0]), rows: rows.slice(2).map(cells) });
    } else if (/^(?:- |\d+\. )/.test(line)) {
      const ordered = !line.startsWith("- ");
      const mark = ordered ? /^\d+\. / : /^- /;
      blocks.push({ type: "list", ordered, items: take(next => mark.test(next)).map(next => parseInline(next.replace(mark, ""))) });
    } else if (line.startsWith("![")) {
      const image = /^!\[([^\]]+)\]\((\/\S+) (\d+)x(\d+)\)$/.exec(line);
      if (!image) throw new Error("A docs picture needs a description, a path and a size: " + line);
      at++;
      blocks.push({ type: "figure", alt: image[1], src: image[2], width: Number(image[3]), height: Number(image[4]) });
    } else {
      const children = parseInline([lines[at++], ...take(next => !!next.trim() && !starts.test(next))].join(" "));
      const only = children.length === 1 && typeof children[0] !== "string" && children[0].type === "link" ? children[0] : null;
      blocks.push(only ? { type: "button", href: only.href, children: only.children } : { type: "paragraph", children });
    }
  }
  const lead = blocks[0]?.type === "paragraph" ? blocks.shift() as Extract<Block, { type: "paragraph" }> : null;
  if (!title || !lead) throw new Error("A docs page needs a title and a first sentence.");
  return { title, lead: lead.children, blocks };
}

/** The words of a page, split by heading, for the search box. */
export function searchParts({ title, lead, blocks }: Doc) {
  const parts = [{ id: "", heading: title, text: plain(lead) }];
  for (const block of blocks) {
    if (block.type === "heading") { parts.push({ id: block.id, heading: block.text, text: "" }); continue; }
    const text = block.type === "paragraph" || block.type === "button" ? plain(block.children)
      : block.type === "callout" ? block.title + " " + plain(block.children)
      : block.type === "list" ? block.items.map(plain).join(" ")
      : block.type === "table" ? [block.head, ...block.rows].flat().map(plain).join(" ")
      : block.type === "code" ? block.text : block.alt;
    parts[parts.length - 1].text += " " + text;
  }
  return parts.map(part => ({ ...part, text: part.text.trim() }));
}
