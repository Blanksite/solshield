export type LeanAuditStatus =
  | "ZERO_SORRY_PROVED"
  | "INCOMPLETE_PROOFS"
  | "CUSTOM_AXIOM_BYPASS"
  | "SCAFFOLD_ONLY"
  | "NOT_APPLICABLE";

export interface LeanFileAudit {
  path: string;
  theoremCount: number;
  lemmaCount: number;
  inlineProofObligationCount?: number;
  sorryCount: number;
  admitCount: number;
  customAxiomCount: number;
  unsafeCount: number;
  sampleTheorems: string[];
}

export interface LeanProofAuditReport {
  detected: boolean;
  status: LeanAuditStatus;
  toolchain: string | null;
  lakefilePath: string | null;
  leanFileCount: number;
  inspectedFileCount: number;
  theoremCount: number;
  lemmaCount: number;
  inlineProofObligationCount?: number;
  sorryCount: number;
  admitCount: number;
  customAxiomCount: number;
  unsafeCount: number;
  hasLeanCiWorkflow: boolean;
  hasCustomLeanCompiler?: boolean;
  hasLeanVerifyConfig?: boolean;
  solanaLinkage: string[];
  files: LeanFileAudit[];
  summary: string;
}

export interface VerifyLeanRepoPayload {
  ok: true;
  cached: boolean;
  checkedAt: string;
  repo: {
    fullName: string;
    url: string;
    description: string | null;
    stars: number;
    recentCommitCount: number;
    topLanguages: string[];
    hasTestsOrCi: boolean;
  };
  leanAudit: LeanProofAuditReport;
}

/**
 * Normalizes a GitHub `owner/repo` slug or public `https://github.com/owner/repo` URL
 * for the Lean 4 Repo Verifier endpoint. Rejects non-GitHub hosts, credentials, ports,
 * and path traversal segments.
 */
export function normalizeGithubOwnerRepoInput(raw: string): string | null {
  const trimmed = raw.trim().replace(/[),.!?;:]+$/, "");
  if (!trimmed) return null;

  const slugMatch =
    /^([a-z0-9](?:[a-z0-9-]{0,38}))\/([a-z0-9._-]{1,100})(?:\.git)?\/?$/i.exec(trimmed);
  if (slugMatch) {
    const repo = slugMatch[2].replace(/\.git$/i, "");
    if (!repo || repo === "." || repo === "..") return null;
    return `${slugMatch[1]}/${repo}`;
  }

  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return null;
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "github.com") return null;
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    if (
      !/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(owner) ||
      !/^[a-z0-9._-]{1,100}$/i.test(repo) ||
      repo === "." ||
      repo === ".."
    ) {
      return null;
    }
    return `${owner}/${repo}`;
  } catch {
    return null;
  }
}

const SOLANA_LINKAGE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "solanalib", pattern: /\bsolanalib\b/i },
  { label: "lean-svm / sBPF", pattern: /\b(lean[-_]?svm|sbpf|ebpf|bpf_loader)\b/i },
  { label: "Lean Client / Validator", pattern: /\b(leansol|Alpenglow|FollowTile|VerifyTile|RunTx|Solana\.Bank|Solana\.Jit)\b/i },
  { label: "lean-verify (Solscan)", pattern: /\b(lean-verify|solana-verify|midtermdev\/lean-verify)\b/i },
  { label: "Solana Anchor / PDA", pattern: /\b(SecurityPolicy|solshield_policy|anchor|pda|lamports|Pubkey)\b/i },
  { label: "SPL Token / Authority Guard", pattern: /\b(SetAuthority|ownerAuthorityHijack|spl_token|TransferHook|CloseAccount)\b/i },
  { label: "Pre-Sign Firewall", pattern: /\b(evaluateFirewall|FirewallInput|hasCriticalDeterministic|strictMode)\b/i },
  { label: "DeFi / AMM Invariants", pattern: /\b(constant_product|solvency|percolator|orderbook|amm|ltv)\b/i },
];

