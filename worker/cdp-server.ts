import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import puppeteer, { type Browser } from "puppeteer-core";
import { findLocalChromiumExecutable } from "../src/lib/buildcheck/browser-agent";
import { startChromiumEgress } from "../src/lib/buildcheck/chromium-egress";
import { chromiumEnvironment } from "../src/lib/buildcheck/chromium-options";
import { loadLocalEnvFiles } from "./env-loader";

loadLocalEnvFiles();

const CDP_HOST = process.env.CDP_HOST?.trim() || "127.0.0.1";
const CDP_PORT = Number(process.env.CDP_PORT || "3001") || 3001;
const CDP_AUTH_TOKEN = process.env.CDP_AUTH_TOKEN?.trim() || "";
const CDP_MAX_SESSIONS = Math.max(1, Number(process.env.CDP_MAX_SESSIONS) || 4);
/** A scan stops after 35 seconds, so a longer session belongs to a caller that is gone. */
const CDP_SESSION_MS = Math.max(1_000, Number(process.env.CDP_SESSION_MS) || 90_000);

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractRequestToken(req: http.IncomingMessage): string {
  const authHeader = req.headers.authorization || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return "";
}

async function launchBackingBrowser(): Promise<Browser> {
  const exec = findLocalChromiumExecutable();
  if (!exec) {
    throw new Error("No local Chromium executable found for CDP server.");
  }

  const egress = await startChromiumEgress();
  const browser = await puppeteer.launch({
    executablePath: exec.path,
    headless: true,
    env: chromiumEnvironment(),
    timeout: 10_000,
    args: [
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--hide-scrollbars",
      ...egress.args,
    ],
  }).catch(error => { egress.close(); throw error; });
  browser.once("disconnected", () => egress.close());
  console.log(`[CDP Server] Backing Chromium ready (${exec.label})`);
  return browser;
}

/** A caller that dies mid-scan leaves its tabs open. Close them once nobody is connected. */
async function closeLeftoverContexts(browser: Browser): Promise<void> {
  const session = await browser.target().createCDPSession();
  try {
    const { browserContextIds } = await session.send("Target.getBrowserContexts");
    for (const browserContextId of browserContextIds) {
      await session.send("Target.disposeBrowserContext", { browserContextId }).catch(() => undefined);
    }
    if (browserContextIds.length) console.warn(`[CDP Server] Closed ${browserContextIds.length} leftover session(s).`);
  } finally {
    await session.detach().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  if (CDP_AUTH_TOKEN.length < 32) {
    console.error(
      "[CDP Server] Set CDP_AUTH_TOKEN to a secret of at least 32 characters."
    );
    process.exit(1);
  }

  let browser = await launchBackingBrowser();
  let relaunch: Promise<Browser> | undefined;
  let sessions = 0;

  const ensureBrowser = async (): Promise<Browser> => {
    if (browser.connected) return browser;
    // Callers that arrive together must share one new browser.
    relaunch ??= launchBackingBrowser().finally(() => { relaunch = undefined; });
    console.warn("[CDP Server] Backing Chromium disconnected; relaunching...");
    browser = await relaunch;
    return browser;
  };

  const server = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          connected: browser.connected,
        })
      );
      return;
    }

    res.writeHead(426, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: false,
        error: "Connect via WebSocket for Chromium CDP.",
      })
    );
  });

  server.on("upgrade", async (req, clientSocket, head) => {
    // An unhandled reset, even from a refused caller, would stop the whole server.
    clientSocket.on("error", () => clientSocket.destroy());
    const provided = extractRequestToken(req);
    if (req.headers.origin || !timingSafeMatch(provided, CDP_AUTH_TOKEN)) {
      clientSocket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    if (sessions >= CDP_MAX_SESSIONS) {
      clientSocket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      return;
    }
    sessions += 1;
    const expiry = setTimeout(() => clientSocket.destroy(), CDP_SESSION_MS);
    clientSocket.once("close", () => {
      clearTimeout(expiry);
      sessions -= 1;
      if (sessions === 0 && browser.connected) {
        void closeLeftoverContexts(browser).catch(() => console.warn("[CDP Server] Could not close leftover sessions."));
      }
    });

    try {
      const activeBrowser = await ensureBrowser();
      if (clientSocket.destroyed) return;
      const internalWsUrl = new URL(activeBrowser.wsEndpoint());
      const upstreamPort = Number(internalWsUrl.port);
      const upstreamPath = internalWsUrl.pathname;

      const upstreamSocket = net.connect(upstreamPort, "127.0.0.1", () => {
        const wsHeaders = [
          `GET ${upstreamPath} HTTP/1.1`,
          `Host: 127.0.0.1:${upstreamPort}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${req.headers["sec-websocket-key"] || ""}`,
          `Sec-WebSocket-Version: ${req.headers["sec-websocket-version"] || "13"}`,
        ];
        if (req.headers["sec-websocket-extensions"]) {
          wsHeaders.push(
            `Sec-WebSocket-Extensions: ${req.headers["sec-websocket-extensions"]}`
          );
        }
        upstreamSocket.write(`${wsHeaders.join("\r\n")}\r\n\r\n`);
        if (head.length > 0) upstreamSocket.write(head);

        upstreamSocket.pipe(clientSocket);
        clientSocket.pipe(upstreamSocket);
      });

      upstreamSocket.on("error", () => {
        clientSocket.destroy();
      });
      clientSocket.once("close", () => upstreamSocket.destroy());
      upstreamSocket.once("close", () => clientSocket.destroy());
    } catch (err) {
      console.error("[CDP Upgrade Error]", err);
      clientSocket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      clientSocket.destroy();
    }
  });

  const shutdown = async () => {
    console.log("\n[CDP Server] Shutting down...");
    server.close();
    if (browser.connected) {
      await browser.close().catch(() => {});
    }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  server.listen(CDP_PORT, CDP_HOST, () => {
    console.log(`[CDP Server] Listening at ws://${CDP_HOST}:${CDP_PORT}`);
    console.log("[CDP Server] WebSocket bearer authentication required.");
  });
}

main().catch((err) => {
  console.error("[CDP Server Fatal]", err);
  process.exit(1);
});
