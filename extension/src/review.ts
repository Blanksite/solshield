import type { ExtensionVerdict } from "../../src/lib/extension-verdict";
import { EVM_CHAINS } from "../../src/lib/evm-security";
import { EXPLOITED_ACCESS_FLAG, EXPLOITED_CALL_FLAG, EXPLOITED_REVOKE_FLAG } from "../../src/lib/evm-tx-parser";
import { displayUnits } from "../../src/lib/airdrop-effects";
import { reviewSolanaInstruction } from "../../src/lib/solana-transfer-review";
import { domainLabel, icons, escapeHtml } from "./guard-ui";
import type { ReviewDetails } from "./types";

async function loadReview() {
  const id = new URL(location.href).searchParams.get("id");
  const response = await chrome.runtime.sendMessage<{
    ok: boolean;
    payload?: ReviewDetails;
    verdict?: ExtensionVerdict;
  }>({ type: "SOLSHIELD_REVIEW_GET", id });
  if (!response?.ok || !response.payload || !response.verdict) {
    throw new Error("Review unavailable.");
  }
  const allow = await showSolShieldOverlay(response.payload, response.verdict);
  const result = await chrome.runtime.sendMessage<{ ok: boolean }>({ type: "SOLSHIELD_REVIEW_FINISH", id, allow });
  if (!result?.ok) throw new Error("Review expired.");
  window.close();
}

void loadReview().catch(() => {
  const status = document.getElementById("review-status")!;
  status.hidden = false;
  status.querySelector("small")!.textContent = "Review expired. Return to the site to try again.";
  const close = status.querySelector("button")!;
  close.hidden = false;
  close.onclick = () => window.close();
});

