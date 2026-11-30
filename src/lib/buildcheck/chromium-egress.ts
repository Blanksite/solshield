import http from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";
import type { Browser } from "puppeteer-core";
import { resolvePublicDestination } from "./url-safety";

const POLICY_VERSION = "--solshield-public-egress=v1";
const REQUIRED_ARGS = [
  POLICY_VERSION,
  "--proxy-bypass-list=<-loopback>",
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  "--disable-quic",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
];

// Chromium can create network traffic outside a Page's request event (such as a
// worker or WebSocket). Put the public-destination policy on its actual sockets.
export async function startChromiumEgress() {
  const sockets = new Set<Duplex>();
  const observe = (socket: Duplex) => {
    if (sockets.size >= 256) { socket.destroy(); return; }
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
  };
  const server = http.createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    let upstream: http.ClientRequest | undefined;
    res.on("close", () => upstream?.destroy());
    try {
      const {url, address, family} = await resolvePublicDestination(req.url ?? "");
      if (url.protocol !== "http:" || res.destroyed) throw new Error("Unsupported proxy request.");
      const headers: http.OutgoingHttpHeaders = {...req.headers, host: url.host};
      for (const name of ["proxy-authorization", "proxy-connection", "connection", "upgrade"]) delete headers[name];
      upstream = http.request({
        hostname: address, family, port: Number(url.port || 80), path: url.pathname + url.search,
        method: req.method, headers, agent: false, timeout: 20_000,
      }, incoming => {
        incoming.on("error", () => res.destroy());
        res.writeHead(incoming.statusCode ?? 502, incoming.headers);
        incoming.pipe(res);
      });
      upstream.on("error", () => res.destroy());
      upstream.on("timeout", () => upstream?.destroy());
      req.pipe(upstream);
    } catch {
      if (!res.destroyed) res.writeHead(403, {Connection: "close"}).end();
    }
  });
  server.on("connection", observe);
  server.on("upgrade", (_req, socket) => socket.destroy());
  server.on("connect", async (req, client, head) => {
    let upstream: net.Socket | undefined;
    client.on("close", () => upstream?.destroy());
    try {
      const authority = req.url ?? "";
      // Only a host:port authority is valid as a CONNECT request target.
      if (!/^(?:\[[0-9a-f:]+\]|[a-z\d.-]+):\d{1,5}$/i.test(authority)) throw new Error("Invalid authority.");
      const {url, address, family} = await resolvePublicDestination("https://" + authority);
      if (client.destroyed) return;
      const remote = net.connect({ host: address, family, port: Number(url.port || 443) });
      upstream = remote;
      observe(remote);
      remote.setTimeout(30_000, () => remote.destroy());
      remote.on("close", () => client.destroy());
      remote.once("connect", () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) remote.write(head);
        client.pipe(remote).pipe(client);
      });
    } catch {
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const bound = server.address() as net.AddressInfo;
  return {
    args: [...REQUIRED_ARGS, "--proxy-server=http://127.0.0.1:" + bound.port],
    close() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}

export function hasChromiumEgressPolicy(args: string[]): boolean {
  const options = (name: string) => args.filter(arg => arg.split("=", 1)[0] === name);
  return REQUIRED_ARGS.every(expected => {
    const matches = options(expected.split("=", 1)[0]);
    return matches.length === 1 && matches[0] === expected;
  }) && options("--proxy-server").length === 1 &&
    /^--proxy-server=http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(options("--proxy-server")[0]) &&
    ["--no-proxy-server", "--proxy-pac-url", "--proxy-auto-detect"].every(name => options(name).length === 0);
}

// The configured CDP endpoint is operator trusted. An older server or third-
// party pool without this managed proxy cannot load untrusted project pages.
export async function verifyChromiumEgress(browser: Browser) {
  const session = await browser.target().createCDPSession();
  try {
    const result = await session.send("Browser.getBrowserCommandLine");
    if (!hasChromiumEgressPolicy(result.arguments)) throw new Error("Chromium public egress unavailable.");
  } finally {
    await session.detach();
  }
}