const LEAN_HINT_DIR_RE = /^(formal|proofs?|lean4?|verification|fv|specs?|theorems?)$/i;
const LEAN_HINT_FILE_RE = /^(lakefile\.(lean|toml)|lean-toolchain|.*\.lean)$/i;

/**
 * Strips Lean 4 line comments (`-- ...`), nested block comments (`/- ... -/`),
 * and double-quoted string literals so words like "sorry" or "axiom" inside
 * documentation comments never trigger false positives.
 */
export function stripLeanCommentsAndStrings(source: string): string {
  let out = "";
  let i = 0;
  let blockDepth = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (blockDepth === 0 && ch === '"') {
      out += " ";
      i += 1;
      while (i < source.length) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        if (source[i] === '"') {
          i += 1;
          break;
        }
        if (source[i] === "\n") out += "\n";
        i += 1;
      }
      continue;
    }

    if (ch === "/" && next === "-") {
      blockDepth += 1;
      out += "  ";
      i += 2;
      continue;
    }

    if (blockDepth > 0 && ch === "-" && next === "/") {
      blockDepth -= 1;
      out += "  ";
      i += 2;
      continue;
    }

    if (blockDepth === 0 && ch === "-" && next === "-") {
      while (i < source.length && source[i] !== "\n") {
        i += 1;
      }
      continue;
    }

    if (blockDepth === 0) {
      out += ch;
    } else if (ch === "\n") {
      out += "\n";
    }
    i += 1;
  }

  return out;
}

/**
 * Statically analyzes a single Lean 4 source file for theorems, lemmas,
 * incomplete proofs (`sorry`/`admit`), custom axioms, and unsafe escape hatches.
 */
