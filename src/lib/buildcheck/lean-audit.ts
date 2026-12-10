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
  nativeDecideCount?: number;
  bvDecideCount?: number;
  decideKernelCount?: number;
  trivialTheoremCount?: number;
  sampleTheorems: string[];
}

export interface AristotleModuleAudit {
  path: string;
  name: string;
  projectUrl: string;
  provedCount: number;
  refutedCount: number;
  unresolvedCount: number;
  credits: number | null;
  verified: boolean;
}

export interface AristotleAuditSummary {
  detected: boolean;
  verified: boolean;
  moduleCount: number;
  verifiedModuleCount: number;
  totalProvedProperties: number;
  totalRefutedProperties: number;
  totalUnresolvedProperties: number;
  modules: AristotleModuleAudit[];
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
  nativeDecideCount?: number;
  bvDecideCount?: number;
  decideKernelCount?: number;
  trivialTheoremCount?: number;
  hasLeanCiWorkflow: boolean;
  hasCustomLeanCompiler?: boolean;
  hasLeanVerifyConfig?: boolean;
  hasHygieneAudit?: boolean;
  hasCertifyPipeline?: boolean;
  usesTypedDsl?: boolean;
  hygieneWarnings?: string[];
  aristotleAudit?: AristotleAuditSummary | null;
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
  { label: "Typed DSL (svm_struct)", pattern: /\b(svm_struct|svm_accounts|svm_codec|svm_dispatch|LeanSVM\.Verify\.Typed)\b/ },
  { label: "Hygiene Gate v3", pattern: /\bHygiene\.(?:auditNamespace|auditRecordLinkage|auditWitnessStructures)\b/ },
  { label: "Certified ELF (--certify)", pattern: /(?:--certify|\bcompileEntrypointCertified\b|\blean-svm\s+certify\b|\bvalidateProgramRefinement\b)/ },
];

const LEAN_HINT_DIR_RE = /^(formal|formal-svm|proofs?|lean4?|verification|fv|specs?|theorems?|experiments|aristotle)$/i;
const LEAN_HINT_FILE_RE = /^(lakefile\.(lean|toml)|lean-toolchain|.*\.lean|aristotle[-_]?result\.md)$/i;
const ARISTOTLE_RESULT_PATH_RE = /(?:^|\/)(?:aristotle[-_]?result|aristotle[-_]?proofs?|aristotle)\.md$/i;
const ARISTOTLE_PROJECT_URL_RE = /https:\/\/aristotle\.harmonic\.fun\/projects\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const SMALL_NUMBER_WORDS: Record<string, number> = {
  no: 0,
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

function parseCountToken(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  if (/^\d+$/.test(cleaned)) return Number(cleaned);
  return Object.prototype.hasOwnProperty.call(SMALL_NUMBER_WORDS, cleaned)
    ? SMALL_NUMBER_WORDS[cleaned]
    : null;
}

function deriveAristotleModuleName(filePath: string): string {
  const parts = filePath.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length >= 2) {
    const file = parts[parts.length - 1];
    if (/^aristotle[-_]?(?:result|proofs?)?\.md$/i.test(file)) {
      return parts[parts.length - 2];
    }
  }
  const base = parts[parts.length - 1] ?? filePath;
  return base.replace(/\.md$/i, "");
}

/**
 * Parses a Harmonic Aristotle verification report Markdown document.
 * Requires a verifiable `https://aristotle.harmonic.fun/projects/<uuid>` link
 * and conservatively aggregates both Markdown status tables and prose counts.
 */
