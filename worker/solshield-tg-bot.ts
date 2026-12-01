import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { runBuildCheckInvestigation } from "../src/lib/buildcheck/orchestrator";
import { formatTelegramProofDispatchHtml } from "../src/lib/buildcheck/proof-dispatch";
import { inspectEip7702AcrossChains } from "../src/lib/eip7702-inspector";
import { findLeansolPresetById } from "../src/lib/leansol-presets";
import { executeLeansolShadowSimulation } from "../src/lib/leansol-simulator";
import {
  resolveCachedShieldTier,
  verifyShieldHolderTier,
} from "../src/lib/shield-tier";
import {
  formatTxAutopsyTelegramHtml,
  runUniversalTxAutopsy,
} from "../src/lib/tx-autopsy";
import {
  deriveWatchdogStatus,
  detectProjectMutations,
  makeWatchedProjectId,
  normalizeGithubRepoSlug,
  normalizeWebsiteTarget,
  probeProjectWatchdogSnapshot,
  type WatchedProjectRecord,
} from "../src/lib/project-watchdog";
import {
  fetchWatchedWalletActivity,
  getChainDisplayName,
  getWatchedWalletExplorerUrl,
  normalizeWatchedAddress,
} from "../src/lib/wallet-watch-tracker";
import {
  parseBooleanEnv,
  parsePositiveIntEnv,
  sleepInterruptible,
  startBotHealthServer,
  syncBuildCheckReportToWeb,
  syncScannedTokenToWeb,
} from "./bot-shared";
import { renderEvidenceCardPng } from "./card-renderer";
import { loadLocalEnvFiles } from "./env-loader";
import {
  answerTgCallbackQuery,
  buildTelegramInlineKeyboard,
  deleteTgMessage,
  deleteTgWebhook,
  escapeTgHtml,
  fetchTgBotMe,
  fetchTgUpdates,
  formatTelegramAuditCaption,
  formatTelegramHelpText,
  isTransientTgPollError,
  resolveTelegramMessageAction,
  sanitizeTgErrorMessage,
  sendTgChatAction,
  sendTgEvidencePhoto,
  sendTgTextMessage,
  setTgCommands,
  TgApiError,
  type TgBotConfig,
  type TgMessage,
  type TgUpdate,
} from "./tg-client";
import {
  clearTgChatHolderWallet,
  evaluateTgScanGuard,
  getTgChatHolderWallet,
  getTgScansTodayCount,
  listTgWatchedProjects,
  listTgWatchedWallets,
  loadTgBotState,
  recordTgScanCompleted,
  recordTgUpdateSeen,
  removeTgWatchedProject,
  removeTgWatchedWallet,
  saveTgBotState,
  setTgChatHolderWallet,
  upsertTgWatchedProject,
  upsertTgWatchedWallet,
  type TgBotPersistedState,
} from "./tg-state";

loadLocalEnvFiles();

const MAX_CALLBACK_HASH_CACHE = 500;
const callbackTargetByHash = new Map<string, string>();

function registerCallbackTarget(target: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(target)
    .digest("hex")
    .slice(0, 16);
  if (callbackTargetByHash.size >= MAX_CALLBACK_HASH_CACHE) {
    const oldestKey = callbackTargetByHash.keys().next().value;
    if (oldestKey) callbackTargetByHash.delete(oldestKey);
  }
  callbackTargetByHash.set(hash, target);
  return hash;
}

function resolveCallbackRescanTarget(data: string): string | null {
  if (data.startsWith("rescan:")) {
    const raw = data.slice("rescan:".length).trim();
    return raw.length >= 32 && raw.length <= 44 ? raw : null;
  }
  if (data.startsWith("rescan_h:")) {
    const hash = data.slice("rescan_h:".length).trim();
    return callbackTargetByHash.get(hash) ?? null;
  }
  return null;
}

function getTgRuntimeConfig(): {
  botToken: string;
  botHandleFallback: string;
  appPublicUrl: string;
} {
  return {
    botToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || "",
    botHandleFallback: (
      process.env.TG_BOT_HANDLE?.trim() ||
      process.env.BOT_X_HANDLE?.trim() ||
      "usesolshield"
    ).replace(/^@/, ""),
    appPublicUrl: process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://sol-shield.xyz",
  };
}

