import { spawn } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../../app/api/mcp/route";

describe("SolShield MCP v1.2.0 (11 tools + stdio bridge)", () => {
  it("lists all 11 security & forensics tools via /api/mcp", async () => {
    const req = new NextRequest("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const res = await mcpPost(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    const names = (json.result?.tools ?? []).map((t: { name: string }) => t.name);
    expect(names).toHaveLength(11);
    expect(names).toContain("solshield_trace_tx");
    expect(names).toContain("solshield_check_eip7702");
    expect(names).toContain("solshield_verify_lean4_repo");
    expect(names).toContain("solshield_check_shield_tier");
    expect(names).toContain("solshield_simulate_lean");
  });

  it("completes initialize and ping handshake over stdio in mcp-server/bin/solshield-mcp.mjs", async () => {
    const binPath = path.resolve(
      process.cwd(),
      "mcp-server",
      "bin",
      "solshield-mcp.mjs"
    );
    const lines = await new Promise<string[]>((resolve, reject) => {
      const child = spawn(process.execPath, [binPath], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (chunk) => {
        out += chunk.toString("utf8");
        const found = out.trim().split(/\r?\n/).filter(Boolean);
        if (found.length >= 2) {
          child.kill();
          resolve(found);
        }
      });
      child.on("error", reject);
      setTimeout(() => {
        child.kill();
        resolve(out.trim().split(/\r?\n/).filter(Boolean));
      }, 4000);

      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) +
          "\n"
      );
      child.stdin.write(
        JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }) + "\n"
      );
      child.stdin.end();
    });

    expect(lines.length).toBeGreaterThanOrEqual(2);
    const initResp = JSON.parse(lines[0]);
    const pingResp = JSON.parse(lines[1]);
    expect(initResp.result?.serverInfo?.name).toBe("@usesolshield/mcp");
    expect(pingResp.id).toBe(2);
    expect(pingResp.result).toEqual({});
  });
});