export function analyzeAristotleResultMarkdown(
  filePath: string,
  markdown: string
): AristotleModuleAudit | null {
  const urlMatch = ARISTOTLE_PROJECT_URL_RE.exec(markdown);
  if (!urlMatch) return null;
  const projectUrl = urlMatch[0];

  const creditsMatch =
    /\*\*(\d+)\s+(?:Aristotle\s+)?credits?\*\*|\b(\d+)\s+Aristotle\s+credits?\b|\b(\d+)\s+credits?\b/i.exec(
      markdown
    );
  const creditsRaw = creditsMatch?.[1] ?? creditsMatch?.[2] ?? creditsMatch?.[3];
  const credits = creditsRaw ? Number(creditsRaw) : null;

  let tableProved = 0;
  let tableRefuted = 0;
  let tableUnresolved = 0;
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) continue;
    const cells = trimmed
      .slice(1, -1)
      .split("|")
      .map((c) => c.replace(/[*`_]/g, "").trim());
    if (cells.length < 2) continue;
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    const lowerCells = cells.map((c) => c.toLowerCase());
    if (lowerCells.includes("proved")) tableProved++;
    else if (lowerCells.includes("refuted")) tableRefuted++;
    else if (lowerCells.includes("unresolved")) tableUnresolved++;
  }

  const countToken = "(\\d+|zero|no|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)";
  const provedMatch =
    new RegExp(`(?:\\*\\*)?${countToken}(?:\\s+results?\\s+as\\s+\\*\\*|\\s+properties\\s+|\\s+)proved\\b`, "i").exec(
      markdown
    ) ?? /\bproved\s*[:=]\s*(\d+)\b/i.exec(markdown);
  const refutedMatch =
    new RegExp(`(?:\\*\\*)?${countToken}\\s+refuted\\b`, "i").exec(markdown) ??
    /\brefuted\s*[:=]\s*(\d+)\b/i.exec(markdown);
  const unresolvedMatch =
    new RegExp(`(?:\\*\\*)?${countToken}\\s+(?:refuted\\s+or\\s+)?unresolved\\b`, "i").exec(markdown) ??
    /\bunresolved\s*[:=]\s*(\d+)\b/i.exec(markdown);

  const proseProved = parseCountToken(provedMatch?.[1]) ?? 0;
  const proseRefuted = parseCountToken(refutedMatch?.[1]) ?? 0;
  const proseUnresolved = parseCountToken(unresolvedMatch?.[1]) ?? 0;

  const refutedCount = Math.max(tableRefuted, proseRefuted);
  const unresolvedCount = Math.max(tableUnresolved, proseUnresolved);
  const provedCount =
    tableProved > 0 && proseProved > 0
      ? Math.min(tableProved, proseProved)
      : tableProved > 0
        ? tableProved
        : proseProved;

  const verified = provedCount > 0 && refutedCount === 0 && unresolvedCount === 0;

  return {
    path: filePath,
    name: deriveAristotleModuleName(filePath),
    projectUrl,
    provedCount,
    refutedCount,
    unresolvedCount,
    credits,
    verified,
  };
}

export function buildAristotleAuditSummary(
  files: Array<{ path: string; content: string }>
): AristotleAuditSummary | null {
  if (!files.length) return null;
  const seenUrls = new Set<string>();
  const modules: AristotleModuleAudit[] = [];

  for (const file of files) {
    const parsed = analyzeAristotleResultMarkdown(file.path, file.content);
    if (!parsed) continue;
    const key = parsed.projectUrl.toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    modules.push(parsed);
  }

  if (modules.length === 0) return null;

  const verifiedModuleCount = modules.filter((m) => m.verified).length;
  const totalProvedProperties = modules.reduce((acc, m) => acc + m.provedCount, 0);
  const totalRefutedProperties = modules.reduce((acc, m) => acc + m.refutedCount, 0);
  const totalUnresolvedProperties = modules.reduce((acc, m) => acc + m.unresolvedCount, 0);
  const verified =
    verifiedModuleCount > 0 &&
    verifiedModuleCount === modules.length &&
    totalRefutedProperties === 0 &&
    totalUnresolvedProperties === 0;

  return {
    detected: true,
    verified,
    moduleCount: modules.length,
    verifiedModuleCount,
    totalProvedProperties,
    totalRefutedProperties,
    totalUnresolvedProperties,
    modules,
  };
}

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
): {
  audit: LeanFileAudit;
  solanaMatches: string[];
  hasHygieneAudit: boolean;
  hasCertifyPipeline: boolean;
  usesTypedDsl: boolean;
} {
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
  const nativeDecideCount = (clean.match(/\bnative_decide\b/g) || []).length;
  const bvDecideCount = (clean.match(/\bbv_decide\b/g) || []).length;
  const decideKernelCount = (clean.match(/\bdecide\s*\+\s*kernel\b/g) || []).length;
  // Detect vacuous `theorem foo : True :=` or `theorem foo : ∃ x, True :=` proof stubs.
  const trivialTheoremCount = (
    clean.match(/^[ \t]*(?:(?:private|protected|noncomputable|unsafe)\s+)*(?:theorem|lemma)\s+[A-Za-z_][A-Za-z0-9_'.]*[^\n:=]{0,160}:\s*(?:(?:∃|exists)\s+[^,\n]+,\s*)?True\s*:=/gm) || []
  ).length;
  // Proof-carrying inline bounds & word obligations (e.g. `by omega`, `by decide`, `by grind`)
  const inlineProofObligationCount = (
    clean.match(/\bby\s+(?:omega|decide|grind|simp|exact|rfl|lia|linarith)\b/g) || []
  ).length;

  const hasHygieneAudit = /\bHygiene\.(?:auditNamespace|auditRecordLinkage|auditWitnessStructures)\b/.test(clean);
  const hasCertifyPipeline = /(?:--certify|\bcompileEntrypointCertified\b|\blean-svm\s+certify\b|\bvalidateProgramRefinement\b)/.test(rawSource);
  const usesTypedDsl = /\b(?:svm_struct|svm_accounts|svm_codec|svm_dispatch|LeanSVM\.Verify\.Typed)\b/.test(clean);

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
      nativeDecideCount,
      bvDecideCount,
      decideKernelCount,
      trivialTheoremCount,
      sampleTheorems,
    },
    solanaMatches,
    hasHygieneAudit,
    hasCertifyPipeline,
    usesTypedDsl,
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
  hasCertifyPipeline?: boolean;
  files: Array<{ path: string; content: string }>;
  aristotleFiles?: Array<{ path: string; content: string }>;
}): LeanProofAuditReport {
  const {
    toolchain,
    lakefilePath,
    leanFileCount,
    hasLeanCiWorkflow,
    hasCustomLeanCompiler = false,
    hasLeanVerifyConfig = false,
    hasCertifyPipeline: ciCertifyPipeline = false,
    files,
    aristotleFiles = [],
  } = params;
  const aristotleAudit = buildAristotleAuditSummary(aristotleFiles);
  const leanDetected = Boolean(lakefilePath || leanFileCount > 0 || toolchain);
  const detected = leanDetected || Boolean(aristotleAudit?.detected);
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
      nativeDecideCount: 0,
      bvDecideCount: 0,
      decideKernelCount: 0,
      trivialTheoremCount: 0,
      hasLeanCiWorkflow: false,
      hasCustomLeanCompiler: false,
      hasLeanVerifyConfig: false,
      hasHygieneAudit: false,
      hasCertifyPipeline: false,
      usesTypedDsl: false,
      hygieneWarnings: [],
      aristotleAudit: null,
      solanaLinkage: [],
      files: [],
      summary: "No Lean 4 formal verification files detected in repository.",
    };
  }

  if (!leanDetected && aristotleAudit?.detected) {
    const status: LeanAuditStatus = aristotleAudit.verified
      ? "ZERO_SORRY_PROVED"
      : "INCOMPLETE_PROOFS";
    return {
      detected: true,
      status,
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
      nativeDecideCount: 0,
      bvDecideCount: 0,
      decideKernelCount: 0,
      trivialTheoremCount: 0,
      hasLeanCiWorkflow,
      hasCustomLeanCompiler,
      hasLeanVerifyConfig,
      hasHygieneAudit: false,
      hasCertifyPipeline: ciCertifyPipeline,
      usesTypedDsl: false,
      hygieneWarnings: [],
      aristotleAudit,
      solanaLinkage: aristotleAudit.verified ? ["Harmonic Aristotle Verified"] : [],
      files: [],
      summary: aristotleAudit.verified
        ? `Harmonic Aristotle Rust verification verified: ${aristotleAudit.verifiedModuleCount}/${aristotleAudit.moduleCount} module(s), ${aristotleAudit.totalProvedProperties} properties proved with 0 refuted.`
        : `Harmonic Aristotle verification report detected (${aristotleAudit.verifiedModuleCount}/${aristotleAudit.moduleCount} verified, ${aristotleAudit.totalRefutedProperties} refuted, ${aristotleAudit.totalUnresolvedProperties} unresolved).`,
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
  let nativeDecideCount = 0;
  let bvDecideCount = 0;
  let decideKernelCount = 0;
  let trivialTheoremCount = 0;
  let hasHygieneAudit = false;
  let hasCertifyPipeline = ciCertifyPipeline;
  let usesTypedDsl = false;

  for (const file of files) {
    // Skip Lake configuration files and axiom-printing scripts from theorem/sorry bypass confusion
    if (/lakefile\.lean$/i.test(file.path)) continue;
    const res = analyzeLeanSource(file.path, file.content);
    const { audit, solanaMatches } = res;
    fileAudits.push(audit);
    theoremCount += audit.theoremCount;
    lemmaCount += audit.lemmaCount;
    inlineProofObligationCount += audit.inlineProofObligationCount ?? 0;
    sorryCount += audit.sorryCount;
    admitCount += audit.admitCount;
    customAxiomCount += audit.customAxiomCount;
    unsafeCount += audit.unsafeCount;
    nativeDecideCount += audit.nativeDecideCount ?? 0;
    bvDecideCount += audit.bvDecideCount ?? 0;
    decideKernelCount += audit.decideKernelCount ?? 0;
    trivialTheoremCount += audit.trivialTheoremCount ?? 0;
    if (res.hasHygieneAudit) hasHygieneAudit = true;
    if (res.hasCertifyPipeline) hasCertifyPipeline = true;
    if (res.usesTypedDsl) usesTypedDsl = true;
    for (const m of solanaMatches) solanaSet.add(m);
  }
  if (hasLeanVerifyConfig) solanaSet.add("lean-verify (Solscan)");
  if (hasCustomLeanCompiler) solanaSet.add("Custom leanc Compiler");
  if (hasHygieneAudit) solanaSet.add("Hygiene Gate v3");
  if (hasCertifyPipeline) solanaSet.add("Certified ELF (--certify)");
  if (usesTypedDsl) solanaSet.add("Typed DSL (svm_struct)");
  if (aristotleAudit?.verified) solanaSet.add("Harmonic Aristotle Verified");

  const hygieneWarnings: string[] = [];
  if (nativeDecideCount > 0) {
    hygieneWarnings.push(
      `Detected ${nativeDecideCount} native_decide usage(s) (bypasses the Lean kernel via Lean.ofReduceBool / Lean.trustCompiler).`
    );
  }
  if (bvDecideCount > 0) {
    hygieneWarnings.push(
      `Detected ${bvDecideCount} bv_decide usage(s) (relies on external SAT reduction outside pure-kernel axioms).`
    );
  }
  if (decideKernelCount > 0) {
    hygieneWarnings.push(
      `Detected ${decideKernelCount} decide +kernel usage(s) (disallowed by lean-svm Hygiene rules on VM dispatch proofs).`
    );
  }
  if (trivialTheoremCount > 0) {
    hygieneWarnings.push(
      `Detected ${trivialTheoremCount} trivial \`: True\` theorem/lemma statement(s) that establish no non-trivial invariant.`
    );
  }
  if (unsafeCount > 0) {
    hygieneWarnings.push(
      `Detected ${unsafeCount} unsafe declaration(s) or implemented_by override(s).`
    );
  }

  const totalProofs = theoremCount + lemmaCount;
  const nonTrivialProofs = Math.max(0, totalProofs - trivialTheoremCount);
  let status: LeanAuditStatus;
  if (customAxiomCount > 0) {
    status = "CUSTOM_AXIOM_BYPASS";
  } else if (sorryCount > 0 || admitCount > 0) {
    status = "INCOMPLETE_PROOFS";
  } else if (
    (totalProofs > 0 && nonTrivialProofs === 0 && inlineProofObligationCount < 5) ||
    (totalProofs === 0 && inlineProofObligationCount < 5)
  ) {
    status = "SCAFFOLD_ONLY";
  } else {
    status = "ZERO_SORRY_PROVED";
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
  const dslTag = usesTypedDsl ? " · Typed DSL" : "";
  const certifyTag = hasCertifyPipeline ? " · --certify ELF pipeline" : "";
  const hygieneTag = hasHygieneAudit ? " · Hygiene gate active" : "";
  const aristotleTag = aristotleAudit?.verified
    ? ` · Harmonic Aristotle ${aristotleAudit.verifiedModuleCount}/${aristotleAudit.moduleCount} (${aristotleAudit.totalProvedProperties} properties proved)`
    : "";
  const warningTag =
    hygieneWarnings.length > 0 ? ` · Hygiene warning(s): ${hygieneWarnings.join(" ")}` : "";

  let summary: string;
  if (status === "ZERO_SORRY_PROVED") {
    summary = `Lean 4 formal verification verified${toolchainTag}: ${totalProofs} theorem(s)/lemma(s)${inlineTag} across ${fileAudits.length} inspected file(s) with 0 sorry and 0 custom axioms${ciTag}${verifyTag}${compilerTag}${dslTag}${certifyTag}${hygieneTag}${aristotleTag}${warningTag}.`;
  } else if (status === "CUSTOM_AXIOM_BYPASS") {
    summary = `Lean 4 files declare ${customAxiomCount} unproved custom axiom(s) (${totalProofs} theorem(s), ${sorryCount + admitCount} sorry/admit) — custom axioms bypass machine-checked proof guarantees.`;
  } else if (status === "INCOMPLETE_PROOFS") {
    summary = `Lean 4 proofs are incomplete${toolchainTag}: found ${sorryCount + admitCount} sorry/admit placeholder(s) across ${totalProofs} theorem(s)/lemma(s).`;
  } else if (totalProofs > 0 && nonTrivialProofs === 0) {
    summary = `Lean 4 files contain only ${trivialTheoremCount} trivial \`: True\` theorem stub(s)${toolchainTag} and no non-trivial invariant proofs.`;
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
    nativeDecideCount,
    bvDecideCount,
    decideKernelCount,
    trivialTheoremCount,
    hasLeanCiWorkflow,
    hasCustomLeanCompiler,
    hasLeanVerifyConfig,
    hasHygieneAudit,
    hasCertifyPipeline,
    usesTypedDsl,
    hygieneWarnings,
    aristotleAudit,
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
  if (
    description &&
    /\b(lean\s*4|formal\s+verif|theorem\s+prov|solanalib|lean-svm|aristotle|harmonic)\b/i.test(
      description
    )
  ) {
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
  const aristotleResultPaths = treeEntries
    .map((e) => e.path)
    .filter((p) => ARISTOTLE_RESULT_PATH_RE.test(p))
    .slice(0, 8);

  if (
    !lakefileEntry &&
    !toolchainEntry &&
    leanFiles.length === 0 &&
    aristotleResultPaths.length === 0
  ) {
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

  const [toolchainRaw, workflowTexts, leanContents, aristotleContents] = await Promise.all([
    toolchainEntry ? fetchRawText(`${rawBase}/${toolchainEntry.path}`) : Promise.resolve(null),
    Promise.all(workflowFiles.map((wf) => fetchRawText(`${rawBase}/${wf}`, 3000))),
    Promise.all(
      prioritizedLeanFiles.map(async (p) => ({
        path: p,
        content: await fetchRawText(`${rawBase}/${p}`),
      }))
    ),
    Promise.all(
      aristotleResultPaths.map(async (p) => ({
        path: p,
        content: await fetchRawText(`${rawBase}/${p}`, 3000),
      }))
    ),
  ]);

  const hasLeanCiWorkflow = workflowTexts.some(
    (txt) => Boolean(txt && /\b(lake\s+build|leanprover\/lean-action|elan-init|lean-verify)\b/i.test(txt))
  );
  const hasCertifyPipeline = workflowTexts.some(
    (txt) => Boolean(txt && /(?:--certify|\blean-svm\s+certify\b|\bcompileEntrypointCertified\b)/i.test(txt))
  );

  const loadedFiles = leanContents.filter(
    (item): item is { path: string; content: string } => typeof item.content === "string"
  );
  const loadedAristotleFiles = aristotleContents.filter(
    (item): item is { path: string; content: string } => typeof item.content === "string"
  );

  return buildLeanProofAuditReport({
    toolchain: toolchainRaw ? toolchainRaw.trim().split(/\r?\n/)[0].slice(0, 64) : null,
    lakefilePath: lakefileEntry?.path || null,
    leanFileCount: leanFiles.filter((p) => !/(?:^|\/)lakefile\.lean$/i.test(p)).length,
    hasLeanCiWorkflow,
    hasCustomLeanCompiler,
    hasLeanVerifyConfig,
    hasCertifyPipeline,
    files: loadedFiles,
    aristotleFiles: loadedAristotleFiles,
  });
}
