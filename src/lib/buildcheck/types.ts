import type { DomainEvaluation } from "../domain-guard";
import type { EvmContractSecurityReport } from "../evm-security";
import type { TokenScanReport } from "../token-scanner";
import type { LeanProofAuditReport } from "./lean-audit";
import type { PlainAnswer } from "./plain-answer";

export type BuildCheckTargetKind =
  | "token_ca"
  | "evm_contract"
  | "x_post"
  | "x_profile"
  | "github_repo"
  | "website";

export type ContractOrigin = {
  address: string;
  location: "scan input" | "request post" | "project post" | "bio" | "pinned post" | "recent original post" | "captured page";
  venue?: "Pump.fun" | "Raydium" | "Pons" | "token explorer";
  handle?: string;
  postId?: string;
};

export interface ParsedTargetInput {
  rawInput: string;
  kind: BuildCheckTargetKind;
  mintAddress?: string;
  contractAddress?: string;
  chainFamily?: "solana" | "evm" | "unknown";
  githubOwnerRepo?: string;
  xHandle?: string;
  xTweetId?: string;
  normalizedUrl?: string;
  hostname?: string;
}

export interface InspectedApiPayload {
  url: string;
  status: number;
  jsonExcerpt: string;
}

export interface BrowserResponseReceipt {
  publicMintReport?: true;
  endpoint: string;
  method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OTHER";
  status: number;
  json: boolean;
  origin: "same-origin" | "subdomain" | "other";
}

export interface BrowserNavigationReceipt {
  target: string;
  destination?: string;
  source: "input" | "linked-product" | "repository" | "linked-site" | "coin-page";
  transport: "chromium" | "http";
  outcome: "opened" | "access-limited" | "failed";
  status?: number;
  durationMs: number;
  responses: BrowserResponseReceipt[];
}

export interface BrowserInteractiveProbe {
  label: string;
  kind: "button" | "link";
  beforeUrl: string;
  afterUrl: string;
  urlChanged: boolean;
  newXhrCount: number;
  domDeltaChars: number;
  outcome: "navigated" | "ui-updated" | "no-effect" | "blocked";
}

export interface BrowserStopCapture {
  url: string;
  title: string;
  stepLabel: string;
  screenshotBase64: string;
  textExcerpt: string;
  outboundGithub: string[];
  outboundX: string[];
  outboundSolanaAddresses: string[];
  stakingProgramIds?: string[];
  privacyExampleSignatures?: string[];
  outboundEvmAddresses?: string[];
  networkHosts: string[];
  xhrCount: number;
  loadTimeMs: number;
  hasPlaceholderCopy: boolean;
  consoleErrors?: string[];
  apiPayloads?: InspectedApiPayload[];
  statusCode?: number;
  networkReceipts?: BrowserResponseReceipt[];
  interactiveProbes?: BrowserInteractiveProbe[];
  /** Token-like addresses anywhere in the page source, including parts below the text excerpt. */
  mentionedAddresses?: string[];
}

export interface BrowserRunSummary {
  mode: "local-chromium" | "remote-cdp" | "http-fallback";
  executableLabel: string;
  stops: BrowserStopCapture[];
  discoveredGithubRepos: string[];
  discoveredXUrls: string[];
  discoveredSolanaAddresses: string[];
  discoveredEvmAddresses?: string[];
  discoveredWebsiteUrls: string[];
  totalXhrObserved: number;
  pageErrorsCount?: number;
  inspectedApiPayloads?: InspectedApiPayload[];
  notes: string[];
  navigationLog?: BrowserNavigationReceipt[];
}