function showSolShieldOverlay(
  payload: ReviewDetails,
  verdict: ExtensionVerdict
): Promise<boolean> {
  return new Promise((resolve) => {
    const existing = document.getElementById("solshield-guard-overlay-root");
    if (existing) existing.remove();

    const host = document.createElement("div");
    host.id = "solshield-guard-overlay-root";
    host.style.cssText =
      "all: initial; position: fixed; inset: 0; z-index: 2147483647;";

    const shadow = host.attachShadow({ mode: "closed" });
    const claim = payload.claimOnly;
    const held = claim !== undefined && claim.status !== "match";

    const domain = domainLabel(verdict.domainEvaluation);
    const tone = held || verdict.decision === "BLOCK" ? "bad" : verdict.decision === "WARNING" ? "warn" : "good";
    const evm = verdict.evmReport;
    // Use only the reported chain and a single decoded approval. Never guess the asset on a batch.
    const chain = evm && Object.values(EVM_CHAINS).find(item => item.chainIdHex === evm.chainIdHex);
    const network = chain ? `${chain.shortName} (${chain.chainIdHex})` : evm?.chainIdHex || "EVM";
    const unlimited = evm?.flags.find(flag => flag.code === "UNLIMITED_ERC20_APPROVAL");
    const approval = evm?.flags.find(flag => flag.code === "ERC20_APPROVAL_REQUEST");
    const contract = evm?.decodedCalls.length === 1 ? (unlimited || approval)?.tokenContract : undefined;
    const token = chain?.canonicalTokens.find(item => item.address.toLowerCase() === contract?.toLowerCase());
    const exploited = evm?.flags.find(flag => flag.code === EXPLOITED_ACCESS_FLAG || flag.code === EXPLOITED_CALL_FLAG);
    const removesAccess = evm?.flags.find(flag => flag.code === EXPLOITED_REVOKE_FLAG);
    let title = "Low risk detected";
    let advice = "Confirm the details in your wallet before signing.";
    if (held) {
      title = "Claim Only stopped this request";
      advice = "This request will not reach your wallet.";
    } else if (exploited) {
      title = exploited.title.includes("unsafe") ? "Unsafe contract. Request blocked." : "Exploited contract. Request blocked.";
      advice = escapeHtml(exploited.description);
    } else if (tone === "warn" && removesAccess) {
      title = "This removes access";
      advice = escapeHtml(`${removesAccess.description} Check the token and network, then continue.`);
    } else if (tone === "bad") {
      title = unlimited ? `Unlimited ${token?.symbol || "token"} approval` : "High risk. Request blocked.";
      advice = unlimited ? "High risk. Guard blocked this request." : "We recommend rejecting this request.";
    } else if (tone === "warn") {
      title = approval ? `${token?.symbol || "Token"} approval requested` : "Review before signing";
      advice = approval ? "Check which address would get spending access." : "Check the request and the findings below.";
    }
    const version = chrome.runtime.getManifest().version;
    const txLabel = `${verdict.txCount} ${verdict.txCount === 1 ? "transaction" : "transactions"}`;
    const units = new Intl.NumberFormat("en-US", { maximumFractionDigits: 18 });
    const balances = verdict.balanceDiffs.map(diff => {
      const incoming = diff.direction === "IN";
      const value = Math.abs(diff.deltaUiAmount);
      const amount = value > 0 && value < 1e-18 ? value.toString() : units.format(value);
      return `<div class="row">
        <span>${escapeHtml(diff.asset)}${diff.isToken2022 ? " (Token-2022)" : ""}</span>
        <span class="amount" data-tone="${incoming ? "good" : "bad"}">${incoming ? "+" : "−"}${amount}</span>
      </div>`;
    }).join("");
    const audits = verdict.tokenAudits.map(token => {
      const color = token.classification === "SAFE" ? "good" : token.classification === "CRITICAL" ? "bad" : "warn";
      return `<div class="row">
        <span>${escapeHtml(token.symbol || token.mintAddress)}</span>
        <span class="audit" data-tone="${color}">${escapeHtml(token.classification)} · ${escapeHtml(String(token.riskScore))}/100</span>
      </div>`;
    }).join("");
    const findings = verdict.reasons.map(reason => `<li>${escapeHtml(reason)}</li>`).join("");

    let signedFields = "";
    if (payload.walletMethod === "signIn") {
      signedFields = payload.signInInput && Object.keys(payload.signInInput).length
        ? JSON.stringify(payload.signInInput, null, 2) : "The wallet will supply the sign-in fields.";
    } else if (payload.walletMethod === "signMessage" && typeof payload.signMessageBytesBase64 === "string") {
      const encoded = payload.signMessageBytesBase64;
      signedFields = "Base64 bytes\n" + encoded;
      try {
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        signedFields = (payload.signMessageFormat === "string" ? "Submitted string" : "UTF-8 bytes") +
          "\n" + JSON.stringify(text) + "\n\n" + signedFields;
      } catch { /* Binary messages are displayed in full as Base64. */ }
    }
    const localSolanaReview = verdict.localReports.map(report => report.instructions.map(instruction => {
      const action = reviewSolanaInstruction(instruction);
      switch (action.kind) {
        case "transfer":
          return `<li><strong>Transfer ${displayUnits(BigInt(action.lamports), 9)} SOL</strong><br>Recipient <code>${escapeHtml(action.recipient)}</code></li>`;
        case "approval":
          return `<li><strong>Grant permission to spend up to ${escapeHtml(action.limit)} ${escapeHtml(action.unit)}</strong><br>Delegate <code>${escapeHtml(action.delegate)}</code><br>Token account <code>${escapeHtml(action.account)}</code>${action.mint ? `<br>Mint <code>${escapeHtml(action.mint)}</code>` : ""}</li>`;
        case "unresolved":
          return "<li>Could not fully inspect this instruction. One or more lookup-table addresses are unresolved.</li>";
        case "unsupported":
          return `<li>${escapeHtml(instruction.instructionName)} · Effect details unavailable in this local review.</li>`;
      }
    }).join(""));
    const solanaDetails = localSolanaReview.length ? `<section>
      <h2>Solana instructions</h2>
      ${localSolanaReview.map((items, index) => `<ol aria-label="Transaction ${index + 1}">${items || "<li>No instructions decoded.</li>"}</ol>`).join("")}
      ${payload.solTransferReviewCode ? `<details>
        <summary>Compare after the transfer in Wallet Incident</summary>
        <p class="muted">Copy this code before continuing. After the transfer, look up its Solana mainnet signature in <a href="https://sol-shield.xyz/wallet-incident" target="_blank" rel="noreferrer">Wallet Incident</a> and paste the code to compare.</p>
        <input aria-label="Transfer review code" readonly value="${escapeHtml(payload.solTransferReviewCode)}">
      </details>` : ""}
    </section>` : "";

    const evmDetails = evm ? `<section>
      <h2>Wallet request · ${escapeHtml(network)}</h2>
      <dl class="facts">
        <dt>Action</dt><dd>${escapeHtml(evm.summary)}</dd>
        ${contract ? `<dt>Contract</dt><dd><code>${escapeHtml(contract)}</code></dd>` : ""}
        ${evm.spenderDetected ? `<dt>Spender</dt><dd><code>${escapeHtml(evm.spenderDetected)}</code></dd>` : ""}
      </dl>
    </section>` : "";

    const checks = held ? "" : `
      ${verdict.timeoutUnverified ? `<p class="note">Local checks only. The server could not verify this request.</p>` : ""}
      ${signedFields ? `<section><h2>Signing request</h2><pre dir="ltr">${escapeHtml(signedFields)}</pre></section>` : ""}
      ${balances ? `<section>
        <h2 class="row">Estimated balance changes <span class="muted">${txLabel}</span></h2>
        ${balances}
      </section>` : verdict.txCount ? `<section class="muted">${txLabel} · No balance change decoded. Check permissions separately.</section>` : ""}
      ${solanaDetails}
      ${audits ? `<section><h2>Token security</h2>${audits}</section>` : ""}
      <section>
        <h2>Security findings</h2>
        ${findings ? `<ul>${findings}</ul>` : '<p class="muted">No additional findings to display.</p>'}
      </section>
      ${verdict.veniceSummary ? `<section><h2>Venice AI summary</h2><p>${escapeHtml(verdict.veniceSummary)}</p></section>` : ""}
    `;
    const privacy = held ? "Checked locally in Browser Guard." : `${escapeHtml(verdict.privacyAttestation)} · Formal Firewall Model (Lean 4)`;
    const approve = held ? "" : `<button id="solsh-approve" class="button${tone === "good" ? " primary" : ""}"
      type="button" ${verdict.requiresTypedConfirmation ? "disabled" : ""}>
      ${verdict.decision === "BLOCK" ? "Proceed anyway" : "Continue to wallet"}
    </button>`;

    shadow.innerHTML = `
      <link rel="stylesheet" href="guard.css">
      <link rel="stylesheet" href="review.css">
      <div class="review" role="dialog" aria-modal="true" aria-labelledby="decision" data-tone="${tone}">
        <header class="bar">
          <div class="brand">
            <img src="icons/icon128.png" alt="">
            <div>SolShield<small>Browser Guard</small></div>
          </div>
          <div class="request"><bdi>${escapeHtml(payload.walletName)}</bdi><code>${escapeHtml(payload.walletMethod)}</code></div>
        </header>
        <div class="content" tabindex="0" role="region" aria-label="Request details">
          <div class="row site" data-tone="${domain.tone}">
            <div class="label">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                <circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>
              </svg>
              <strong dir="ltr">${escapeHtml(verdict.domainEvaluation.hostname)}</strong>
            </div>
            <span>${escapeHtml(domain.text)}</span>
          </div>
          <div class="verdict">
            <svg viewBox="0 0 32 36" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
              <path d="M16 2C12 5 8 6 3 7v9c0 9 7 15 13 18 6-3 13-9 13-18V7C24 6 20 5 16 2Z"/>
              <path d="${icons[tone]}" transform="translate(4 5)"/>
            </svg>
            <div><h1 id="decision">${escapeHtml(title)}</h1><p>${advice}</p></div>
            ${held ? "" : `<div class="score">Risk score<strong>${verdict.riskScore}/99</strong></div>`}
          </div>
          ${claim ? `<section class="claim" id="solsh-claim-assessment" aria-labelledby="solsh-claim-heading">
              <h2 id="solsh-claim-heading">Claim Only review</h2>
              <dl class="facts">
                <dt>Your intent</dt><dd>Claim a reward without sending assets or granting spending access.</dd>
                <dt>Site request</dt><dd>${escapeHtml(claim.summary)}</dd>
              </dl>
              ${claim.detail ? `<p>${escapeHtml(claim.detail)}</p>` : ""}
            </section>` : ""}
          ${evmDetails}
          ${checks}
          <details id="verification">
            <summary>Privacy and verification · v${escapeHtml(version)}</summary>
            <p>${privacy}</p>
          </details>
          ${!held && verdict.requiresTypedConfirmation ? `<div class="allow-gate">
            <label for="solsh-allow-input">To override this block, type <strong>ALLOW</strong>.</label>
            <input id="solsh-allow-input" type="text" autocomplete="off" spellcheck="false" placeholder="Type ALLOW">
          </div>` : ""}
        </div>
        <footer class="actions">
          <button id="solsh-reject" type="button" class="button${tone !== "good" ? " primary" : ""}" aria-keyshortcuts="Escape">
            Reject request <kbd aria-hidden="true">Esc</kbd>
          </button>
          ${approve}
        </footer>
      </div>
    `;

    const rejectBtn = shadow.getElementById("solsh-reject") as HTMLButtonElement;
    const approveBtn = shadow.getElementById(
      "solsh-approve"
    ) as HTMLButtonElement | null;
    const allowInput = shadow.getElementById(
      "solsh-allow-input"
    ) as HTMLInputElement | null;

    function cleanup(result: boolean) {
      window.removeEventListener("keydown", onKeyDown, true);
      host.remove();
      resolve(result && !held);
    }

    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cleanup(false);
      }
    }

    if (allowInput && approveBtn) {
      allowInput.addEventListener("input", () => {
        approveBtn.disabled = allowInput.value.trim() !== "ALLOW";
      });
    }

    const reviewCode = shadow.querySelector<HTMLInputElement>("input[readonly]");
    reviewCode?.addEventListener("focus", () => reviewCode.select());

    rejectBtn.addEventListener("click", () => cleanup(false));
    approveBtn?.addEventListener("click", (event) => {
      if (!event.isTrusted) return;
      if (verdict.requiresTypedConfirmation) {
        if (!allowInput || allowInput.value.trim() !== "ALLOW") return;
      }
      cleanup(true);
    });

    window.addEventListener("keydown", onKeyDown, true);
    document.getElementById("review-status")!.hidden = true;
    document.body.appendChild(host);
    rejectBtn.focus({ preventScroll: true });
  });
}
