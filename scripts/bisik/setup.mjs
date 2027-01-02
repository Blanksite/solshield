// Keep the optional browser verification SDK out of unrelated builds.
import { execFileSync } from "node:child_process";
if (process.env.BISIK_VENICE_MODEL) {
  const cwd = new URL(".", import.meta.url);
  for (const args of [
    ["ci", "--ignore-scripts", "--no-audit", "--no-fund"],
    ["run", "build"],
  ])
    execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, stdio: "inherit" });
}