export interface GitHubForensicReport {
  queried: boolean;
  exists: boolean;
  fullName: string;
  url: string;
  description: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  isFork: boolean;
  forkParent: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  ageDays: number | null;
  ownerAccountAgeDays: number | null;
  recentCommitCount: number;
  uniqueAuthorCount: number;
  burstCommitRatio: number;
  topLanguages: string[];
  topLevelFiles: string[];
  hasTestsOrCi: boolean;
  hasPackageManifest: boolean;
  leanAudit?: LeanProofAuditReport | null;
  homepage?: string | null;
  /** Token-like addresses named by the README or repository description. */
  mentionedAddresses?: string[];
  /** Hosts the README links to. */
  linkedHosts?: string[];
  /** The X handle whose own GitHub account holds this code, when no page linked to it. */
  foundVia?: string;
  signals: Array<{
    code: string;
    severity: "INFO" | "WARNING" | "CRITICAL";
    message: string;
  }>;
  error?: string;
}

export interface DexPairSummary {
  dexId: string;
  pairAddress: string;
  pairUrl: string;
  liquidityUsd: number;
  fdv: number | null;
  volume24hUsd: number;
  pairCreatedAt: string | null;
  pairAgeHours: number | null;
  websites: string[];
  socials: Array<{ type: string; url: string }>;
  baseSymbol?: string | null;
  quoteSymbol?: string | null;
  imageUrl?: string | null;
}

export interface TokenDeepMetadata {
  name: string | null;
  symbol: string | null;
  description: string | null;
  imageUrl: string | null;
  websites: string[];
  twitterUrl: string | null;
  telegramUrl: string | null;
  launchpad: string | null;
  createdAt: string | null;
  /** Jupiter's own verification of this address. Null when Jupiter did not say. */
  jupiterVerified?: boolean | null;
}

export interface TokenDeepMarketStats {
  poolAddress: string | null;
  dexId: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number;
  volume24hUsd: number;
  priceChange5m: number | null;
  priceChange1h: number | null;
  priceChange6h: number | null;
  priceChange24h: number | null;
  buys1h: number | null;
  sells1h: number | null;
  buys24h: number | null;
  sells24h: number | null;
  lpLockedPct: number | null;
  lpLockedUsd: number | null;
}

export type HolderNodeRole =
  | "pool"
  | "burn"
  | "dev"
  | "cabal"
  | "sniper"
  | "retail";

export interface HolderClusterNode {
  address: string;
  tokenAccount: string;
  pct: number;
  uiAmount: number;
  role: HolderNodeRole;
  funder: string | null;
  firstSlot: number | null;
  isFresh: boolean;
  txCount: number;
}

export interface HolderCabalCluster {
  clusterId: string;
  kind: "co_funded" | "same_slot" | "insider_flag";
  label: string;
  funder: string | null;
  slot: number | null;
  combinedPct: number;
  wallets: HolderClusterNode[];
}

export interface HolderAuditCheckRow {
  label: string;
  value?: string;
  status: "flag" | "watch" | "clear";
}

export type WalletWatchCategory =
  | "early_buyer"
  | "possible_mm"
  | "top_holder"
  | "cabal_linked"
  | "dev_linked";

export interface WalletToWatchEntry {
  address: string;
  chainFamily: "solana" | "evm";
  chainKey: string;
  category: WalletWatchCategory;
  tags: string[];
  holdingPct: number;
  acquiredPct?: number | null;
  soldPct?: number | null;
  buyCount?: number;
  sellCount?: number;
  firstSeenSlotOrBlock?: number | null;
  entryOffset?: number | null;
  txCount?: number;
  isFresh?: boolean;
  funder?: string | null;
  confidence: "HIGH" | "MEDIUM" | "HEURISTIC";
  reason: string;
  explorerUrl: string;
}

export interface HoldersDeepAnalysis {
  score: number;
  verdict: "OK" | "SKETCHY" | "RIGGED";
  totalHolders: number | null;
  distribution: {
    insidersPct: number;
    snipersPct: number;
    burnedOrLockedPct: number;
    devPct: number;
    retailPct: number;
    /** Held by the contract that owns the coin, such as a staking or vesting contract. */
    controllerPct?: number;
  };
  clusters: HolderCabalCluster[];
  nodes: HolderClusterNode[];
  checks: HolderAuditCheckRow[];
  flagsCount: number;
  watchCount: number;
  clearCount: number;
  notes: string[];
  walletsToWatch?: WalletToWatchEntry[];
  earlyBuyersCount?: number;
  possibleMmCount?: number;
}

