// Build from the repository root. No network requests are allowed from this file.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { build } from "esbuild";
const folder = "public/bisik-assets/";
const encode = (path) => readFileSync(path).toString("base64");
const hash = (s) => "'sha256-" + createHash("sha256").update(s).digest("base64") + "'";
const { outputFiles } = await build({
  entryPoints: [folder + "app.mjs"],
  bundle: true,
  write: false,
  minify: true,
  platform: "browser",
  target: "es2022",
  format: "iife",
  external: ["/bisik-assets/venice.js"],
});
const js = outputFiles[0].text;
const style = readFileSync(folder + "style.css", "utf8").replace(
  "/evidence/geist.woff2",
  "data:font/woff2;base64," + encode("public/evidence/geist.woff2"),
);
const csp =
  "default-src 'none'; connect-src 'none'; script-src " +
  hash(js) +
  "; style-src " +
  hash(style) +
  "; font-src data:; img-src data:; base-uri 'none'; form-action 'none'";
const html = readFileSync(folder + "index.html", "utf8")
  .replace('<html lang="id"', '<html data-offline lang="id"')
  .replace(
    /<meta http-equiv="Content-Security-Policy"[^>]*>/,
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
  )
  .replaceAll("/logo.png", "data:image/png;base64," + encode("public/logo.png"))
  .replace(/<link rel="stylesheet"[^>]+>/, () => "<style>" + style + "</style>")
  .replace(/<script type="module"[^>]+><\/script>/, () => "<script>" + js + "</script>");
if (!html.includes("data-offline") || !html.includes("<script>") || !html.includes("<style>"))
  throw Error("Offline template changed");
writeFileSync(process.argv[2] || "Bisik.html", html);
