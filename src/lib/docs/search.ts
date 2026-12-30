import type { DocSlug } from "./nav";

export interface SearchPart { slug: DocSlug; page: string; id: string; heading: string; text: string }
export interface SearchHit extends SearchPart { snippet: string }

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function around(text: string, word: string) {
  const at = fold(text).indexOf(word);
  const from = at > 70 ? text.lastIndexOf(" ", at - 40) + 1 : 0;
  const cut = text.slice(from, from + 130);
  return (from ? "… " : "") + (from + 130 < text.length ? cut.slice(0, cut.lastIndexOf(" ")) + " …" : cut);
}

/** Every word must be in the section. A word in the heading counts for more than one in the text. */
export function findInDocs(parts: SearchPart[], words: string): SearchHit[] {
  const wanted = fold(words).split(/\s+/).filter(Boolean).slice(0, 8);
  if (!wanted.length) return [];
  return parts.map((part, order) => {
    const heading = fold(part.heading), page = fold(part.page), text = fold(part.text);
    let points = 0;
    for (const word of wanted) {
      const here = (heading.includes(word) ? 6 : 0) + (page.includes(word) ? 3 : 0) + (text.includes(word) ? 1 : 0);
      if (!here) return null;
      points += here;
    }
    return { part, order, points: points + (part.id ? 0 : 1) };
  }).filter(hit => hit !== null).sort((a, b) => b.points - a.points || a.order - b.order).slice(0, 12)
    .map(({ part }) => ({ ...part, snippet: around(part.text, wanted.find(word => fold(part.text).includes(word)) ?? "") }));
}
