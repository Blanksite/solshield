import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { runBuildCheckInvestigation } from "../src/lib/buildcheck/orchestrator";
import { getUpstashConfig, runUpstashCommand } from "../src/lib/upstash-rest";
import {
  parseBooleanEnv,
  parsePositiveIntEnv,
  sleepInterruptible,
  startBotHealthServer,
  syncBuildCheckReportToWeb,
  syncScannedTokenToWeb,
} from "./bot-shared";
import {
  evaluateMentionGuard,
  getRepliesTodayCount,
  loadBotState,
  recordProcessedMention,
  recordReplySent,
  saveBotState,
  type BotPersistedState,
} from "./bot-state";
import { buildXReplyOutput, renderStandardCard, resolveXRequest } from "./x-mention-output";
import { extractTxAutopsyRequestFromMention } from "./tx-autopsy-parser";
import { prepareBabyReply, renderBabyCard } from "./x-baby-card";
import { loadLocalEnvFiles } from "./env-loader";

import {
  fetchBotMentions,
  fetchBotRecentRepliedMentionIds,
  fetchBotUserId,
  formatBuildCheckReplyTweet,
  formatBuildCheckStoryThread,
  formatBuildCheckStoryTweet,
  requestedScanPlan,
  planBabyRequest,
  postPreparedXReportReply,
  prepareXReportReply,
  uploadEvidencePngToX,
  XApiError,
  type XBotAuthConfig,
  type XReportReplyMode,
} from "./x-client";

loadLocalEnvFiles();

function getBotStoryMode(): XReportReplyMode {
  const raw = process.env.BOT_STORY_MODE?.trim().toLowerCase();
  if (raw === "long" || raw === "thread" || raw === "compact" || raw === "card-link") return raw;
  return raw === "auto" ? "auto" : "card-link";
}

function getAuthConfig(additionalMain = false): XBotAuthConfig {
  const prefix = additionalMain ? "MAIN_X_" : "X_";
  const credential = (name: string) => process.env[prefix + name]?.trim() || undefined;
  return {
    botHandle: additionalMain ? "usesolshield" : (process.env.BOT_X_HANDLE?.trim() || "SolShieldScan").replace(/^@/, ""),
    bearerToken: credential("BEARER_TOKEN"),
    oauth2UserToken: credential("OAUTH2_ACCESS_TOKEN"),
    apiKey: credential("API_KEY"),
    apiSecret: credential("API_SECRET"),
    accessToken: credential("ACCESS_TOKEN"),
    accessSecret: credential("ACCESS_SECRET"),
    appPublicUrl: process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://sol-shield.xyz",
    includeReplyUrl: parseBooleanEnv(process.env.BOT_INCLUDE_REPLY_URL, true),
  };
}

function startHealthServer(
  port: number,
  readStatus: () => {
    botHandle: string;
    dryRun: boolean;
    state: BotPersistedState;
    maxRepliesPerDay: number;
  }
) {
  return startBotHealthServer({
    port,
    logPrefix: "[SolShield X Bot]",
    getStatusPayload: () => {
      const snap = readStatus();
      return {
        ok: true,
        service: "solshield-x-bot",
        botHandle: `@${snap.botHandle}`,
        dryRun: snap.dryRun,
        repliesTodayCount: getRepliesTodayCount(snap.state),
        maxRepliesPerDay: snap.maxRepliesPerDay,
        lastPollAt: snap.state.lastPollAt || null,
        lastReplyAt: snap.state.lastReplyAt || null,
        lastError: snap.state.lastError || null,
      };
    },
  });
}