export interface DevTxEntry {
  signature: string;
  slot: number;
  blockTime: number | null;
  action: "burn" | "claim" | "swap" | "transfer" | "deploy" | "other";
  summary: string;
  err: boolean;
}

export interface DevLaunchedTokenSummary {
  mint: string;
  name: string | null;
  symbol: string | null;
  createdAt: string | null;
}

export interface DevWalletHistory {
  devAddress: string | null;
  solBalance: number | null;
  tokenHoldingPct: number;
  coinsLaunchedCount: number;
  flaggedCoinsCount: number;
  launchedTokens: DevLaunchedTokenSummary[];
  recentTxs: DevTxEntry[];
}

export interface TokenDeepForensics {
  metadata: TokenDeepMetadata;
  market: TokenDeepMarketStats;
  holders: HoldersDeepAnalysis;
  devHistory: DevWalletHistory;
  creatorFeeRoute?: PumpCreatorFeeRoute;
  selling?: SolanaSellingSample;
}

export type SolanaSellingVenue = "Pump.fun" | "PumpSwap";

export interface SolanaSellReceipt {
  signature: string;
  slot: number;
  blockTime: number;
  wallet: string;
  amountRaw: string;
  decimals: number;
}

export interface SolanaSellingSample {
  status: "sampled" | "partial" | "unavailable" | "unsupported";
  pool: string;
  venue?: SolanaSellingVenue;
  checkedAt: string;
  inspected: number;
  receipts: SolanaSellReceipt[];
}

export interface PumpCreatorFeeRoute {
  slot: number;
  curve: string;
  graduated: boolean;
  sharingConfig?: string;
  status: "single" | "shared" | "paused" | "unverified";
  recipients: { address: string; shareBps: number }[];
  history?: PumpCreatorFeeHistory;
}

export type PumpFeeAsset = "SOL" | "WSOL" | "USDC";

export interface PumpFeePayout {
  signature: string;
  slot: number;
  blockTime: number | null;
  instruction: string;
  program: "Pump.fun" | "PumpSwap";
  asset: PumpFeeAsset;
  recipients: { address: string; destination: string; amountRaw: string }[];
}

export interface PumpCreatorFeeHistory {
  scope: "token" | "creator";
  searchedAddress: string;
  sampled: number;
  requested: number;
  read: number;
  unavailable: boolean;
  limit: number;
  oldestSlot: number | null;
  payouts: PumpFeePayout[];
}

export type RobinhoodListingStatus =
  | "OFFICIAL_LISTED"
  | "IMPOSTOR_ALERT"
  | "TICKER_CLONE_WARNING"
  | "ROBINHOOD_CHAIN_NATIVE"
  | "NOT_LISTED";

export interface RobinhoodVerificationReport {
  status: RobinhoodListingStatus;
  isListedOnRobinhood: boolean;
  isRobinhoodChain: boolean;
  tradingPair?: string | null;
  assetType: "crypto_token" | "tokenized_rwa" | "layer1_coin" | "unlisted";
  summary: string;
  warning?: string | null;
  officialContract?: string | null;
  officialChain?: string | null;
  impostorRiskScore: number;
  chainFamily: "solana" | "evm" | "unknown";
  networkName?: string;
  chainId?: number | null;
  verifiedAt: string;
  blockscoutUrl?: string | null;
}

/** An independent site that lists this exact address next to the project's website. */
export interface CoinListing {
  name: string;
  site: string | null;
  url: string;
}

export interface ChainTokenIntelReport {
  mintAddress: string;
  listing?: CoinListing | null;
  accountOwner?: string;
  tokenReport: TokenScanReport | null;
  dexPair: DexPairSummary | null;
  accountRecentTxCount: number | null;
  deep?: TokenDeepForensics | null;
  robinhood?: RobinhoodVerificationReport | null;
  evmSecurity?: EvmContractSecurityReport | null;
  chainFamily?: "solana" | "evm" | "unknown";
  networkName?: string;
  error?: string;
}

