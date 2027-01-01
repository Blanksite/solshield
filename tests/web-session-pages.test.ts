import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { config } from "@/middleware";

const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : [path];
});

/* A page that isn't in the middleware gets no session cookie, and then our own guard turns its requests away. */
describe("pages that call our API", () => {
  const callers = new Set(files("src/app").filter(path => path.endsWith(".tsx") && /["'`]\/api\//.test(readFileSync(path, "utf8")))
    .map(path => `/${path.split(/[\\/]/)[2]}`).filter(page => !page.endsWith(".tsx")));
  it("finds them", () => expect([...callers]).toContain("/before-you-run"));
  for (const page of callers) it(page, () => expect(config.matcher.some(route => route === page || route.startsWith(`${page}/`))).toBe(true));
});