async function runSingleCheckCli(rawTarget: string, babyMode = false): Promise<void> {
  const config = getAuthConfig();
  const syncEnabled = parseBooleanEnv(process.env.BOT_SYNC_TO_WEB, false);
  console.log(`[BuildCheck Bot CLI] Auditing target${babyMode ? " (Baby Mode)" : ""}: ${rawTarget}`);
  const report = await runBuildCheckInvestigation(rawTarget, {
    enableBrowser: true,
    onEvent: (ev) => {
      if (ev.type === "step") {
        console.log(`  [+${(ev.elapsedMs / 1000).toFixed(1)}s] ${ev.title} — ${ev.detail}`);
      } else if (ev.type === "collector") {
        console.log(`  [Collector:${ev.collector}] (${ev.status}) ${ev.summary}`);
      }
    },
  });

  await Promise.all([
    syncScannedTokenToWeb(report, config.appPublicUrl, syncEnabled),
    syncBuildCheckReportToWeb(report, config.appPublicUrl, syncEnabled),
  ]);

  if (babyMode) {
    const babyPng = await renderBabyCard(report, config.botHandle);
    const babyPath = path.join(process.cwd(), "worker", "out", `baby-${report.id}.png`);
    await mkdir(path.dirname(babyPath), { recursive: true });
    await writeFile(babyPath, babyPng);
    const babyReply = prepareBabyReply(report, config.appPublicUrl);
    console.log("Baby PNG Card:", babyPath);
    console.log("Detailed Baby X reply:\n" + babyReply.longText);
    console.log("Standard-length Baby X reply:\n" + babyReply.shortText);
    return;
  }

  const mode = getBotStoryMode();
  const png = await renderStandardCard(report, config, mode);
  const filePath = path.join(process.cwd(), "worker", "out", `evidence-${report.id}.png`);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, png);
  if (mode === "card-link") {
    const reply = prepareXReportReply(report, config, mode);
    console.log("PNG Card:", filePath);
    console.log("Detailed X reply:\n" + reply.longText);
    console.log("Standard-length X reply:\n" + reply.shortText);
    return;
  }
  const replyText = formatBuildCheckReplyTweet(report, config.appPublicUrl, {
    includeUrl: config.includeReplyUrl,
  });
  const storyText = formatBuildCheckStoryTweet(report, config.appPublicUrl, {
    includeUrl: config.includeReplyUrl,
  });
  const thread = formatBuildCheckStoryThread(report, config.appPublicUrl, {
    includeUrl: config.includeReplyUrl,
  });

  console.log("\n=== RESULT ===");
  console.log(`Handle      : @${config.botHandle}`);
  console.log(`Verdict     : ${report.verdict} (${report.authenticityScore}/100)`);
  console.log(`Inference   : ${report.inferenceMode}`);
  console.log(`URL in text : ${config.includeReplyUrl !== false}`);
  console.log(`PNG Card    : ${filePath}`);
  console.log("X Reply Copy (<=280c):\n" + "-".repeat(50) + `\n${replyText}\n` + "-".repeat(50));
  console.log("X Thread Follow-up (<=280c):\n" + "-".repeat(50) + `\n${thread.followup}\n` + "-".repeat(50));
  console.log("Full SolShield Proof Dispatch:\n" + "-".repeat(50) + `\n${storyText}\n` + "-".repeat(50));
}

async function tryAcquireDistributedMentionLock(mentionId: string): Promise<boolean> {
  if (!getUpstashConfig()) return true;
  const acquired = await runUpstashCommand<string>([
    "SET",
    `solshield:xbot:replylock:${mentionId}`,
    `${process.pid}`,
    "NX",
    "EX",
    300,
  ]);
  return acquired === "OK";
}