function parseAllowedChatIds(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function runSingleCheckCli(rawTarget: string): Promise<void> {
  const { botHandleFallback, appPublicUrl } = getTgRuntimeConfig();
  const syncEnabled = parseBooleanEnv(process.env.BOT_SYNC_TO_WEB, false);
  console.log(`[SolShield TG Bot CLI] Auditing target: ${rawTarget}`);

  const report = await runBuildCheckInvestigation(rawTarget, {
    enableBrowser: true,
    onEvent: (ev) => {
      if (ev.type === "step") {
        console.log(
          `  [+${(ev.elapsedMs / 1000).toFixed(1)}s] ${ev.title} — ${ev.detail}`
        );
      } else if (ev.type === "collector") {
        console.log(
          `  [Collector:${ev.collector}] (${ev.status}) ${ev.summary}`
        );
      }
    },
  });

  await Promise.all([
    syncScannedTokenToWeb(report, appPublicUrl, syncEnabled),
    syncBuildCheckReportToWeb(report, appPublicUrl, syncEnabled),
  ]);

  const { filePath } = await renderEvidenceCardPng(report, undefined, {
    botHandle: botHandleFallback,
    appPublicUrl,
  });
  const callbackHash = report.target.mintAddress
    ? undefined
    : registerCallbackTarget(report.target.normalizedUrl || rawTarget);
  const caption = formatTelegramAuditCaption(report, appPublicUrl);
  const dispatchHtml = formatTelegramProofDispatchHtml(report, appPublicUrl);
  const keyboard = buildTelegramInlineKeyboard(report, appPublicUrl, callbackHash);

  console.log("\n=== TELEGRAM RESULT ===");
  console.log(`Verdict        : ${report.verdict} (${report.authenticityScore}/100)`);
  console.log(`Inference      : ${report.inferenceMode}`);
  console.log(`PNG Card       : ${filePath}`);
  console.log(`Caption Length : ${caption.length}/1024 chars`);
  console.log("Telegram HTML Caption:\n" + "-".repeat(50) + `\n${caption}\n` + "-".repeat(50));
  console.log("Telegram Proof Dispatch Follow-up:\n" + "-".repeat(50) + `\n${dispatchHtml}\n` + "-".repeat(50));
  console.log("Inline Keyboard:\n" + JSON.stringify(keyboard, null, 2));
}

async function executeScanAndReply(params: {
  config: TgBotConfig;
  state: TgBotPersistedState;
  stateFile: string;
  chatId: number;
  userId?: number;
  replyToMessageId?: number;
  target: string;
  forceRefresh: boolean;
  syncEnabled: boolean;
  inFlightChats: Set<string>;
}): Promise<void> {
  const chatKey = String(params.chatId);
  if (params.inFlightChats.has(chatKey)) {
    await sendTgTextMessage(params.config, {
      chatId: params.chatId,
      replyToMessageId: params.replyToMessageId,
      text: "⏳ An audit is already running in this chat — please wait for it to finish.",
    }).catch(() => {});
    return;
  }

  params.inFlightChats.add(chatKey);
  let statusMsg: TgMessage | null = null;
  let renderedFilePath: string | null = null;

  try {
    recordTgScanCompleted(params.state, params.chatId, params.userId);
    saveTgBotState(params.stateFile, params.state);
    await sendTgChatAction(params.config, params.chatId, "typing").catch(() => {});
    const safeTargetPreview = escapeTgHtml(
      params.target.length > 56 ? `${params.target.slice(0, 53)}...` : params.target
    );
    statusMsg = await sendTgTextMessage(params.config, {
      chatId: params.chatId,
      replyToMessageId: params.replyToMessageId,
      parseMode: "HTML",
      disableWebPagePreview: true,
      text: `🔍 <b>SolShield BuildCheck</b> auditing <code>${safeTargetPreview}</code>...\n<i>Running on-chain, DEX, GitHub &amp; live browser checks...</i>`,
    }).catch(() => null);

    const report = await runBuildCheckInvestigation(params.target, {
      enableBrowser: true,
      forceRefresh: params.forceRefresh,
    });

    if (report.shareable === false) {
      await sendTgTextMessage(params.config, {
        chatId: params.chatId,
        replyToMessageId: params.replyToMessageId,
        text: "Submit a public URL without parameters to run a shareable audit here.",
      });
      return;
    }

    await Promise.all([
      syncScannedTokenToWeb(
        report,
        params.config.appPublicUrl,
        params.syncEnabled
      ),
      syncBuildCheckReportToWeb(
        report,
        params.config.appPublicUrl,
        params.syncEnabled
      ),
    ]);

    const rendered = await renderEvidenceCardPng(report, undefined, {
      botHandle: params.config.botUsername || "usesolshield",
      appPublicUrl: params.config.appPublicUrl,
    }).catch(() => {
      console.warn("[Evidence Card] PNG rendering unavailable. Using the text report.");
      return null;
    });
    renderedFilePath = rendered?.filePath ?? null;

    const callbackHash = report.target.mintAddress
      ? undefined
      : registerCallbackTarget(params.target);
    const caption = formatTelegramAuditCaption(report, params.config.appPublicUrl);
    const replyMarkup = buildTelegramInlineKeyboard(
      report,
      params.config.appPublicUrl,
      callbackHash
    );

    const destination = {
      chatId: params.chatId,
      replyToMessageId: params.replyToMessageId,
      replyMarkup,
    };
    let sentMessage: TgMessage | null;
    if (rendered) {
      await sendTgChatAction(params.config, params.chatId, "upload_photo").catch(() => {});
      sentMessage = await sendTgEvidencePhoto(params.config, {
        ...destination,
        pngBuffer: rendered.pngBuffer,
        caption,
      });
    } else {
      sentMessage = await sendTgTextMessage(params.config, {
        ...destination,
        text: caption,
        parseMode: "HTML",
        disableWebPagePreview: true,
      });
    }

    if (parseBooleanEnv(process.env.TG_SEND_DISPATCH_STORY, true)) {
      const dispatchHtml = formatTelegramProofDispatchHtml(
        report,
        params.config.appPublicUrl
      );
      await sendTgTextMessage(params.config, {
        chatId: params.chatId,
        replyToMessageId: sentMessage?.message_id || params.replyToMessageId,
        parseMode: "HTML",
        disableWebPagePreview: true,
        text: dispatchHtml,
      }).catch((dispatchErr) => {
        console.warn(
          "[TG Dispatch Warn] Follow-up Proof Dispatch message skipped:",
          dispatchErr instanceof Error ? dispatchErr.message : dispatchErr
        );
      });
    }

    console.log(
      `[TG POSTED] chat=${params.chatId} verdict=${report.verdict} (${report.authenticityScore}/100) target=${params.target}`
    );
  } catch (err) {
    const cleanErr = sanitizeTgErrorMessage(
      err instanceof Error ? err.message : String(err),
      params.config.botToken
    );
    console.error(`[TG Scan Error] chat=${params.chatId} target=${params.target}:`, cleanErr);
    await sendTgTextMessage(params.config, {
      chatId: params.chatId,
      replyToMessageId: params.replyToMessageId,
      parseMode: "HTML",
      disableWebPagePreview: true,
      text: `❌ Could not audit target:\n<code>${escapeTgHtml(cleanErr.slice(0, 260))}</code>`,
    }).catch(() => {});
  } finally {
    if (statusMsg) {
      await deleteTgMessage(params.config, params.chatId, statusMsg.message_id);
    }
    if (renderedFilePath) {
      try {
        fs.unlinkSync(renderedFilePath);
      } catch {
        // Ignore cleanup failure
      }
    }
    params.inFlightChats.delete(chatKey);
  }
}

async function runDaemonLoop(): Promise<void> {
  const { botToken, appPublicUrl } = getTgRuntimeConfig();
  if (!botToken) {
    console.error(
      "[SolShield TG Bot] Missing TELEGRAM_BOT_TOKEN.\n" +
        "1. Create a bot via @BotFather on Telegram and copy the token.\n" +
        "2. Set TELEGRAM_BOT_TOKEN=<token> in .env or Railway service variables.\n" +
        "Tip: Test local Telegram card + caption formatting without a token via:\n" +
        '  npm run bot:tg:check -- "CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx"'
    );
    process.exit(1);
  }

  const pollTimeoutSec = Math.min(
    50,
    Math.max(5, parsePositiveIntEnv(process.env.TG_POLL_TIMEOUT_SEC, 25, 5))
  );
  const maxMessageAgeMinutes = parsePositiveIntEnv(
    process.env.TG_MAX_MESSAGE_AGE_MINUTES,
    15,
    0
  );
  const userCooldownMs = parsePositiveIntEnv(
    process.env.TG_USER_COOLDOWN_MS,
    20_000,
    0
  );
  const chatCooldownMs = parsePositiveIntEnv(
    process.env.TG_CHAT_COOLDOWN_MS,
    4_000,
    0
  );
  const maxScansPerDay = parsePositiveIntEnv(
    process.env.TG_MAX_SCANS_PER_DAY,
    200,
    0
  );
  const dropPendingOnStart = parseBooleanEnv(
    process.env.TG_DROP_PENDING_ON_START,
    false
  );
  const syncEnabled = parseBooleanEnv(process.env.BOT_SYNC_TO_WEB, true);
  const allowedChatIds = parseAllowedChatIds(process.env.TG_ALLOWED_CHAT_IDS);
  const healthPort = parsePositiveIntEnv(
    process.env.TG_HEALTH_PORT || process.env.PORT,
    0,
    0
  );
  const stateFile = path.resolve(
    process.cwd(),
    process.env.TG_BOT_STATE_FILE?.trim() || "worker/data/tg-bot-state.json"
  );

  const state = loadTgBotState(stateFile);
  const config: TgBotConfig = {
    botToken,
    botUsername: state.botUsername || undefined,
    appPublicUrl,
  };

  await deleteTgWebhook(config, dropPendingOnStart);
  const me = await fetchTgBotMe(config);
  config.botUsername = me.username || state.botUsername || "usesolshield_bot";
  state.botId = me.id;
  state.botUsername = config.botUsername;
  saveTgBotState(stateFile, state);

  await setTgCommands(config).catch((err) => {
    console.warn(
      "[SolShield TG Bot] Could not set Telegram command menu:",
      err instanceof Error ? err.message : err
    );
  });

  console.log(`[SolShield TG Bot] Authenticated @${config.botUsername} (id=${me.id})`);
  console.log(
    `[SolShield TG Bot] Polling timeout=${pollTimeoutSec}s · userCooldown=${userCooldownMs / 1000}s · chatCooldown=${chatCooldownMs / 1000}s · dailyCap=${maxScansPerDay || "unlimited"}`
  );
  console.log(`[SolShield TG Bot] State file: ${stateFile}`);
  if (allowedChatIds.length > 0) {
    console.log(
      `[SolShield TG Bot] Chat allowlist active (${allowedChatIds.length} chat ID(s))`
    );
  }

  const healthServer =
    healthPort > 0
      ? startBotHealthServer({
          port: healthPort,
          logPrefix: "[SolShield TG Bot]",
          getStatusPayload: () => ({
            ok: true,
            service: "solshield-telegram-bot",
            botUsername: `@${config.botUsername || "unknown"}`,
            scansTodayCount: getTgScansTodayCount(state),
            maxScansPerDay,
            lastUpdateId: state.lastUpdateId,
            lastPollAt: state.lastPollAt || null,
            lastReplyAt: state.lastReplyAt || null,
            lastError: state.lastError || null,
          }),
        })
      : null;

  let stopping = false;
  let lastWalletWatchPollMs = 0;
  let lastProjectWatchPollMs = 0;
  const WALLET_WATCH_INTERVAL_MS = 90_000;
  const PROJECT_WATCH_INTERVAL_MS = 5 * 60_000;
  const shutdownController = new AbortController();
  const inFlightChats = new Set<string>();
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    shutdownController.abort();
    console.log("\n[SolShield TG Bot] Gracefully shutting down...");
    healthServer?.close();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  let consecutiveTransientErrors = 0;
  while (!stopping) {
    let errorSleepMs = 0;
    try {
      state.lastPollAt = new Date().toISOString();
      const offset =
        state.lastUpdateId !== null ? state.lastUpdateId + 1 : undefined;
      const updates: TgUpdate[] = await fetchTgUpdates(
        config,
        offset,
        pollTimeoutSec,
        { signal: shutdownController.signal }
      );
      consecutiveTransientErrors = 0;
      state.lastError = null;
      saveTgBotState(stateFile, state);

      for (const update of updates) {
        if (stopping) break;
        if (state.processedUpdateIds.includes(update.update_id)) {
          continue;
        }

        recordTgUpdateSeen(state, update.update_id);
        saveTgBotState(stateFile, state);

        if (update.callback_query) {
          const cb = update.callback_query;
          const cbMsg = cb.message;
          const rescanTarget = cb.data
            ? resolveCallbackRescanTarget(cb.data)
            : null;
          if (!cbMsg || !rescanTarget) {
            await answerTgCallbackQuery(
              config,
              cb.id,
              "Target expired — please run /scan again."
            ).catch(() => {});
            continue;
          }

          const guard = evaluateTgScanGuard({
            updateId: -1, // Already tracked via recordTgUpdateSeen above
            chatId: cbMsg.chat.id,
            userId: cb.from.id,
            messageDateSec: Math.floor(Date.now() / 1000),
            state,
            allowedChatIds,
            maxMessageAgeMinutes: 0,
            userCooldownMs,
            chatCooldownMs,
            maxScansPerDay,
          });

          if (!guard.allow) {
            const msgText =
              guard.reason === "daily_limit_reached"
                ? "Daily scan cap reached. Try again after UTC midnight."
                : guard.reason === "chat_not_allowed"
                  ? "This chat is not allowlisted."
                  : `Please wait ${guard.retryAfterSec ?? 10}s before re-scanning.`;
            await answerTgCallbackQuery(config, cb.id, msgText, true).catch(
              () => {}
            );
            continue;
          }

          await answerTgCallbackQuery(config, cb.id, "🔄 Running live re-scan...").catch(
            () => {}
          );

          await executeScanAndReply({
            config,
            state,
            stateFile,
            chatId: cbMsg.chat.id,
            userId: cb.from.id,
            replyToMessageId: cbMsg.message_id,
            target: rescanTarget,
            forceRefresh: true,
            syncEnabled,
            inFlightChats,
          });
          continue;
        }

        const msg = update.message;
        if (!msg) continue;

        if (
          allowedChatIds.length > 0 &&
          !allowedChatIds.includes(String(msg.chat.id))
        ) {
          continue;
        }

        const action = resolveTelegramMessageAction(
          msg,
          config.botUsername,
          state.botId ?? undefined
        );

        if (action.kind === "ignore") continue;

        if (action.kind === "command") {
          const chatTier = await resolveCachedShieldTier(
            getTgChatHolderWallet(state, msg.chat.id)
          );
          const replyText =
            action.command === "status"
              ? [
                  `🛡 <b>SolShield BuildCheck Bot</b> (<code>@${escapeTgHtml(config.botUsername || "solshield")}</code>)`,
                  `• Status: <b>Online</b>`,
                  `• Venice AI: <b>${process.env.VENICE_API_KEY?.trim() ? "Zero-Retention Live" : "Deterministic Mode"}</b>`,
                  `• Scans Today: <b>${getTgScansTodayCount(state)}</b>${maxScansPerDay > 0 ? ` / ${maxScansPerDay}` : ""}`,
                  `• $SHIELD Tier: <b>${escapeTgHtml(chatTier.tier.label)} (${chatTier.tier.id})</b>${chatTier.walletAddress ? ` · ${chatTier.balanceUi.toLocaleString("en-US")} $SHIELD` : ""}`,
                  `• Watched Wallets: <b>${listTgWatchedWallets(state, msg.chat.id).length}/${chatTier.tier.maxWatchedWallets}</b> · Watchdog: <b>${listTgWatchedProjects(state, msg.chat.id).length}/${chatTier.tier.maxWatchedProjects}</b>`,
                  `• Web Auditor: ${escapeTgHtml(appPublicUrl)}/buildcheck`,
                ].join("\n")
              : action.command === "tier"
                ? (() => {
                    const wCount = listTgWatchedWallets(state, msg.chat.id).length;
                    const pCount = listTgWatchedProjects(state, msg.chat.id).length;
                    const linked = chatTier.walletAddress;
                    const shortLinked = linked
                      ? `${linked.slice(0, 6)}...${linked.slice(-6)}`
                      : null;
                    const nextLine = chatTier.nextTier
                      ? `• Next Tier: <b>${escapeTgHtml(chatTier.nextTier.label)}</b> (${chatTier.nextTier.minTokens.toLocaleString("en-US")}+ $SHIELD → ${chatTier.nextTier.maxWatchedWallets} wallets / ${chatTier.nextTier.maxWatchedProjects} projects)`
                      : `• Top tier unlocked! Maximum Watchdog &amp; wallet slots active.`;
                    return [
                      `🛡 <b>$SHIELD Holder Tier — ${escapeTgHtml(chatTier.tier.label)} (${chatTier.tier.id})</b>`,
                      linked
                        ? `• Linked Wallet: <code>${escapeTgHtml(shortLinked!)}</code> (read-only)`
                        : `• Linked Wallet: <i>None — link via <code>/linkwallet &lt;solana_wallet&gt;</code></i>`,
                      `• Verified Balance: <b>${chatTier.balanceUi.toLocaleString("en-US")} $SHIELD</b>`,
                      `• Watched Wallets: <b>${wCount}/${chatTier.tier.maxWatchedWallets}</b>`,
                      `• Proof-of-Ship Watchdog: <b>${pCount}/${chatTier.tier.maxWatchedProjects}</b>`,
                      `• Priority Alert Queue: <b>${chatTier.tier.priorityTgAlerts ? "Active" : "Standard"}</b>`,
                      nextLine,
                      "",
                      `Zero custody · zero lockup · Verify on Web: ${escapeTgHtml(appPublicUrl)}/shield`,
                    ].join("\n");
                  })()
              : action.command === "watchlist"
                ? (() => {
                    const list = listTgWatchedWallets(state, msg.chat.id);
                    if (list.length === 0) {
                      return [
                        `👁 <b>No wallets watched in this chat yet</b> (${chatTier.tier.id}: 0/${chatTier.tier.maxWatchedWallets} slots).`,
                        "",
                        "Usage: <code>/watch &lt;wallet_address&gt; [chain] [label]</code>",
                        "Chains: <code>solana</code>, <code>robinhood</code>, <code>ethereum</code>, <code>base</code>, <code>arbitrum</code>",
                      ].join("\n");
                    }
                    const lines = list.map((w, idx) => {
                      const url = getWatchedWalletExplorerUrl(w.address, w.chain);
                      const shortAddr = `${w.address.slice(0, 6)}...${w.address.slice(-4)}`;
                      return `${idx + 1}. <b>${escapeTgHtml(getChainDisplayName(w.chain))}</b> · <a href="${escapeTgHtml(url)}"><code>${escapeTgHtml(shortAddr)}</code></a>${w.label ? ` — ${escapeTgHtml(w.label)}` : ""}${w.lastNativeBalance ? ` (${escapeTgHtml(w.lastNativeBalance)})` : ""}`;
                    });
                    return [
                      `👁 <b>Watched Wallets (${list.length}/${chatTier.tier.maxWatchedWallets} · ${chatTier.tier.id})</b>`,
                      ...lines,
                      "",
                      `Remove with <code>/unwatch &lt;address&gt;</code> · Upgrade slots: <code>/linkwallet &lt;solana_wallet&gt;</code> · Web: ${escapeTgHtml(appPublicUrl)}/wallets`,
                    ].join("\n");
                  })()
                : action.command === "watchprojects"
                  ? (() => {
                      const list = listTgWatchedProjects(state, msg.chat.id);
                      if (list.length === 0) {
                        return [
                          `🛡 <b>No projects monitored by Proof-of-Ship Watchdog yet</b> (${chatTier.tier.id}: 0/${chatTier.tier.maxWatchedProjects} slots).`,
                          "",
                          "Usage: <code>/watchproject &lt;CA|owner/repo|https://url&gt; [chain] [label]</code>",
                          `Web Dashboard: ${escapeTgHtml(appPublicUrl)}/watchdog`,
                        ].join("\n");
                      }
                      const lines = list.map(
                        (p, idx) =>
                          `${idx + 1}. <b>[${escapeTgHtml(p.status)}]</b> ${escapeTgHtml(p.label)} (${escapeTgHtml(p.chain)})`
                      );
                      return [
                        `🛡 <b>Proof-of-Ship Watchdog (${list.length}/${chatTier.tier.maxWatchedProjects} · ${chatTier.tier.id})</b>`,
                        ...lines,
                        "",
                        `Remove with <code>/unwatchproject &lt;target&gt;</code> · Upgrade slots: <code>/linkwallet &lt;solana_wallet&gt;</code> · Web: ${escapeTgHtml(appPublicUrl)}/watchdog`,
                      ].join("\n");
                    })()
                : formatTelegramHelpText(config.botUsername);
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            disableWebPagePreview: true,
            text: replyText,
          }).catch(() => {});
          continue;
        }

        if (action.kind === "link_wallet") {
          if (!action.address) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: [
                "🔗 <b>Link $SHIELD Holder Wallet (Read-Only)</b>",
                "Usage: <code>/linkwallet &lt;solana_public_wallet&gt;</code>",
                "",
                "Zero signing, zero custody — checks your live on-chain $SHIELD balance to unlock up to <b>50</b> watched wallets, <b>50</b> Watchdog projects, and priority alerts.",
                `Tiers: ${escapeTgHtml(appPublicUrl)}/shield`,
              ].join("\n"),
            }).catch(() => {});
            continue;
          }
          await sendTgChatAction(config, msg.chat.id, "typing").catch(() => {});
          try {
            const verified = await verifyShieldHolderTier(action.address);
            if (verified.walletAddress) {
              setTgChatHolderWallet(state, msg.chat.id, verified.walletAddress);
              saveTgBotState(stateFile, state);
            }
            const nextHint = verified.nextTier
              ? `Need <b>${verified.tokensToNextTier.toLocaleString("en-US")}</b> more $SHIELD for <b>${escapeTgHtml(verified.nextTier.label)}</b> (${verified.nextTier.maxWatchedWallets} slots).`
              : "Maximum tier unlocked!";
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: [
                `✅ <b>$SHIELD Wallet Linked (Read-Only)</b>`,
                `• Wallet: <code>${escapeTgHtml(verified.walletAddress || action.address)}</code>`,
                `• Live Balance: <b>${verified.balanceUi.toLocaleString("en-US")} $SHIELD</b>`,
                `• Active Tier: <b>${escapeTgHtml(verified.tier.label)} (${verified.tier.id})</b>`,
                `• Unlocked Slots: <b>${verified.tier.maxWatchedWallets} wallets</b> · <b>${verified.tier.maxWatchedProjects} Watchdog projects</b>`,
                `• Priority Alerts: <b>${verified.tier.priorityTgAlerts ? "Active" : "Standard"}</b>`,
                nextHint,
              ].join("\n"),
            }).catch(() => {});
          } catch (err) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: `⚠️ ${escapeTgHtml(err instanceof Error ? err.message : "Could not verify Solana wallet address.")}`,
            }).catch(() => {});
          }
          continue;
        }

        if (action.kind === "unlink_wallet") {
          const cleared = clearTgChatHolderWallet(state, msg.chat.id);
          saveTgBotState(stateFile, state);
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            text: cleared
              ? "✅ Unlinked $SHIELD holder wallet. This chat is now on <b>Public Shield (FREE: 2 wallets / 2 projects)</b>."
              : "ℹ️ No $SHIELD holder wallet was linked in this chat.",
          }).catch(() => {});
          continue;
        }

        if (action.kind === "watch_wallet") {
          const norm = normalizeWatchedAddress(action.address, action.chain);
          if (!norm.valid) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: "Usage: <code>/watch &lt;Solana_or_0x_wallet&gt; [robinhood|base|eth|solana] [label]</code>",
            }).catch(() => {});
            continue;
          }
          const chatTier = await resolveCachedShieldTier(
            getTgChatHolderWallet(state, msg.chat.id)
          );
          const maxWallets = chatTier.tier.maxWatchedWallets;
          const existingWallets = listTgWatchedWallets(state, msg.chat.id);
          const normCheckAddr =
            norm.chain === "solana" ? norm.address : norm.address.toLowerCase();
          const alreadyWatched = existingWallets.some(
            (w) =>
              w.chain === norm.chain &&
              (w.chain === "solana"
                ? w.address === normCheckAddr
                : w.address.toLowerCase() === normCheckAddr)
          );
          if (!alreadyWatched && existingWallets.length >= maxWallets) {
            const nextNote = chatTier.nextTier
              ? `Hold <b>${chatTier.nextTier.minTokens.toLocaleString("en-US")}+ $SHIELD</b> (${escapeTgHtml(chatTier.nextTier.label)}) and run <code>/linkwallet &lt;solana_wallet&gt;</code> to unlock <b>${chatTier.nextTier.maxWatchedWallets}</b> wallet slots.`
              : `Remove one with <code>/unwatch &lt;address&gt;</code>.`;
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: [
                `⚠️ <b>Watchlist limit reached (${existingWallets.length}/${maxWallets} · ${escapeTgHtml(chatTier.tier.label)})</b>`,
                nextNote,
                `Check tiers: ${escapeTgHtml(appPublicUrl)}/shield · Or free a slot with <code>/unwatch &lt;address&gt;</code>.`,
              ].join("\n"),
            }).catch(() => {});
            continue;
          }
          const initialSnap = await fetchWatchedWalletActivity({
            address: norm.address,
            chain: norm.chain,
            checkEip7702: chatTier.tier.eip7702DriftAlerts,
          }).catch(() => null);
          const up = upsertTgWatchedWallet(
            state,
            msg.chat.id,
            {
              address: norm.address,
              chain: norm.chain,
              label: action.label,
              addedAt: new Date().toISOString(),
              lastCheckedAt: initialSnap?.checkedAt || null,
              lastSeenTxHash: initialSnap?.latestTxHash || null,
              lastSummary: initialSnap?.latestSummary || null,
              lastNativeBalance: initialSnap?.nativeBalance || null,
              ...(initialSnap?.eip7702?.checked
                ? {
                    eip7702BaselineCaptured: true,
                    lastEip7702Delegate: initialSnap.eip7702.delegateAddress,
                  }
                : {}),
            },
            maxWallets
          );
          saveTgBotState(stateFile, state);
          if (up.reachedLimit) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: `⚠️ Chat watchlist limit reached (${up.count}/${maxWallets} · ${chatTier.tier.id}). Link a $SHIELD wallet with <code>/linkwallet &lt;solana_wallet&gt;</code> or remove one with <code>/unwatch &lt;address&gt;</code>.`,
            }).catch(() => {});
            continue;
          }
          const explorer = getWatchedWalletExplorerUrl(norm.address, norm.chain);
          const eipLine =
            norm.chain !== "solana"
              ? initialSnap?.eip7702?.checked
                ? initialSnap.eip7702.isDelegated
                  ? `⚠️ EIP-7702 Baseline: <b>DELEGATED</b> → <code>${escapeTgHtml(initialSnap.eip7702.delegateAddress ?? "")}</code> (${escapeTgHtml(initialSnap.eip7702.knownDelegateName ?? "UNVERIFIED CONTRACT")})`
                  : "🛡 EIP-7702 Drift Guard: <b>Active (Clean EOA baseline)</b>"
                : `ℹ️ EIP-7702 Drift Alerts: <i>Unlock at SCOUT (100K+ $SHIELD) via /linkwallet</i>`
              : null;
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            disableWebPagePreview: true,
            text: [
              `👁 <b>${up.added ? "Added to Watchlist" : "Updated Watchlist"}</b> (${escapeTgHtml(getChainDisplayName(norm.chain))} · ${up.count}/${maxWallets} ${chatTier.tier.id})`,
              `Wallet: <a href="${escapeTgHtml(explorer)}"><code>${escapeTgHtml(norm.address)}</code></a>`,
              action.label ? `Label: <b>${escapeTgHtml(action.label)}</b>` : null,
              initialSnap?.nativeBalance ? `Balance: <b>${escapeTgHtml(initialSnap.nativeBalance)}</b>` : null,
              initialSnap?.latestSummary ? `Latest: <i>${escapeTgHtml(initialSnap.latestSummary)}</i>` : null,
              eipLine,
              "Alerts will post here when new on-chain moves occur.",
            ]
              .filter(Boolean)
              .join("\n"),
          }).catch(() => {});
          continue;
        }

        if (action.kind === "unwatch_wallet") {
          if (!action.address) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: "Usage: <code>/unwatch &lt;wallet_address&gt;</code>",
            }).catch(() => {});
            continue;
          }
          const res = removeTgWatchedWallet(state, msg.chat.id, action.address);
          saveTgBotState(stateFile, state);
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            text: res.removed
              ? `✅ Stopped watching <code>${escapeTgHtml(action.address)}</code> (${res.count} remaining).`
              : `ℹ️ <code>${escapeTgHtml(action.address)}</code> was not in this chat's watchlist.`,
          }).catch(() => {});
          continue;
        }

        if (action.kind === "watch_project") {
          const rawTarget = action.target.trim();
          const normAddr = rawTarget ? normalizeWatchedAddress(rawTarget, action.chain) : null;
          const githubRepo = normalizeGithubRepoSlug(rawTarget);
          const websiteUrl = !normAddr?.valid && !githubRepo ? normalizeWebsiteTarget(rawTarget) : null;

          if ((!normAddr || !normAddr.valid) && !githubRepo && !websiteUrl) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: "Usage: <code>/watchproject &lt;CA|owner/repo|https://url&gt; [robinhood|base|eth|solana] [label]</code>",
            }).catch(() => {});
            continue;
          }

          const contractAddress = normAddr?.valid ? normAddr.address : null;
          const chain = normAddr?.valid ? normAddr.chain : action.chain || "robinhood";
          const projId = makeWatchedProjectId({
            contractAddress,
            chain,
            websiteUrl,
            githubRepo,
          });
          const chatTier = await resolveCachedShieldTier(
            getTgChatHolderWallet(state, msg.chat.id)
          );
          const maxProjects = chatTier.tier.maxWatchedProjects;
          const existingProjects = listTgWatchedProjects(state, msg.chat.id);
          const alreadyMonitored = existingProjects.some((p) => p.id === projId);
          if (!alreadyMonitored && existingProjects.length >= maxProjects) {
            const nextNote = chatTier.nextTier
              ? `Hold <b>${chatTier.nextTier.minTokens.toLocaleString("en-US")}+ $SHIELD</b> (${escapeTgHtml(chatTier.nextTier.label)}) and run <code>/linkwallet &lt;solana_wallet&gt;</code> to unlock <b>${chatTier.nextTier.maxWatchedProjects}</b> Watchdog slots.`
              : `Remove one with <code>/unwatchproject &lt;target&gt;</code>.`;
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: [
                `⚠️ <b>Watchdog limit reached (${existingProjects.length}/${maxProjects} · ${escapeTgHtml(chatTier.tier.label)})</b>`,
                nextNote,
                `Check tiers: ${escapeTgHtml(appPublicUrl)}/shield · Or free a slot with <code>/unwatchproject &lt;target&gt;</code>.`,
              ].join("\n"),
            }).catch(() => {});
            continue;
          }
          const baseline = await probeProjectWatchdogSnapshot({
            contractAddress,
            chain,
            websiteUrl,
            githubRepo,
          });
          const record: WatchedProjectRecord = {
            id: projId,
            label:
              action.label ||
              githubRepo ||
              (contractAddress
                ? `${contractAddress.slice(0, 6)}...${contractAddress.slice(-4)}`
                : websiteUrl?.replace(/^https?:\/\//i, "").slice(0, 32) || "Project"),
            contractAddress,
            chain,
            websiteUrl,
            githubRepo,
            reportId: null,
            addedAt: new Date().toISOString(),
            status: deriveWatchdogStatus(baseline, []),
            baseline,
            latest: baseline,
            mutations: [],
          };
          const up = upsertTgWatchedProject(state, msg.chat.id, record, maxProjects);
          saveTgBotState(stateFile, state);
          if (up.reachedLimit) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: `⚠️ Watchdog limit reached (${up.count}/${maxProjects} · ${chatTier.tier.id}). Link a $SHIELD wallet with <code>/linkwallet &lt;solana_wallet&gt;</code> or remove one with <code>/unwatchproject &lt;target&gt;</code>.`,
            }).catch(() => {});
            continue;
          }
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            disableWebPagePreview: true,
            text: [
              `🛡 <b>Proof-of-Ship Watchdog Active</b> — <b>${escapeTgHtml(record.label)}</b> (${up.count}/${maxProjects} ${chatTier.tier.id})`,
              `Status: <b>${escapeTgHtml(record.status)}</b> (${escapeTgHtml(chain)})`,
              contractAddress ? `Contract: <code>${escapeTgHtml(contractAddress)}</code>` : null,
              githubRepo ? `GitHub: <code>${escapeTgHtml(githubRepo)}</code>` : null,
              websiteUrl ? `Website: ${escapeTgHtml(websiteUrl)}` : null,
              "Alerts will trigger here on proxy upgrades, sell-tax spikes, LP drops, website downtime, or repo privatization.",
            ]
              .filter(Boolean)
              .join("\n"),
          }).catch(() => {});
          continue;
        }

        if (action.kind === "unwatch_project") {
          if (!action.target) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: "Usage: <code>/unwatchproject &lt;CA|repo|url|label&gt;</code>",
            }).catch(() => {});
            continue;
          }
          const res = removeTgWatchedProject(state, msg.chat.id, action.target);
          saveTgBotState(stateFile, state);
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            text: res.removed
              ? `✅ Removed <code>${escapeTgHtml(action.target)}</code> from Watchdog (${res.count} remaining).`
              : `ℹ️ <code>${escapeTgHtml(action.target)}</code> was not found in this chat's Watchdog list.`,
          }).catch(() => {});
          continue;
        }

        if (action.kind === "sim_lean") {
          if (!action.input) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: [
                "⚙️ <b>SolShield Lean 4 Shadow VM (<code>leansol v0.19.0</code>)</b>",
                "Usage: <code>/sim &lt;solana_sig|base64_tx|preset&gt; [devnet]</code>",
                "",
                "<b>1-Click Presets:</b>",
                "• <code>/sim demo</code> (Owner Hijack <code>SystemProgram::Assign</code>)",
                "• <code>/sim policy-allow-2sol</code> (2,008 B Lean sBPF Policy Guard · 96 CUs)",
                "• <code>/sim policy-block-risk</code> (2,008 B Policy Guard blocks risk 41 &gt; 40)",
                "• <code>/sim policy-block-cap</code> (Daily spend cap +1L blocked)",
                "• <code>/sim policy-block-lock</code> (Emergency kill-switch blocked)",
                "",
                `Interactive UI: ${escapeTgHtml(`${appPublicUrl}/proofs#shadow-simulator`)}`,
              ].join("\n"),
            }).catch(() => {});
            continue;
          }

          await sendTgChatAction(config, msg.chat.id, "typing").catch(() => {});
          try {
            const presetAlias =
              action.input.toLowerCase() === "demo"
                ? "owner-hijack"
                : action.input.toLowerCase();
            const matchedPreset = findLeansolPresetById(presetAlias);
            const sim = await executeLeansolShadowSimulation({
              txBase64: matchedPreset?.txBase64 ?? action.input,
              cluster: action.cluster ?? "mainnet-beta",
              compareWithRpc: !matchedPreset,
              sandboxAccounts: matchedPreset?.sandboxAccounts,
              usePolicyGuardProgram: Boolean(matchedPreset?.usePolicyGuardProgram),
              timeoutMs: 10_000,
            });

            if (!sim.available || !sim.execution) {
              await sendTgTextMessage(config, {
                chatId: msg.chat.id,
                replyToMessageId: msg.message_id,
                parseMode: "HTML",
                text: `⚠️ Lean 4 shadow VM unavailable: ${escapeTgHtml(sim.reason || "leansol binary not active")}`,
              }).catch(() => {});
              continue;
            }

            const statusEmoji =
              sim.parity?.status === "RPC_DISCREPANCY_WARNING" ||
              sim.parity?.status === "SANDBOX_SECURITY_ALERT"
                ? "🚨"
                : sim.parity?.status === "POLICY_GUARD_BLOCKED"
                  ? "🛡"
                  : "✅";
            const warnLines = (sim.parity?.warnings ?? [])
              .slice(0, 3)
              .map((w) => `⚠️ ${escapeTgHtml(w)}`);
            const diffLines = sim.execution.accountDiffs
              .slice(0, 4)
              .map((d) => {
                const deltaSol = (d.deltaLamports / 1e9).toFixed(6);
                const ownerTag = d.newOwner
                  ? ` · <b>OWNER → <code>${escapeTgHtml(d.newOwner.slice(0, 8))}…</code></b>`
                  : "";
                return `• <code>${escapeTgHtml(d.address.slice(0, 6))}…${escapeTgHtml(d.address.slice(-6))}</code>: ${d.deltaLamports >= 0 ? "+" : ""}${deltaSol} SOL (${escapeTgHtml(d.changeKind)})${ownerTag}`;
              });

            const tgReply = [
              `${statusEmoji} <b>SolShield Lean 4 Shadow VM (<code>leansol ${escapeTgHtml(sim.pinnedVersion)}</code>)</b>`,
              matchedPreset ? `Preset: <b>${escapeTgHtml(matchedPreset.label)}</b>` : null,
              `Verdict: <b>${escapeTgHtml(sim.parity?.status ?? "EXECUTED")}</b>`,
              `VM Result: <code>${escapeTgHtml(sim.execution.result)}</code> · CUs: <b>${sim.execution.computeUnits ?? "—"}</b> · Fee: ${sim.execution.feeLamports ?? "—"} L · ${sim.latencyMs}ms`,
              sim.policyGuard
                ? `sBPF Guard: <code>solshield_policy.so</code> (2,008 B) · Theorem: <code>${escapeTgHtml(sim.policyGuard.provedTheorem ?? "PolicyGuard")}</code>`
                : null,
              warnLines.length ? "" : null,
              ...warnLines,
              diffLines.length ? "" : null,
              ...diffLines,
              "",
              `Try live UI: ${escapeTgHtml(`${appPublicUrl}/proofs#shadow-simulator`)}`,
            ]
              .filter((line): line is string => line !== null)
              .join("\n");

            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text: tgReply,
            }).catch(() => {});
          } catch (err) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: `⚠️ Lean 4 simulation failed: ${escapeTgHtml(err instanceof Error ? err.message : "invalid transaction")}`,
            }).catch(() => {});
          }
          continue;
        }

        if (action.kind === "trace_tx") {
          if (!action.txHash) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: "Usage: <code>/trace &lt;0x_evm_tx | solana_sig | tron_64hex_tx&gt;</code> (or reply to a message containing a tx hash / Tronscan / Etherscan / Solscan link).",
            }).catch(() => {});
            continue;
          }
          await sendTgChatAction(config, msg.chat.id, "typing").catch(() => {});
          const autopsy = await runUniversalTxAutopsy(action.txHash, {
            chain: action.chain,
          }).catch(() => null);
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            disableWebPagePreview: true,
            text: autopsy
              ? formatTxAutopsyTelegramHtml(autopsy, appPublicUrl)
              : `⚠️ Could not locate transaction <code>${escapeTgHtml(action.txHash)}</code> on supported EVM chains, finalized Solana mainnet, or TRON mainnet.`,
          }).catch(() => {});
          continue;
        }

        if (action.kind === "eip7702") {
          if (!action.address) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              text: "Usage: <code>/eip7702 &lt;0x_evm_wallet&gt;</code> — scans active EIP-7702 delegations across 10 EVM chains.",
            }).catch(() => {});
            continue;
          }
          await sendTgChatAction(config, msg.chat.id, "typing").catch(() => {});
          try {
            const scan = await inspectEip7702AcrossChains(action.address);
            const activeLines = scan.statuses
              .filter((st) => st.parsed.isDelegated)
              .map(
                (st) =>
                  `• <b>${escapeTgHtml(st.chainName)}</b> (nonce ${st.nonce ?? "?"}): <code>${escapeTgHtml(st.parsed.delegateAddress ?? "")}</code> (${escapeTgHtml(st.parsed.knownDelegate?.name ?? "⚠️ UNVERIFIED CONTRACT")})`
              );
            const text = [
              `🛡 <b>SolShield 10-Chain EIP-7702 Audit</b>`,
              `Wallet: <code>${escapeTgHtml(scan.walletAddress)}</code>`,
              `Reachable chains: ${scan.chainsReachable}/${scan.chainsChecked} · Active delegations: <b>${scan.delegatedCount}</b> (${scan.unknownDelegateCount} unverified)`,
              "",
              ...(activeLines.length
                ? activeLines
                : ["✅ Clean EOA across all reachable chains — no EIP-7702 delegation active."]),
              "",
              `<b>Guidance:</b> ${escapeTgHtml(scan.revokeGuidance[0] ?? "")}`,
            ].join("\n");
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              parseMode: "HTML",
              disableWebPagePreview: true,
              text,
            }).catch(() => {});
          } catch {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              text: "⚠️ EIP-7702 RPC check temporarily unavailable. Try again shortly.",
            }).catch(() => {});
          }
          continue;
        }

        if (action.kind === "prompt_for_target") {
          await sendTgTextMessage(config, {
            chatId: msg.chat.id,
            replyToMessageId: msg.message_id,
            parseMode: "HTML",
            disableWebPagePreview: true,
            text:
              "Paste a <b>Solana token CA</b>, <b>Pump.fun / DexScreener link</b>, <b>GitHub repo</b>, <b>website</b>, or <b>X post URL</b> to audit.\nExample: <code>/scan CMYb1BRKQyJBVRkrFdATB14PM62JbULzHsgbozGs2Sqx</code>",
          }).catch(() => {});
          continue;
        }

        const guard = evaluateTgScanGuard({
          updateId: -1, // Already recorded above to avoid poison-pill retry loops
          chatId: msg.chat.id,
          userId: msg.from?.id,
          messageDateSec: msg.date,
          state,
          allowedChatIds,
          maxMessageAgeMinutes,
          userCooldownMs,
          chatCooldownMs,
          maxScansPerDay,
        });

        if (!guard.allow) {
          if (
            guard.reason === "user_cooldown" ||
            guard.reason === "chat_cooldown"
          ) {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              text: `⏳ Cooldown active — please wait ${guard.retryAfterSec ?? 10}s before running another audit.`,
            }).catch(() => {});
          } else if (guard.reason === "daily_limit_reached") {
            await sendTgTextMessage(config, {
              chatId: msg.chat.id,
              replyToMessageId: msg.message_id,
              text: "⚠️ Daily scan budget reached. Audits reset at 00:00 UTC.",
            }).catch(() => {});
          } else {
            console.log(
              `[TG Skip:${guard.reason}] chat=${msg.chat.id} msg=${msg.message_id}`
            );
          }
          continue;
        }

        await executeScanAndReply({
          config,
          state,
          stateFile,
          chatId: msg.chat.id,
          userId: msg.from?.id,
          replyToMessageId: msg.message_id,
          target: action.target,
          forceRefresh: Boolean(action.forceRefresh),
          syncEnabled,
          inFlightChats,
        });
      }
      // Periodic background poll for watched wallets across Telegram chats
      // Prioritize chats with linked $SHIELD holder wallets first.
      const nowWatchMs = Date.now();
      if (
        !stopping &&
        state.watchedWalletsByChat &&
        nowWatchMs - lastWalletWatchPollMs >= WALLET_WATCH_INTERVAL_MS
      ) {
        lastWalletWatchPollMs = nowWatchMs;
        const chatEntries = Object.entries(state.watchedWalletsByChat).sort(
          ([chatA], [chatB]) =>
            (getTgChatHolderWallet(state, chatB) ? 1 : 0) -
            (getTgChatHolderWallet(state, chatA) ? 1 : 0)
        );
        let checkedInRound = 0;
        for (const [chatIdKey, walletList] of chatEntries) {
          if (stopping || checkedInRound >= 16) break;
          const pollChatTier = await resolveCachedShieldTier(
            getTgChatHolderWallet(state, chatIdKey)
          );
          const enableEip7702Drift = pollChatTier.tier.eip7702DriftAlerts;
          for (const w of walletList) {
            if (stopping || checkedInRound >= 16) break;
            checkedInRound += 1;
            const snap = await fetchWatchedWalletActivity({
              address: w.address,
              chain: w.chain,
              tokenAddress: w.tokenAddress,
              checkEip7702: enableEip7702Drift && w.chain !== "solana",
            }).catch(() => null);
            if (!snap) continue;
            const prevTx = w.lastSeenTxHash;
            w.lastCheckedAt = snap.checkedAt;
            w.lastNativeBalance = snap.nativeBalance || w.lastNativeBalance;
            w.lastSummary = snap.latestSummary || w.lastSummary;

            if (snap.eip7702?.checked) {
              const prevDelegate = w.lastEip7702Delegate ?? null;
              const nextDelegate = snap.eip7702.delegateAddress ?? null;
              if (w.eip7702BaselineCaptured && prevDelegate !== nextDelegate) {
                w.lastEip7702Delegate = nextDelegate;
                const prevLabel = prevDelegate ? `<code>${escapeTgHtml(prevDelegate)}</code>` : "Clean EOA";
                const nextLabel = nextDelegate
                  ? `<code>${escapeTgHtml(nextDelegate)}</code> (${escapeTgHtml(snap.eip7702.knownDelegateName ?? "⚠️ UNVERIFIED CONTRACT")})`
                  : "Clean EOA (Undelegated)";
                await sendTgTextMessage(config, {
                  chatId: chatIdKey,
                  parseMode: "HTML",
                  disableWebPagePreview: true,
                  text: [
                    `🚨 <b>EIP-7702 DELEGATION DRIFT DETECTED</b> (${escapeTgHtml(getChainDisplayName(w.chain))})`,
                    `Wallet: <a href="${escapeTgHtml(snap.explorerUrl)}"><code>${escapeTgHtml(w.address)}</code></a>${w.label ? ` · <b>${escapeTgHtml(w.label)}</b>` : ""}`,
                    `Change: ${prevLabel} → ${nextLabel}`,
                    `Risk: <b>${escapeTgHtml(snap.eip7702.riskLevel)}</b>`,
                    nextDelegate && !snap.eip7702.knownDelegateName
                      ? "⚠️ <b>DO NOT send gas or tokens</b> — an unknown EIP-7702 sweeper may drain deposits automatically."
                      : null,
                    `Inspect 10 chains: <code>/eip7702 ${escapeTgHtml(w.address)}</code> · Web: ${escapeTgHtml(appPublicUrl)}/wallet-incident`,
                  ]
                    .filter(Boolean)
                    .join("\n"),
                }).catch(() => {});
              } else {
                w.eip7702BaselineCaptured = true;
                w.lastEip7702Delegate = nextDelegate;
              }
            }
            if (snap.latestTxHash && prevTx && snap.latestTxHash !== prevTx) {
              w.lastSeenTxHash = snap.latestTxHash;
              const latestEv = snap.events[0];
              await sendTgTextMessage(config, {
                chatId: chatIdKey,
                parseMode: "HTML",
                disableWebPagePreview: true,
                text: [
                  `🚨 <b>Watched Wallet Activity</b> (${escapeTgHtml(getChainDisplayName(w.chain))})`,
                  `Wallet: <a href="${escapeTgHtml(snap.explorerUrl)}"><code>${escapeTgHtml(w.address)}</code></a>${w.label ? ` · <b>${escapeTgHtml(w.label)}</b>` : ""}`,
                  snap.latestSummary ? `Action: <b>${escapeTgHtml(snap.latestSummary)}</b>` : null,
                  snap.nativeBalance ? `Balance: <b>${escapeTgHtml(snap.nativeBalance)}</b>` : null,
                  latestEv?.explorerUrl
                    ? `Tx: <a href="${escapeTgHtml(latestEv.explorerUrl)}">${escapeTgHtml(latestEv.txHash.slice(0, 14))}...</a>`
                    : null,
                ]
                  .filter(Boolean)
                  .join("\n"),
              }).catch(() => {});
            } else if (snap.latestTxHash && !prevTx) {
              w.lastSeenTxHash = snap.latestTxHash;
            }
          }
        }
        saveTgBotState(stateFile, state);
      }

      // Periodic 3-layer Proof-of-Ship Watchdog poll for monitored projects
      // Prioritize chats with linked $SHIELD holder wallets first.
      if (
        !stopping &&
        state.watchedProjectsByChat &&
        nowWatchMs - lastProjectWatchPollMs >= PROJECT_WATCH_INTERVAL_MS
      ) {
        lastProjectWatchPollMs = nowWatchMs;
        let checkedProjects = 0;
        const projectChatEntries = Object.entries(state.watchedProjectsByChat).sort(
          ([chatA], [chatB]) =>
            (getTgChatHolderWallet(state, chatB) ? 1 : 0) -
            (getTgChatHolderWallet(state, chatA) ? 1 : 0)
        );
        for (const [chatIdKey, projList] of projectChatEntries) {
          if (stopping || checkedProjects >= 12) break;
          for (const proj of projList) {
            if (stopping || checkedProjects >= 12) break;
            checkedProjects += 1;
            const freshSnap = await probeProjectWatchdogSnapshot({
              contractAddress: proj.contractAddress,
              chain: proj.chain,
              websiteUrl: proj.websiteUrl,
              githubRepo: proj.githubRepo,
            }).catch(() => null);
            if (!freshSnap) continue;
            const prevCodes = new Set((proj.mutations || []).map((m) => m.code));
            const mutations = detectProjectMutations(proj.baseline, freshSnap);
            const brandNewAlerts = mutations.filter(
              (m) => m.severity !== "POSITIVE" && !prevCodes.has(m.code)
            );
            proj.latest = freshSnap;
            proj.mutations = mutations;
            proj.status = deriveWatchdogStatus(freshSnap, mutations);
            if (brandNewAlerts.length > 0) {
              const summaryLines = brandNewAlerts
                .slice(0, 3)
                .map(
                  (m) =>
                    `• <b>[${escapeTgHtml(m.severity)}] ${escapeTgHtml(m.title)}</b>: ${escapeTgHtml(m.detail)}`
                );
              await sendTgTextMessage(config, {
                chatId: chatIdKey,
                parseMode: "HTML",
                disableWebPagePreview: true,
                text: [
                  `🚨 <b>PROOF-OF-SHIP WATCHDOG ALERT</b> — ${escapeTgHtml(proj.label)}`,
                  `Status: <b>${escapeTgHtml(proj.status)}</b> (${escapeTgHtml(proj.chain)})`,
                  ...summaryLines,
                  `Dashboard: ${escapeTgHtml(appPublicUrl)}/watchdog`,
                ].join("\n"),
              }).catch(() => {});
            }
          }
        }
        saveTgBotState(stateFile, state);
      }
    } catch (err) {
      if (stopping || shutdownController.signal.aborted) {
        break;
      }
      const msg = sanitizeTgErrorMessage(
        err instanceof Error ? err.message : String(err),
        botToken
      );
      state.lastError = msg.slice(0, 200);
      saveTgBotState(stateFile, state);

      if (err instanceof TgApiError && err.isConflict) {
        errorSleepMs = 15_000;
        console.error(
          "[TG Poll Conflict 409] Another poller or webhook is active for this token. Sleeping 15s..."
        );
      } else if (err instanceof TgApiError && err.isRateLimit) {
        errorSleepMs = Math.min(
          60_000,
          Math.max(5_000, (err.retryAfterSec ?? 10) * 1000)
        );
        console.warn(
          `[TG Rate Limit 429] Sleeping ${Math.round(errorSleepMs / 1000)}s...`
        );
      } else if (isTransientTgPollError(err)) {
        consecutiveTransientErrors += 1;
        errorSleepMs = Math.min(
          30_000,
          2_000 * 2 ** Math.min(consecutiveTransientErrors - 1, 4)
        );
        if (consecutiveTransientErrors < 3) {
          console.warn(
            `[TG Poll Retry #${consecutiveTransientErrors}] ${msg} — retrying in ${Math.round(errorSleepMs / 1000)}s`
          );
        } else {
          console.error(
            `[TG Poll Error #${consecutiveTransientErrors}] ${msg} — retrying in ${Math.round(errorSleepMs / 1000)}s`
          );
        }
      } else {
        consecutiveTransientErrors = 0;
        errorSleepMs = 5_000;
        console.error("[TG Poll Error]", msg);
      }
    }

    if (!stopping && errorSleepMs > 0) {
      await sleepInterruptible(errorSleepMs, shutdownController.signal);
    }
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const checkIdx = args.indexOf("--check");
  if (checkIdx !== -1) {
    const target = args.slice(checkIdx + 1).join(" ").trim();
    if (!target) {
      console.error(
        'Usage: npm run bot:tg:check -- "<Mint CA | Pump.fun/DexScreener URL | GitHub repo | X URL | website>"'
      );
      process.exit(1);
    }
    await runSingleCheckCli(target);
    return;
  }

  await runDaemonLoop();
}

main().catch((err) => {
  console.error("[SolShield TG Bot Fatal]", sanitizeTgErrorMessage(String(err)));
  process.exit(1);
});