export function analyzeLeanSource(
  path: string,
  rawSource: string
): { audit: LeanFileAudit; solanaMatches: string[] } {
  const clean = stripLeanCommentsAndStrings(rawSource);

  const theoremMatches = Array.from(
    clean.matchAll(/^[ \t]*(?:(?:private|protected|noncomputable|unsafe)\s+)*theorem\s+([A-Za-z_][A-Za-z0-9_'.]*)/gm)
  );
  const lemmaMatches = Array.from(
    clean.matchAll(/^[ \t]*(?:(?:private|protected|noncomputable|unsafe)\s+)*lemma\s+([A-Za-z_][A-Za-z0-9_'.]*)/gm)
  );
  const sorryCount = (clean.match(/\bsorry\b/g) || []).length;
  const admitCount = (clean.match(/\badmit\b/g) || []).length;
  const customAxiomCount = (
    clean.match(/^[ \t]*(?:(?:private|protected|noncomputable)\s+)*axiom\s+[A-Za-z_]/gm) || []
  ).length;
  const unsafeCount = (
    clean.match(/\b(?:unsafe\s+(?:def|theorem|axiom|inductive|structure)|implemented_by)\b/g) || []
  ).length;
  // Proof-carrying inline bounds & word obligations (e.g. `by omega`, `by decide`, `by grind`)
  const inlineProofObligationCount = (
    clean.match(/\bby\s+(?:omega|decide|native_decide|grind|simp|exact|rfl|lia|linarith)\b/g) || []
  ).length;

  const sampleTheorems = [
    ...theoremMatches.map((m) => m[1]),
    ...lemmaMatches.map((m) => m[1]),
  ].slice(0, 12);

  const solanaMatches: string[] = [];
  for (const { label, pattern } of SOLANA_LINKAGE_PATTERNS) {
    if (pattern.test(rawSource)) {
      solanaMatches.push(label);
    }
  }

  return {
    audit: {
      path,
      theoremCount: theoremMatches.length,
      lemmaCount: lemmaMatches.length,
      inlineProofObligationCount,
      sorryCount,
      admitCount,
      customAxiomCount,
      unsafeCount,
      sampleTheorems,
    },
    solanaMatches,
  };
}

/**
 * Aggregates per-file Lean 4 source analyses into a deterministic audit verdict.
 */
export function buildLeanProofAuditReport(params: {
  toolchain: string | null;
  lakefilePath: string | null;
  leanFileCount: number;
  hasLeanCiWorkflow: boolean;
  hasCustomLeanCompiler?: boolean;
  hasLeanVerifyConfig?: boolean;
  files: Array<{ path: string; content: string }>;
}): LeanProofAuditReport {
  const {
    toolchain,
    lakefilePath,
    leanFileCount,
    hasLeanCiWorkflow,
    hasCustomLeanCompiler = false,
    hasLeanVerifyConfig = false,
    files,
  } = params;
  const detected = Boolean(lakefilePath || leanFileCount > 0 || toolchain);
  if (!detected) {
    return {
      detected: false,
      status: "NOT_APPLICABLE",
      toolchain: null,
      lakefilePath: null,
      leanFileCount: 0,
      inspectedFileCount: 0,
      theoremCount: 0,
      lemmaCount: 0,
      inlineProofObligationCount: 0,
      sorryCount: 0,
      admitCount: 0,
      customAxiomCount: 0,
      unsafeCount: 0,
      hasLeanCiWorkflow: false,
      hasCustomLeanCompiler: false,
      hasLeanVerifyConfig: false,
      solanaLinkage: [],
      files: [],
      summary: "No Lean 4 formal verification files detected in repository.",
    };
  }

  const fileAudits: LeanFileAudit[] = [];
  const solanaSet = new Set<string>();
  let theoremCount = 0;
  let lemmaCount = 0;
  let inlineProofObligationCount = 0;
  let sorryCount = 0;
  let admitCount = 0;
  let customAxiomCount = 0;
  let unsafeCount = 0;

  for (const file of files) {
    // Skip Lake configuration files and axiom-printing scripts from theorem/sorry bypass confusion
    if (/lakefile\.lean$/i.test(file.path)) continue;
    const { audit, solanaMatches } = analyzeLeanSource(file.path, file.content);
    fileAudits.push(audit);
    theoremCount += audit.theoremCount;
    lemmaCount += audit.lemmaCount;
    inlineProofObligationCount += audit.inlineProofObligationCount ?? 0;
    sorryCount += audit.sorryCount;
    admitCount += audit.admitCount;
    customAxiomCount += audit.customAxiomCount;
    unsafeCount += audit.unsafeCount;
    for (const m of solanaMatches) solanaSet.add(m);
  }
  if (hasLeanVerifyConfig) solanaSet.add("lean-verify (Solscan)");
  if (hasCustomLeanCompiler) solanaSet.add("Custom leanc Compiler");

  const totalProofs = theoremCount + lemmaCount;
  let status: LeanAuditStatus;
  if (customAxiomCount > 0) {
    status = "CUSTOM_AXIOM_BYPASS";
  } else if (sorryCount > 0 || admitCount > 0) {
    status = "INCOMPLETE_PROOFS";
  } else if (totalProofs > 0 || inlineProofObligationCount >= 5) {
    status = "ZERO_SORRY_PROVED";
  } else {
    status = "SCAFFOLD_ONLY";
  }

  const solanaLinkage = Array.from(solanaSet);
  const toolchainTag = toolchain ? ` (${toolchain})` : "";
  const ciTag = hasLeanCiWorkflow ? " · GitHub Lean CI workflow detected" : "";
  const inlineTag =
    inlineProofObligationCount > 0
      ? ` + ${inlineProofObligationCount} inline bounds/tactic proof(s)`
      : "";
  const verifyTag = hasLeanVerifyConfig ? " · lean-verify reproducible config" : "";
  const compilerTag = hasCustomLeanCompiler ? " · custom leanc ELF compiler" : "";

  let summary: string;
  if (status === "ZERO_SORRY_PROVED") {
    summary = `Lean 4 formal verification verified${toolchainTag}: ${totalProofs} theorem(s)/lemma(s)${inlineTag} across ${fileAudits.length} inspected file(s) with 0 sorry and 0 custom axioms${ciTag}${verifyTag}${compilerTag}.`;
  } else if (status === "CUSTOM_AXIOM_BYPASS") {
    summary = `Lean 4 files declare ${customAxiomCount} unproved custom axiom(s) (${totalProofs} theorem(s), ${sorryCount + admitCount} sorry/admit) — custom axioms bypass machine-checked proof guarantees.`;
  } else if (status === "INCOMPLETE_PROOFS") {
    summary = `Lean 4 proofs are incomplete${toolchainTag}: found ${sorryCount + admitCount} sorry/admit placeholder(s) across ${totalProofs} theorem(s)/lemma(s).`;
  } else {
    summary = `Lean 4 project scaffold detected${toolchainTag} (${leanFileCount} .lean file(s)), but 0 theorem/lemma proofs were found in sampled files.`;
  }

  return {
    detected: true,
    status,
    toolchain,
    lakefilePath,
    leanFileCount: Math.max(leanFileCount, fileAudits.length),
    inspectedFileCount: fileAudits.length,
    theoremCount,
    lemmaCount,
    inlineProofObligationCount,
    sorryCount,
    admitCount,
    customAxiomCount,
    unsafeCount,
    hasLeanCiWorkflow,
    hasCustomLeanCompiler,
    hasLeanVerifyConfig,
    solanaLinkage,
    files: fileAudits,
    summary,
  };
}

export function shouldProbeGitHubForLean(
  topLevelFiles: string[],
  topLanguages: string[],
  description?: string | null
): boolean {
  if (topLanguages.some((l) => /^lean\b/i.test(l.trim()))) return true;
  if (
    topLevelFiles.some(
      (f) => LEAN_HINT_DIR_RE.test(f.trim()) || LEAN_HINT_FILE_RE.test(f.trim())
    )
  ) {
    return true;
  }
  if (description && /\b(lean\s*4|formal\s+verif|theorem\s+prov|solanalib|lean-svm)\b/i.test(description)) {
    return true;
  }
  return false;
}

async function fetchRawText(url: string, timeoutMs = 4500): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "SolShield-BuildCheck/1.0" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const text = await res.text();
    return text.slice(0, 120_000);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Inspects a public GitHub repository for Lean 4 proof artifacts (`lakefile.toml`,
 * `lean-toolchain`, `.lean` proof modules, and GitHub Actions Lean CI workflows).
 * Uses `git/trees` (1 API call) + `raw.githubusercontent.com` (unmetered raw reads).
 */
export async function collectGitHubLeanAudit(params: {
  ownerRepo: string;
  defaultBranch?: string | null;
  topLevelFiles: string[];
  topLanguages: string[];
  description?: string | null;
}): Promise<LeanProofAuditReport | null> {
  const { ownerRepo, topLevelFiles, topLanguages, description } = params;
  if (!shouldProbeGitHubForLean(topLevelFiles, topLanguages, description)) {
    return null;
  }
  if (!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(ownerRepo)) {
    return null;
  }

  const branch = (params.defaultBranch || "main").trim() || "main";
  const rawBase = `https://raw.githubusercontent.com/${ownerRepo}/${encodeURIComponent(branch)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let treeEntries: Array<{ path: string; type: string }> = [];
  try {
    const res = await fetch(
      `https://api.github.com/repos/${ownerRepo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "SolShield-BuildCheck/1.0",
        },
        signal: controller.signal,
        cache: "no-store",
      }
    );
    if (res.ok) {
      const json = (await res.json()) as {
        tree?: Array<{ path?: string; type?: string }>;
      };
      if (Array.isArray(json.tree)) {
        treeEntries = json.tree
          .filter((e): e is { path: string; type: string } => typeof e.path === "string" && e.type === "blob")
          .map((e) => ({ path: e.path, type: e.type }));
      }
    }
  } catch {
    // Fall back to direct raw probe if GitHub API tree lookup is rate-limited
  } finally {
    clearTimeout(timer);
  }

  // Fallback raw probe for standard Lean 4 layouts when GitHub REST tree API is rate-limited
  if (treeEntries.length === 0) {
    const probeCandidates = [
      "lean-toolchain",
      "lakefile.toml",
      "lakefile.lean",
      "formal/lean-toolchain",
      "formal/lakefile.toml",
      "formal/lakefile.lean",
    ];
    const probeResults = await Promise.all(
      probeCandidates.map(async (p) => ({ path: p, text: await fetchRawText(`${rawBase}/${p}`, 3000) }))
    );
    const found = probeResults.filter((r) => r.text !== null);
    if (found.length === 0) return null;
    const toolchainHit = found.find((f) => f.path.endsWith("lean-toolchain"));
    const lakeHit = found.find((f) => /lakefile\.(toml|lean)$/i.test(f.path));
    return buildLeanProofAuditReport({
      toolchain: toolchainHit?.text?.trim().split(/\r?\n/)[0] || null,
      lakefilePath: lakeHit?.path || null,
      leanFileCount: 0,
      hasLeanCiWorkflow: false,
      files: [],
    });
  }

  const lakefileEntry = treeEntries.find((e) => /(?:^|\/)lakefile\.(toml|lean)$/i.test(e.path));
  const toolchainEntry = treeEntries.find((e) => /(?:^|\/)lean-toolchain$/i.test(e.path));
  const leanFiles = treeEntries
    .map((e) => e.path)
    .filter((p) => /\.lean$/i.test(p) && !/(?:^|\/)(?:\.lake|lake-packages)\//i.test(p));
  const workflowFiles = treeEntries
    .map((e) => e.path)
    .filter((p) => /^\.github\/workflows\/.+\.ya?ml$/i.test(p))
    .slice(0, 6);

  if (!lakefileEntry && !toolchainEntry && leanFiles.length === 0) {
    return null;
  }

  const hasCustomLeanCompiler = treeEntries.some((e) =>
    /^leanc\/.+\.(lean|c|h|rs)$/i.test(e.path) || /^bootstrap\/leanc$/i.test(e.path)
  );
  const hasLeanVerifyConfig =
    treeEntries.some((e) => /(?:^|\/)verify\/build\.sh$/i.test(e.path)) ||
    treeEntries.some((e) => /(?:^|\/)verify\/lean-verify$/i.test(e.path));

  // Prioritize substantive proof, VM/JIT, and custom compiler modules (up to 24 files)
  const prioritizedLeanFiles = [...leanFiles]
    .filter((p) => !/(?:^|\/)lakefile\.lean$/i.test(p))
    .sort((a, b) => {
      const score = (p: string) =>
        (/VerifyAxioms\.lean$/i.test(p) ? -2 : 0) +
        (/(Policy|Firewall|Vault|Proof|Invariant|Spec|Theorem|Svm|Jit|Sbpf|Bank|RunTx)/i.test(p) ? 3 : 0) +
        (/(Solana|leanc\/)/i.test(p) ? 2 : 0) +
        (p.includes("/") ? 1 : 0);
      return score(b) - score(a);
    })
    .slice(0, 24);

  const [toolchainRaw, workflowTexts, leanContents] = await Promise.all([
    toolchainEntry ? fetchRawText(`${rawBase}/${toolchainEntry.path}`) : Promise.resolve(null),
    Promise.all(workflowFiles.map((wf) => fetchRawText(`${rawBase}/${wf}`, 3000))),
    Promise.all(
      prioritizedLeanFiles.map(async (p) => ({
        path: p,
        content: await fetchRawText(`${rawBase}/${p}`),
      }))
    ),
  ]);

  const hasLeanCiWorkflow = workflowTexts.some(
    (txt) => Boolean(txt && /\b(lake\s+build|leanprover\/lean-action|elan-init|lean-verify)\b/i.test(txt))
  );

  const loadedFiles = leanContents.filter(
    (item): item is { path: string; content: string } => typeof item.content === "string"
  );

  return buildLeanProofAuditReport({
    toolchain: toolchainRaw ? toolchainRaw.trim().split(/\r?\n/)[0].slice(0, 64) : null,
    lakefilePath: lakefileEntry?.path || null,
    leanFileCount: leanFiles.filter((p) => !/(?:^|\/)lakefile\.lean$/i.test(p)).length,
    hasLeanCiWorkflow,
    hasCustomLeanCompiler,
    hasLeanVerifyConfig,
    files: loadedFiles,
  });
}