export interface DomainIntelReport {
  hostname: string;
  domainEval: DomainEvaluation;
  rdapCreatedAt: string | null;
  domainAgeDays: number | null;
  registrableDomain: string;
  pageTitle: string | null;
  generatorHints: string[];
}

export interface XPostIntelReport {
  url: string;
  handle: string | null;
  tweetId: string | null;
  authorName: string | null;
  authorImageUrl?: string | null;
  textContent: string | null;
  extractedUrls: string[];
  extractedSolanaAddresses: string[];
  extractedGithubRepos: string[];
  extractedEvmAddresses?: string[];
  extractedNpmPackages?: string[];
  methodUsed: "x-api-v2" | "browser" | "syndication" | "oembed" | "unavailable";
  note?: string;
}

export type ClaimStatus = "VERIFIED" | "MIXED" | "CONTRADICTED" | "UNVERIFIED";

export type ClaimInvestigationKind = "scanner" | "fee-flow";
export type InvestigationStatus = "verified" | "partial" | "unverified" | "unavailable" | "unsupported" | "contradicted";

export interface InvestigationSubject {
  kind: ClaimInvestigationKind;
  source: "project-site" | "project-post" | "token-metadata";
  url?: string;
  feeSharePercent?: number;
}

export interface ClaimInvestigation {
  claim: ClaimInvestigationKind;
  status: InvestigationStatus;
  summary: string;
  checkedAt: string;
  steps: Array<{ label: string; status: InvestigationStatus; detail: string; url?: string }>;
}

export interface ClaimVsProofRow {
  id?: string;
  claim: string;
  status: ClaimStatus;
  evidence: string;
  source?: { label: string; chain?: string; url?: string };
}

export type BuildCheckVerdict =
  | "VERIFIED_BUILD"
  | "UNPROVEN_HYPE"
  | "HIGH_FABRICATION_RISK";

export interface BuildCheckComponentScores {
  codeProof: number | null;
  chainProof: number | null;
  domainProof: number | null;
  holdersProof?: number | null;
  claimAlignment: number;
}

export interface BuildCheckEvidenceSummary {
  observed: number;
  browserLabel: "Chromium" | "HTML only" | "Blocked" | "Unavailable";
  missing: string[];
  tokenRiskLabel: "Unverified" | "Low detected risk" | "Caution" | "Critical" | "N/A";
  /** Set when the market, not the contract, raised the label. */
  tokenRiskReason?: "Very thin liquidity" | "No live market found" | "Serial token launcher";
}

export interface ProjectTokenLink {
  /** Whether the project's website names the token. Null when no website was found. */
  website: "confirmed" | "unconfirmed" | null;
  /** Whether the source repository names the token. Null when no repository was found. */
  repository: "confirmed" | "unconfirmed" | null;
  evidence: string;
  sourceUrl?: string;
}

export type BuildCheckInferenceIssue = "no-key" | "http-error" | "timeout" | "empty" | "unreadable";

export interface BuildCheckInferenceUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export interface StakingUsage {
  status: "observed" | "unverified" | "unavailable";
  detail: string;
  tradingObserved: boolean;
  mint: string;
  programId?: string;
  programSource?: string;
  inspected: number;
  checkedAt?: string;
  receipt?: {
    signature: string;
    slot: number;
    action: "stake";
    blockTime?: number;
    amountRaw?: string;
    decimals?: number;
    sourceAccount?: string;
    vaultAccount?: string;
  };
}

export type ProductTryOutcome =
  | "opened" | "reacted" | "answered" | "wrong" | "same-answer" | "loaded" | "moved" | "nothing" | "login" | "wallet" | "left" | "failed" | "made-up";

export interface ProductTryStep {
  outcome: ProductTryOutcome;
  /** One filled English template. The interface translates it. */
  text: string;
}