async function runDaemonLoop(config: XBotAuthConfig, signal: AbortSignal, additionalMain = false): Promise<void> {
  const isDryRun = parseBooleanEnv(process.env.BOT_DRY_RUN, true) ||
    (additionalMain && parseBooleanEnv(process.env.BOT_MAIN_DRY_RUN, true));
  const pollMs = Math.max(
    15_000,
    parsePositiveIntEnv(process.env.BOT_POLL_INTERVAL_MS, 60_000, 15_000)
  );
  const maxMentionAgeMinutes = parsePositiveIntEnv(
    process.env.BOT_MAX_MENTION_AGE_MINUTES,
    30,
    0
  );
  const authorCooldownMs = parsePositiveIntEnv(
    process.env.BOT_AUTHOR_COOLDOWN_MS,
    90_000,
    0
  );
  const maxRepliesPerDay = parsePositiveIntEnv(
    process.env.BOT_MAX_REPLIES_PER_DAY,
    40,
    0
  );
  const healthPort = parsePositiveIntEnv(
    process.env.BOT_HEALTH_PORT || process.env.PORT,
    0,
    0
  );
  const stateFile = path.resolve(
    process.cwd(),
    (additionalMain ? process.env.BOT_MAIN_STATE_FILE : process.env.BOT_STATE_FILE)?.trim() ||
      `worker/data/bot-state-${config.botHandle.toLowerCase()}.json`
  );

  const hasOAuth1 = Boolean(
    config.apiKey && config.apiSecret && config.accessToken && config.accessSecret
  );
  const hasReadCreds = Boolean(
    config.bearerToken || config.oauth2UserToken || hasOAuth1
  );
  const hasWriteCreds = Boolean(hasOAuth1 || config.oauth2UserToken);

  const storyMode = additionalMain ? "card-link" : getBotStoryMode();
  const longPostGuard = { blocked: false };

  console.log(`[SolShield X Bot] Handle: @${config.botHandle}`);
  console.log(`[SolShield X Bot] @${config.botHandle} mode: ${isDryRun ? "DRY_RUN (no live X posts)" : "LIVE X REPLY"} · Story=${storyMode}`);
  if (storyMode === "card-link") console.log(`[Reply format] @${config.botHandle}: detailed evidence, card and report link; standard-length fallback.`);
  console.log(`[SolShield X Bot] Poll interval: ${pollMs / 1000}s`);
  console.log(
    `[SolShield X Bot] Guards: maxAge=${maxMentionAgeMinutes}m · cooldown=${authorCooldownMs / 1000}s · dailyCap=${maxRepliesPerDay || "unlimited"} · urlInText=${config.includeReplyUrl !== false}`
  );
  console.log(`[SolShield X Bot] State file: ${stateFile}`);

  if (!hasReadCreds) {
    console.error(
      "[SolShield X Bot] Missing X API read credentials.\n" +
        "Set X_BEARER_TOKEN (or X_OAUTH2_ACCESS_TOKEN / X OAuth 1.0a keys) in .env.\n" +
        "Tip: Test local auditing anytime without X credentials via:\n" +
        '  npm run bot:check -- "https://github.com/Blanksite/solshield"'
    );
    throw new Error("Missing X read credentials for @" + config.botHandle);
  }

  if (!isDryRun && !hasWriteCreds) {
    console.error(
      "[SolShield X Bot] BOT_DRY_RUN=false requires X OAuth 1.0a keys or X_OAUTH2_ACCESS_TOKEN (with tweet.write + media.write)."
    );
    throw new Error("Missing X write credentials for @" + config.botHandle);
  }

  const state = loadBotState(stateFile, parseBooleanEnv(process.env.BOT_REQUIRE_SAVED_CURSOR, false));
  const verifiedUserId = await fetchBotUserId(config);
  if (state.botUserId && state.botUserId !== verifiedUserId) {
    throw new Error("Stored X state belongs to a different account. Use a separate BOT_STATE_FILE.");
  }
  state.botUserId = verifiedUserId;
  if (additionalMain) {
    // A newly enabled account must not answer old requests on first boot.
    const floor = process.env.BOT_MAIN_SINCE_ID?.trim() ||
      ((BigInt(Date.now()) - 1288834974657n) << 22n).toString();
    if (!/^\d{1,20}$/.test(floor)) throw new Error("Invalid BOT_MAIN_SINCE_ID");
    if (!state.lastMentionId || (process.env.BOT_MAIN_SINCE_ID && BigInt(state.lastMentionId) < BigInt(floor))) {
      state.lastMentionId = floor;
    }
  }
  saveBotState(stateFile, state);
  console.log(`[SolShield X Bot] Authenticated @${config.botHandle} (userId=${state.botUserId})`);

  const healthServer =
    !additionalMain && healthPort > 0
      ? startHealthServer(healthPort, () => ({
          botHandle: config.botHandle,
          dryRun: isDryRun,
          state,
          maxRepliesPerDay,
        }))
      : null;

  if (healthServer) {
    if (signal.aborted) healthServer.close();
    else signal.addEventListener("abort", () => healthServer.close(), { once: true });
  }

  let firstPoll = true;
  while (!signal.aborted) {
    let nextSleepMs = pollMs;

    try {
      state.lastPollAt = new Date().toISOString();
      const mentions = await fetchBotMentions(config, state.botUserId, state.lastMentionId);
      if (firstPoll) {
        console.log(`[SolShield X Bot] First mention poll succeeded for @${config.botHandle} · Baby commands enabled`);
        console.log(`[Poll ready] @${config.botHandle} can read mentions.`);
        firstPoll = false;
      }
      state.lastError = null;
      saveBotState(stateFile, state);

      if (mentions.length > 0) {
        console.log(`[Poll] @${config.botHandle} found ${mentions.length} new mention(s).`);
      }

      const hasRequests = additionalMain
        ? mentions.some(mention => extractTxAutopsyRequestFromMention(mention) || planBabyRequest(mention, config.botHandle, verifiedUserId) || requestedScanPlan(mention, config.botHandle, verifiedUserId))
        : mentions.length > 0;
      const preAuditRepliedIds =
        hasRequests && !isDryRun
          ? await fetchBotRecentRepliedMentionIds(config, state.botUserId)
          : new Set<string>();

      for (const mention of mentions) {
        if (signal.aborted) break;

        const guard = evaluateMentionGuard({
          mentionId: mention.id,
          authorId: mention.authorId,
          createdAt: mention.createdAt,
          state,
          maxMentionAgeMinutes,
          authorCooldownMs,
          maxRepliesPerDay,
        });

        if (!guard.allow) {
          if (guard.reason !== "already_processed") {
            console.log(`[Skip:${guard.reason}] tweet ${mention.id} (author=${mention.authorId || "unknown"})`);
          }
          if (guard.recordProcessed) {
            recordProcessedMention(state, mention.id);
            saveBotState(stateFile, state);
          }
          continue;
        }

        if (preAuditRepliedIds.has(mention.id)) {
          console.log(
            `[Skip:already_replied_on_x] Mention ${mention.id} already has a live reply from @${config.botHandle}.`
          );
          recordProcessedMention(state, mention.id, mention.authorId);
          saveBotState(stateFile, state);
          continue;
        }

        const request = await resolveXRequest(mention, config, state.botUserId);
        if (!request) {
          const refSummary = mention.referencedTweets.length
            ? mention.referencedTweets.map((r) => `${r.type}:${r.authorUsername ? "@" + r.authorUsername : r.authorId || r.id}`).join(",")
            : "none";
          const preview = (mention.visibleReply?.text ?? mention.text)
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 90);
          console.log(
            `[Skip:no_target] @${config.botHandle} tweet=${mention.id} author=${mention.authorUsername ? "@" + mention.authorUsername : mention.authorId || "unknown"} refs=${refSummary} urls=${mention.expandedUrls.length} text="${preview}"`
          );
          recordProcessedMention(state, mention.id);
          saveBotState(stateFile, state);
          continue;
        }

        const lockAcquired = await tryAcquireDistributedMentionLock(mention.id);
        if (!lockAcquired) {
          console.log(
            `[Skip:distributed_lock] Another worker holds lock for mention ${mention.id}.`
          );
          break;
        }

        console.log("[BuildCheck] Mention %s: %s", mention.id,
          request.kind === "scan" ? (request.baby ? "baby scan " : "scan ") + request.scan.target : request.kind);
        const output = await buildXReplyOutput(request, config, storyMode);
        if (!output) {
          recordProcessedMention(state, mention.id);
          saveBotState(stateFile, state);
          continue;
        }
        const { card, reply, report } = output;
        if (report && output.fresh && !isDryRun) {
          const syncEnabled = parseBooleanEnv(process.env.BOT_SYNC_TO_WEB, true);
          const [, archived] = await Promise.all([
            syncScannedTokenToWeb(report, config.appPublicUrl, syncEnabled),
            syncBuildCheckReportToWeb(report, config.appPublicUrl, syncEnabled),
          ]);
          if (output.needsPermalink && !archived) throw new Error("Report archive not confirmed; deferring the X reply.");
        }

        if (isDryRun) {
          console.log(
            `[DRY RUN] ${card ? card.length + " PNG bytes" : "Text only"}\nReply draft:\n${reply.longText ?? reply.shortText}`
          );
        } else {
          const freshRepliedIds = await fetchBotRecentRepliedMentionIds(config, state.botUserId);
          if (freshRepliedIds.has(mention.id)) {
            console.log(
              `[Skip:already_replied_during_audit] Mention ${mention.id} received a reply on X while auditing; aborting duplicate post.`
            );
            recordProcessedMention(state, mention.id, mention.authorId);
            saveBotState(stateFile, state);
            continue;
          }

          let mediaId: string | undefined;
          try {
            if (card) mediaId = await uploadEvidencePngToX(config, card);
          } catch (err) {
            console.warn("[Media Warn] No card attachment for mention %s (%s); skipping reply.",
              mention.id, err instanceof XApiError ? err.status : "upload error");
            if (err instanceof XApiError && err.isPermanentRejection) {
              recordProcessedMention(state, mention.id);
              saveBotState(stateFile, state);
              continue;
            }
            throw err;
          }

          if (getUpstashConfig()) {
            const claimKey = `solshield:xbot:publish:${state.botUserId}:${mention.id}`;
            const claim = await runUpstashCommand<string>(["SET", claimKey, "1", "NX", "EX", 604800]);
            if (claim !== "OK") {
              const existing = await runUpstashCommand<string>(["GET", claimKey]);
              if (existing !== "1") break;
              console.warn(`[X Publish] A previous attempt reserved mention ${mention.id}; review the timeline before reposting.`);
              recordProcessedMention(state, mention.id, mention.authorId);
              saveBotState(stateFile, state);
              continue;
            }
          }
          // Persist before the outbound request so an uncertain response cannot trigger a second reply.
          recordProcessedMention(state, mention.id, mention.authorId);
          saveBotState(stateFile, state);

          try {
            const posted = await postPreparedXReportReply(config, reply, mention.id, mediaId, longPostGuard);
            console.log(`[POSTED] @${config.botHandle} ${posted.format} reply ${posted.tweetId} (mediaId=${mediaId})`);
            recordReplySent(state);
          } catch (postErr) {
            if (postErr instanceof XApiError && postErr.isPermanentRejection) {
              state.lastError = postErr.message.slice(0, 200);
              console.warn(
                `[Skip:x_rejected_${postErr.status}] Mention ${mention.id} rejected by X API (${postErr.message.slice(0, 140)}). Marking processed to prevent retry loop.`
              );
              recordProcessedMention(state, mention.id, mention.authorId);
              saveBotState(stateFile, state);
              continue;
            }
            throw postErr;
          }
        }

        recordProcessedMention(state, mention.id, mention.authorId);
        saveBotState(stateFile, state);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      state.lastError = msg.slice(0, 200);
      saveBotState(stateFile, state);

      if (err instanceof XApiError) {
        if (err.isCreditsExhausted) {
          nextSleepMs = Math.max(pollMs, 15 * 60_000);
          console.error(
            `[Poll Error] X API prepaid credits exhausted (HTTP 402). Pausing ${Math.round(
              nextSleepMs / 60_000
            )}m: ${msg}`
          );
        } else if (err.isRateLimit) {
          const resetMs = err.retryAfterSec ? err.retryAfterSec * 1000 : pollMs * 2;
          nextSleepMs = Math.min(15 * 60_000, Math.max(pollMs, resetMs));
          console.warn(
            `[Poll Rate-Limit] HTTP 429 — sleeping ${Math.round(nextSleepMs / 1000)}s before next poll.`
          );
        } else {
          console.error("[Poll X API Error]", msg);
        }
      } else {
        console.error("[Poll Error]", msg);
      }
    }

    if (!signal.aborted) {
      await sleepInterruptible(nextSleepMs, signal);
    }
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const checkIdx = args.indexOf("--check");
  if (checkIdx !== -1) {
    const rest = args.slice(checkIdx + 1);
    const babyMode = rest.includes("--baby");
    const target = rest.filter((arg) => arg !== "--baby").join(" ").trim();
    if (!target) {
      console.error('Usage: npm run bot:check -- [--baby] "<Mint CA | X URL | GitHub repo | website>"');
      process.exit(1);
    }
    await runSingleCheckCli(target, babyMode);
    return;
  }

  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  const config = getAuthConfig();
  const workers = [runDaemonLoop(config, controller.signal)];
  if (config.botHandle.toLowerCase() !== "usesolshield" && parseBooleanEnv(process.env.BOT_MAIN_ENABLED, false)) {
    workers.push((async () => {
      while (!controller.signal.aborted) {
        try {
          await runDaemonLoop(getAuthConfig(true), controller.signal, true);
          return;
        } catch (error) {
          console.error("[Main account startup]", error instanceof Error ? error.message : "Unavailable");
          await sleepInterruptible(60000, controller.signal);
        }
      }
    })());
  }
  await Promise.all(workers);
}

main().catch((err) => {
  console.error("[SolShield Bot Fatal]", err);
  process.exit(1);
});
