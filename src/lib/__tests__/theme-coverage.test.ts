import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function collectPageFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectPageFiles(full, out);
    else if (entry.name === "page.tsx") out.push(full);
  }
  return out;
}

function readWithDirectImports(
  filePath: string,
  root: string,
  depth = 2,
  visited = new Set<string>()
): string {
  if (visited.has(filePath)) return "";
  visited.add(filePath);
  const src = fs.readFileSync(filePath, "utf8");
  if (depth <= 0) return src;
  let combined = src;
  const rx = /from\s+["']((?:@\/|\.\.?\/)[^"']+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(src)) !== null) {
    const spec = match[1];
    const resolvedBase = spec.startsWith("@/")
      ? path.join(root, "src", spec.slice(2))
      : path.resolve(path.dirname(filePath), spec);
    const candidates = [
      resolvedBase,
      `${resolvedBase}.tsx`,
      `${resolvedBase}.ts`,
      path.join(resolvedBase, "index.tsx"),
    ];
    for (const cand of candidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        combined +=
          "\n" + readWithDirectImports(cand, root, depth - 1, visited);
        break;
      }
    }
  }
  return combined;
}

describe("Universal Dark & Light Theme Coverage", () => {
  it("ensures every non-redirect page in src/app has a ThemeToggleButton and Dark/Light theme styling", () => {
    const root = process.cwd();
    const pages = collectPageFiles(path.join(root, "src", "app"));
    expect(pages.length).toBeGreaterThanOrEqual(20);

    const missingToggle: string[] = [];
    const missingLightStyles: string[] = [];

    for (const page of pages) {
      const rel = path.relative(root, page).replace(/\\/g, "/");
      const raw = fs.readFileSync(page, "utf8");
      if (/\bredirect\s*\(/.test(raw)) continue;

      // A section can keep its header in a layout. The root layout has the theme script for every page, so it proves nothing.
      let combined = readWithDirectImports(page, root);
      for (let dir = path.dirname(page); dir !== path.join(root, "src", "app"); dir = path.dirname(dir)) {
        const layout = path.join(dir, "layout.tsx");
        if (fs.existsSync(layout)) combined += "\n" + readWithDirectImports(layout, root);
      }
      const hasToggle = /ThemeToggleButton|solshield_theme_v3|data-theme-toggle/.test(
        combined
      );
      const hasLightStyling =
        /solshield-subpage|darkMode\s*\?|html:not\(\.dark\)|html\.dark|bg-\[var\(--bg-obsidian\)\]/.test(
          combined
        );

      if (!hasToggle) missingToggle.push(rel);
      if (!hasLightStyling) missingLightStyles.push(rel);
    }

    expect(missingToggle).toEqual([]);
    expect(missingLightStyles).toEqual([]);
  });
});