/** What happened when our browser used the product like a visitor. */
export interface ProductTry {
  version: number;
  host: string;
  checkedAt: string;
  elapsedMs: number;
  /** works: it answered something we could check. runs: it loaded live data. reacts: it showed a result, without data from outside. quiet: we saw no product. */
  verdict: "works" | "runs" | "reacts" | "same-answer" | "wall" | "quiet" | "failed";
  wall?: "login" | "wallet";
  /** The one sentence that supports the verdict. */
  proof?: string;
  /** Set when a number on the page moves without any data behind it. */
  madeUp?: string;
  /** Its chat took our question and showed an error. Other visitors may well get an answer. */
  chatError?: true;
  /** Who chose the buttons from the safe list. */
  chosenBy: "venice" | "rules";
  pressed: number;
  steps: ProductTryStep[];
}

/** Signs that people really use what the project made. */
export interface ProductUsage {
  checkedAt: string;
  package?: { registry: "npm" | "crates.io" | "PyPI"; name: string; downloads: number; period: "week" | "90 days"; url: string };
  app?: { downloads: number; url: string };
  program?: { address: string; lastUsedAt: string; dayCount: number; capped: boolean; url: string };
}

export interface BuildCheckReport {
  productTry?: ProductTry;
  usage?: ProductUsage;
  /** Three plain answers, written by fixed rules. Absent on reports saved before they existed. */
  plain?: PlainAnswer;
  investigationSubjects?: InvestigationSubject[];
  claimInvestigations?: ClaimInvestigation[];
  escrowUsage?: RobinhoodEscrowUsage;
  contractOrigin?: ContractOrigin;
  claimReceipt?: { signature: string; slot: number };
  stakingUsage?: StakingUsage;
  coverScreenshotPath?: string;
  shareable?: boolean;
  id: string;
  createdAt: string;
  elapsedMs: number;
  target: ParsedTargetInput;
  cache?: {
    hit: boolean;
    cachedAt: string;
    expiresAt: string;
    cacheKey: string;
  };
  evidenceVersion?: 2 | 3;
  evidenceCoverage?: BuildCheckEvidenceSummary;
  authenticityScore: number;
  verdict: BuildCheckVerdict;
  headline: string;
  contradictionCallout?: string | null;
  executiveSummary: string;
  inferenceMode: "venice-live-api" | "deterministic-fallback";
  /** Why the summary ran without Venice AI. Absent when inference succeeded. */
  inferenceIssue?: BuildCheckInferenceIssue;
  /** Undefined on reports saved before this check existed. Null when no token or project source applies. */
  projectLink?: ProjectTokenLink | null;
  modelsUsed: string[];
  inferenceUsage?: BuildCheckInferenceUsage[];
  visionSummary: string | null;
  privacyAttestation: string;
  componentScores: BuildCheckComponentScores;
  claimsVsProof: ClaimVsProofRow[];
  verifiedSignals: string[];
  keyRedFlags: string[];
  browser: BrowserRunSummary;
  github: GitHubForensicReport | null;
  chain: ChainTokenIntelReport | null;
  domain: DomainIntelReport | null;
  xPost: XPostIntelReport | null;
  social?: SocialMindshareReport | null;
  robinhood?: RobinhoodVerificationReport | null;
}

export interface EscrowReceipt {
  hash: string;
  block: number;
  observedAt: string;
  account: string;
  amountRaw: string;
}

export interface RobinhoodEscrowUsage {
  chainId: 4663;
  projectConfig: string;
  escrow?: string;
  asset: string;
  checkedAt: string;
  fromBlock?: number;
  finalizedBlock?: number;
  logsSampled: number;
  status: "observed" | "unverified" | "unavailable";
  jobs: Array<{
    jobId: string;
    action: "release" | "refund";
    settlement: EscrowReceipt;
    funding?: EscrowReceipt;
    assignmentHash?: string;
    matched: boolean;
  }>;
}

export type MindshareStance = "BULLISH" | "NEUTRAL" | "SKEPTICAL" | "SHILL_NOISE";
export type KolTier = "MEGA" | "ALPHA" | "MID" | "MICRO";
export type MindshareMomentum = "SURGING" | "ACTIVE" | "EARLY" | "QUIET";
export type SocialCohortId =
  | "BUILDERS"
  | "SECURITY"
  | "ALPHA_KOL"
  | "COMMUNITY";
