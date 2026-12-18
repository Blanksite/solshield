import { afterEach, describe, expect, it, vi } from "vitest";
import { remoteLeansolLabel, resolveRemoteLeansolWorkerOrigin } from "../leansol-simulator";

describe("LeanSol worker selection", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not fall back to a retired host on Vercel", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("LEANSOL_REMOTE_URL", "");
    expect(resolveRemoteLeansolWorkerOrigin()).toBeNull();
  });

  it("reports the configured worker and prevents forwarding loops", () => {
    const origin = "https://leansol.sol-shield.xyz";
    vi.stubEnv("LEANSOL_REMOTE_URL", origin + "/");
    expect(resolveRemoteLeansolWorkerOrigin("sol-shield.xyz")).toBe(origin);
    expect(remoteLeansolLabel(origin)).toBe("sumopod-linux-x86_64");
    expect(remoteLeansolLabel("https://example.org")).toBe("remote-linux-x86_64");
    expect(resolveRemoteLeansolWorkerOrigin("leansol.sol-shield.xyz")).toBeNull();
    expect(resolveRemoteLeansolWorkerOrigin("sol-shield.xyz", true)).toBeNull();
  });

  it.each(["http://worker.example", "https://user@worker.example", "invalid"])(
    "rejects unsuitable origins (%s)", (url) => {
      vi.stubEnv("LEANSOL_REMOTE_URL", url);
      expect(resolveRemoteLeansolWorkerOrigin()).toBeNull();
    }
  );
});
