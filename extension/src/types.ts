import type { DomainEvaluation } from "../../src/lib/domain-guard";
import type { ClaimOnlyAssessment } from "./claim-only-policy";
import type { EvmRpcInspectionInput } from "../../src/lib/evm-tx-parser";
import type {
  ExtensionRequestKind,
  ExtensionVerdict,
  SignInInspectionInput,
} from "../../src/lib/extension-verdict";

export interface SolShieldSettings {
  enabled: boolean;
  apiBaseUrl: string;
  network: "mainnet" | "devnet";
  strictMode: boolean;
  veniceApiKey: string;
  trustedDomains: string[];
  blockedDomains: string[];
}

export const DEFAULT_SETTINGS: SolShieldSettings = {
  enabled: true,
  apiBaseUrl: "https://sol-shield.xyz",
  network: "mainnet",
  strictMode: false,
  veniceApiKey: "",
  trustedDomains: [],
  blockedDomains: [],
};

export interface ProviderProtectionStatus {
  legacyProvidersWrapped: string[];
  walletStandardWrapped: string[];
  evmProvidersWrapped?: string[];
  frozenProviders: string[];
  updatedAt: number;
}

export interface VerdictHistoryEntry {
  id: string;
  timestamp: number;
  hostname: string;
  walletMethod: ExtensionRequestKind;
  decision: ExtensionVerdict["decision"];
  riskScore: number;
  headline: string;
  apiVerified: boolean;
  timeoutUnverified: boolean;
  userAction: "APPROVED" | "REJECTED";
  txCount: number;
  claimOnlyStatus?: ClaimOnlyAssessment["status"];
}

export interface InterceptRequestPayload {
  requestId: string;
  walletName: string;
  walletMethod: ExtensionRequestKind;
  originUrl: string;
  hostname: string;
  base64Transactions?: string[];
  evmRequest?: EvmRpcInspectionInput;
  signMessageBytesBase64?: string;
  signMessageFormat?: "bytes" | "string";
  signMessagePreviewText?: string;
  signInInput?: SignInInspectionInput;
}

export type ReviewDetails = Pick<InterceptRequestPayload,
  "walletName" | "walletMethod" | "signInInput" | "signMessageBytesBase64" | "signMessageFormat"
> & { claimOnly?: ClaimOnlyAssessment; solTransferReviewCode?: string | null };

export interface InterceptDecisionResponse {
  requestId: string;
  allow: boolean;
  userAction: "APPROVED" | "REJECTED";
  verdict: ExtensionVerdict;
  documentId?: string;
  approvalMac?: string;
  errorMessage?: string;
}

export interface PopupStateSnapshot {
  settings: SolShieldSettings;
  history: VerdictHistoryEntry[];
  activeTab: {
    tabId: number | null;
    origin: string | null;
    claimOnly: boolean;
    hostname: string | null;
    domainEvaluation: DomainEvaluation | null;
    providerStatus: ProviderProtectionStatus | null;
  };
}