export type HypeBuildQuadrant =
  | "CONVICTION_RUNNER"
  | "UNDERVALUED_BUILDER"
  | "NARRATIVE_OVERHEAT"
  | "CONTESTED_DISCOURSE"
  | "PRE_DISCOVERY";

export interface MindshareTopicClusterMeta {
  name: string;
  description: string;
  tags: string[];
}

export interface XKolAuthorProfile {
  id: string;
  username: string;
  name: string;
  verified: boolean;
  verifiedType: string | null;
  followersCount: number;
  followingCount: number;
  tweetCount: number;
  listedCount: number;
  createdAt: string | null;
  accountAgeDays: number | null;
  tier: KolTier;
  profileImageUrl: string | null;
  description: string | null;
}

export interface XMindsharePost {
  id: string;
  url: string;
  text: string;
  createdAt: string | null;
  authorUsername: string;
  authorName: string;
  authorVerified: boolean;
  authorVerifiedType: string | null;
  authorFollowers: number;
  authorTier: KolTier;
  likeCount: number;
  retweetCount: number;
  replyCount: number;
  quoteCount: number;
  bookmarkCount: number;
  impressionCount: number;
  engagementScore: number;
  stance: MindshareStance;
  stanceReason: string | null;
  shillFlags: string[];
  isKol: boolean;
  topicName?: string | null;
  authorCohort?: SocialCohortId | null;
}

export interface MindshareBucket {
  date: string;
  postCount: number;
  uniqueAuthors: number;
  kolCount: number;
  engagementTotal: number;
}

export interface SocialMindshareReport {
  source: "x-api-v2" | "venice-x-search" | "hybrid" | "unavailable";
  fetchedAt: string;
  queriesUsed: string[];
  officialProfile: XKolAuthorProfile | null;
  mindshareScore: number;
  momentum: MindshareMomentum;
  quadrant: HypeBuildQuadrant;
  quadrantLabel: string;
  quadrantSummary: string;
  totalPostsSampled: number;
  uniqueAuthors: number;
  kolCount: number;
  totalImpressions: number;
  totalEngagement: number;
  organicSignalPct: number;
  /** Share of sampled views that went to promotional posts. Missing on older reports. */
  promoAttentionPct?: number;
  sentimentBreakdown: {
    bullishPct: number;
    neutralPct: number;
    skepticalPct: number;
    shillNoisePct: number;
  };
  consensusSummary: string;
  bullThemes: string[];
  skepticQuestions: string[];
  topicCatalog?: MindshareTopicClusterMeta[];
  topVoices: XMindsharePost[];
  posts: XMindsharePost[];
  dailyBuckets: MindshareBucket[];
  errorNote: string | null;
}

/** The checkers that a scan can put to work. */
export type BuildCheckerId = "browser" | "code" | "link" | "site" | "coin" | "wallets" | "xpost";
export type BuildCheckerState = "working" | "done" | "skipped";

export type BuildCheckStreamEvent =
  | {
      /** Sent when the work itself starts and ends, so the page never shows a checker busy for show. */
      type: "checker";
      elapsedMs: number;
      checker: BuildCheckerId;
      state: BuildCheckerState;
    }
  | {
      type: "step";
      stepId: string;
      elapsedMs: number;
      title: string;
      detail: string;
      phase: "parse" | "browser" | "collectors" | "venice" | "done";
    }
  | {
      type: "frame";
      elapsedMs: number;
      url: string;
      title: string;
      stepLabel: string;
      imageBase64: string;
      xhrCount: number;
    }
  | {
      type: "collector";
      elapsedMs: number;
      collector: "github" | "chain" | "domain" | "xpost" | "social";
      status: "ok" | "warn" | "error" | "idle";
      summary: string;
    }
  | {
      type: "verdict";
      elapsedMs: number;
      report: BuildCheckReport;
    }
  | {
      type: "error";
      elapsedMs: number;
      message: string;
    };
