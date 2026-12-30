import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { docIcons } from "../src/lib/docs/icons";
import { parseDoc, parseInline, searchParts, type Block, type Inline } from "../src/lib/docs/markdown";
import { docGroups, docHref, docPages } from "../src/lib/docs/nav";
import { findInDocs } from "../src/lib/docs/search";
import { docsSearchFile } from "../src/lib/docs/search-file";
import { docWord, docWords } from "../src/lib/docs/words";
import { ANSWERS_PER_ADDRESS, IMAGES_PER_ADDRESS, TRAILS_PER_ADDRESS } from "../src/lib/terminal-quota";
import { FREE_MONITOR_LIMIT } from "../src/lib/detox-monitor/preferences";

const folder = "src/content/docs/";
const read = (slug: string, lang = "en") => readFileSync(folder + lang + "/" + slug + ".md", "utf8");
const docs = new Map(docPages.map(page => [docHref(page.slug), { page, doc: parseDoc(read(page.slug)) }]));

function links(nodes: Inline[]): string[] {
  return nodes.flatMap(node => typeof node === "string" ? [] : node.type === "link" ? [node.href] : node.type === "strong" ? links(node.children) : []);
}
const allLinks = (block: Block): string[] => block.type === "button" ? [block.href] : block.type === "list" ? block.items.flatMap(links)
  : block.type === "table" ? [block.head, ...block.rows].flat().flatMap(links) : "children" in block ? links(block.children) : [];

