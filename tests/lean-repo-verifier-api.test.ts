import { describe, expect, it } from "vitest";
import { normalizeGithubOwnerRepoInput } from "../src/lib/buildcheck/lean-audit";

describe("Lean 4 Repo Verifier input normalizer", () => {
  it("accepts clean owner/repo slugs and GitHub repository URLs", () => {
    expect(normalizeGithubOwnerRepoInput("Blanksite/solshield")).toBe("Blanksite/solshield");
    expect(normalizeGithubOwnerRepoInput("https://github.com/aeyakovenko/lean-svm")).toBe(
      "aeyakovenko/lean-svm"
    );
    expect(
      normalizeGithubOwnerRepoInput("https://github.com/aeyakovenko/lean-svm-jit.git")
    ).toBe("aeyakovenko/lean-svm-jit");
    expect(
      normalizeGithubOwnerRepoInput(
        "https://github.com/solana-foundation/leanprover-solanalib/tree/main"
      )
    ).toBe("solana-foundation/leanprover-solanalib");
    expect(normalizeGithubOwnerRepoInput("github.com/Blanksite/solshield/")).toBe(
      "Blanksite/solshield"
    );
  });

  it("rejects non-GitHub hosts, credentials, ports, and traversal strings", () => {
    for (const bad of [
      "",
      "   ",
      "https://example.org/owner/repo",
      "https://evil-github.com/owner/repo",
      "https://user:pass@github.com/owner/repo",
      "https://github.com:8443/owner/repo",
      "https://github.com/only-owner",
      "owner/..",
      "owner/.",
      "http://127.0.0.1/owner/repo",
    ]) {
      expect(normalizeGithubOwnerRepoInput(bad)).toBeNull();
    }
  });
});
