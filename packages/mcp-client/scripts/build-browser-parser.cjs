// Run from the SolShield source tree after changing the Browser Guard parser.
const { buildSync } = require("esbuild");
const path = require("node:path");
const pkg = path.resolve(__dirname, "..");
buildSync({
  stdin: {
    contents: [
      'export { inspectEvmRpcRequest } from "./evm-tx-parser";',
      'export { PERMIT2_SINGLETON, isValidEvmAddress, normalizeEvmAddress } from "./evm-security";',
    ].join("\n"),
    resolveDir: path.resolve(pkg, "../../src/lib"),
  },
  outfile: path.join(pkg, "browser-parser.js"),
  bundle: true,
  platform: "neutral",
  format: "esm",
  target: "es2022",
  banner: { js: "// Generated from the shared SolShield Browser Guard parser. See scripts/build-browser-parser.cjs." },
});