describe("docs", () => {
  it("has one page, one icon and one menu line for every file", () => {
    const files = readdirSync(folder + "en").map(name => name.replace(".md", "")).sort();
    expect(docPages.map(page => page.slug).sort()).toEqual(files);
    expect(Object.keys(docIcons).sort()).toEqual(files);
    for (const { page, doc } of docs.values()) expect(doc.title).toBe(page.title);
  });

  it("has a route for every page and a fresh search list for every language", () => {
    // Plain folders on purpose: a [slug] route costs a server function, and the hosting plan allows twelve.
    for (const { slug } of docPages) expect(readFileSync("src/app" + docHref(slug) + "/page.tsx", "utf8"), slug).toContain('<DocArticle slug="' + slug + '" />');
    for (const lang of ["en", "id", "nl", "fr"] as const) expect(readFileSync("public/docs-search/" + lang + ".json", "utf8") === docsSearchFile(lang), "Run npm run docs:search").toBe(true);
  });

  it("only links to pages, headings and pictures that exist", () => {
    for (const [href, { doc }] of docs) {
      const headings = doc.blocks.flatMap(block => block.type === "heading" ? [block.id] : []);
      expect(new Set(headings).size, href).toBe(headings.length);
      for (const link of [...links(doc.lead), ...doc.blocks.flatMap(allLinks)]) {
        const [path, id] = link.split("#");
        if (!path.startsWith("/docs")) continue;
        const target = docs.get(path);
        expect(target, href + " → " + link).toBeDefined();
        if (id) expect(target!.doc.blocks.some(block => block.type === "heading" && block.id === id), href + " → " + link).toBe(true);
      }
      for (const block of doc.blocks) if (block.type === "figure") expect(existsSync("public" + block.src), block.src).toBe(true);
    }
  });

  it("states the limits that the code really uses", () => {
    const limits = read("networks-and-limits");
    for (const line of [ANSWERS_PER_ADDRESS + " AI answers", IMAGES_PER_ADDRESS + " screenshots", TRAILS_PER_ADDRESS + " money trails"]) expect(limits).toContain("- " + line);
    expect(FREE_MONITOR_LIMIT).toBe(2);
    expect(read("wallet-detox")).toContain("You can watch two wallets for free.");
  });

  it("names every tool of the MCP server", () => {
    const named = [...read("mcp").matchAll(/^\| `(solshield_\w+)`/gm)].map(match => match[1]).sort();
    const real = [...new Set([...readFileSync("src/app/api/mcp/route.ts", "utf8").matchAll(/"(solshield_[a-z0-9_]+)"/g)].map(match => match[1]))].sort();
    expect(named).toEqual(real);
  });

  it("never promises that something is safe, and never asks for a phrase", () => {
    for (const { page } of docs.values()) {
      const text = read(page.slug);
      expect(text, page.slug).not.toMatch(/guarantee|100% safe|risk-free|will get your money back/i);
      expect(text, page.slug).not.toMatch(/(?:enter|send us|give us) your (?:recovery|seed) phrase/i);
    }
  });

  it.each(["id", "nl", "fr"] as const)("says the same in %s as in English", lang => {
    expect(readdirSync(folder + lang).sort()).toEqual(readdirSync(folder + "en").sort());
    for (const { page, doc } of docs.values()) {
      const ids = doc.blocks.flatMap(block => block.type === "heading" ? [block.id] : []), copy = parseDoc(read(page.slug, lang), ids), where = lang + "/" + page.slug;
      expect(copy.title, where).toBe(docWord(lang, page.title));
      const shape = ({ blocks }: typeof doc) => blocks.map(block => block.type === "list" ? block.type + block.items.length : block.type === "table" ? "table" + block.head.length + "x" + block.rows.length
        : block.type === "heading" ? "heading" + block.level + block.id : block.type === "figure" ? block.src + block.width + block.height : block.type === "callout" ? block.kind : block.type);
      expect(shape(copy), where).toEqual(shape(doc));
      const targets = (one: typeof doc) => [...links(one.lead), ...one.blocks.flatMap(allLinks)].sort();
      expect(targets(copy), where).toEqual(targets(doc));
      const programs = (one: typeof doc) => one.blocks.flatMap(block => block.type === "code" && block.language !== "text" ? [block.text] : []);
      expect(programs(copy), where).toEqual(programs(doc));
      const numbers = (text: string) => (text.replace(/\]\([^)]*\)/g, "").match(/\d+/g) ?? []).sort();
      expect(numbers(read(page.slug, lang)), where).toEqual(numbers(read(page.slug)));
    }
  });

  it("leaves the token out for now", () => {
    for (const lang of ["en", "id", "nl", "fr"]) for (const { page } of docs.values()) expect(read(page.slug, lang), lang + "/" + page.slug).not.toMatch(/\$SHIELD|\]\(\/shield/);
  });

  it("has the menu and buttons in all four languages", () => {
    for (const text of [...docGroups.flatMap(group => [group.title, ...group.pages.flatMap(page => [page.title, page.about])])]) expect(docWords[text], text).toHaveLength(3);
    const screens = ["DocsShell", "DocContents", "DocArticle", "CopyButtons"].map(name => readFileSync("src/components/docs/" + name + ".tsx", "utf8")).join("\n");
    const used = [...screens.matchAll(/<DocWord text="([^"]+)"|docWord\(lang, "([^"]+)"\)|\? "([^"]+)" : "([^"]+)"\} \/>/g)].flatMap(match => match.slice(1).filter(Boolean));
    expect(used.length).toBeGreaterThan(8);
    for (const text of used) expect(docWords[text], text).toBeDefined();
    expect(docWord("id", "Search the docs")).toBe("Cari di panduan");
    expect(docWord("en", "Search the docs")).toBe("Search the docs");
  });

  it("finds a section by its words, and nothing for nonsense", () => {
    const index = [...docs.values()].flatMap(({ page, doc }) => searchParts(doc).map(part => ({ slug: page.slug, page: doc.title, ...part })));
    expect(findInDocs(index, "drained")[0].slug).toBe("after-a-theft");
    expect(findInDocs(index, "follow the money")[0]).toMatchObject({ slug: "wallet-terminal", id: "follow-the-money" });
    expect(findInDocs(index, "CURSOR")[0].slug).toBe("mcp");
    expect(findInDocs(index, "zzqx")).toEqual([]);
    expect(findInDocs(index, "   ")).toEqual([]);
  });
});

describe("docs reader", () => {
  it("reads text without ever making HTML", () => {
    expect(parseInline("a **b** `c` [d](/e) <img>")).toEqual(["a ", { type: "strong", children: ["b"] }, " ", { type: "code", text: "c" }, " ", { type: "link", href: "/e", children: ["d"] }, " <img>"]);
    expect(() => parseInline("[x](javascript:alert)")).toThrow();
    expect(() => parseInline("[x](//evil.example)")).toThrow();
  });

  it("keeps the English heading ids in a translation", () => {
    const doc = parseDoc("# Judul\nKalimat.\n\n## Ikuti uangnya\nTeks.", ["follow-the-money"]);
    expect(doc.blocks[0]).toMatchObject({ type: "heading", id: "follow-the-money", text: "Ikuti uangnya" });
  });
});
