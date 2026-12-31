import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  oxc: { jsx: { runtime: "automatic" } },
  // The standalone MCP package runs its own node:test suite.
  test: { exclude: [...configDefaults.exclude, "packages/mcp-client/test/**"] },
});
