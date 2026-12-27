import http from "node:http";
import type { AddressInfo } from "node:net";
import puppeteer, { type Browser } from "puppeteer-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findLocalChromiumExecutable } from "../src/lib/buildcheck/browser-agent";
import { chromiumEnvironment } from "../src/lib/buildcheck/chromium-options";
import { tryProduct, type ProductTryEvent } from "../src/lib/buildcheck/product-try";

const chromium = findLocalChromiumExecutable();
const page = (title: string, body: string, script = "") => `<!doctype html><title>${title}</title><body>${body}<script>${script}</script></body>`;
const FILL = "<p>" + "A long page about what this project is and why it matters to people. ".repeat(14) + "</p>";

const CORNER = `<header><a href="/">Corner</a><button>Connect wallet</button><b id="p"></b></header>`;
const TICKER = `fetch("/api/online").then(r => r.json()).then(d => { document.getElementById("p").textContent = "Price " + d.n; });`;

const chat = (reply: string) => page("Helper", `<h1>Ask our AI agent</h1><div id="log"></div><textarea placeholder="Ask the agent anything"></textarea><button id="send" aria-label="Send"><svg width="20" height="20"></svg></button>`, `
  const box = document.querySelector("textarea"), log = document.getElementById("log");
  document.getElementById("send").onclick = async () => {
    const q = box.value; box.value = ""; log.insertAdjacentHTML("beforeend", "<p></p>"); log.lastChild.textContent = q;
    const wait = document.createElement("p"); wait.textContent = "Thinking..."; log.append(wait);
    ${reply}
  };`);

const sites: Record<string, Record<string, string>> = {
  agent: {
    "/": page("Agent", `<h1>Agents for everyone</h1>${FILL}<a href="/docs">Docs</a><button>Connect Wallet</button><a href="/chat" target="_blank">Launch app →</a>`),
    "/chat": chat(`const r = await fetch("/api/chat", { method: "POST", body: q }); wait.textContent = (await r.json()).text;`),
  },
  canned: { "/": chat(`setTimeout(() => { wait.textContent = "Great question! Our neural engine is processing the alpha for you."; }, 700);`) },
  refusing: { "/": chat(`setTimeout(() => { wait.textContent = "I can only help with questions about this project."; }, 500);`) },
  scanner: {
    "/": page("Scanner", `<h1>Token scanner</h1><form><input placeholder="Paste token address"><button>Scan</button></form><div id="out"></div>`, `
      document.querySelector("form").onsubmit = async e => { e.preventDefault();
        const r = await fetch("/api/token?mint=" + document.querySelector("input").value); const t = await r.json();
        document.getElementById("out").innerHTML = "<h2>" + t.name + "</h2><p>Safe to trade</p>"; };`),
  },
  directory: {
    "/": page("Directory", `<h1>Agents</h1><input type="search" placeholder="Search agents"><ul></ul>`, `
      const all = ["Falcon researcher", "Otter translator", "Badger coder", "Heron planner"];
      const list = document.querySelector("ul"); const draw = q => { list.innerHTML = all.filter(a => a.toLowerCase().includes(q)).map(a => "<li>" + a + "</li>").join("") || "<p>No results for “" + q + "”</p>"; };
      draw(""); document.querySelector("input").oninput = e => draw(e.target.value.toLowerCase());`),
  },
  // The box is there before its script. A question then opens a chat page that stays empty while it loads.
  slowchat: {
    "/": page("Private AI", `<h1>Private AI</h1><form><textarea placeholder="Ask me anything privately..."></textarea><button type="button" disabled aria-label="Send message"><svg width="20" height="20"></svg></button></form>${FILL}`, `
      setTimeout(() => { const box = document.querySelector("textarea"), send = document.querySelector("button"); let q = "";
        box.oninput = () => { q = box.value; send.disabled = !q; };
        box.onkeydown = e => { if (e.key !== "Enter") return; e.preventDefault(); if (q) start(q); };
      }, 3400);
      const start = first => { history.pushState({}, "", "/chat/1"); document.body.innerHTML = "";
        setTimeout(() => { document.body.innerHTML = "<nav><p>Search</p><p>Studio</p><p>Get 42 credits</p></nav><h1>Ask our AI</h1><div id='log'></div><textarea placeholder='Ask anything privately...'></textarea>";
          const log = document.getElementById("log"), box = document.querySelector("textarea");
          const ask = async text => { log.insertAdjacentHTML("beforeend", "<p></p>"); log.lastChild.textContent = text; const reply = document.createElement("p"); reply.textContent = "Thinking..."; log.append(reply);
            const r = await fetch("/api/chat", { method: "POST", body: text }); setTimeout(async () => { reply.textContent = (await r.json()).text; }, 900); };
          box.onkeydown = e => { if (e.key !== "Enter") return; e.preventDefault(); const text = box.value; box.value = ""; ask(text); };
          ask(first); }, 4200); };`),
  },
  // The chat refuses our browser. The list next door still works.
  faulty: {
    "/": chat(`setTimeout(() => { wait.textContent = "An unexpected error occurred. Please try again."; }, 500);`).replace("<h1>", `<a href="/chat/v2">TRY FREE TODAY</a><a href="/chat/v2">Launch app</a><a href="/models">View all models</a><h1>`),
    "/models": page("Models", `<main><h1>Models</h1><input type="search" placeholder="Search models"><ul></ul></main>`, `
      const draw = q => { document.querySelector("ul").innerHTML = ["Falcon large", "Otter mini", "Badger pro"].filter(n => n.toLowerCase().includes(q)).map(n => "<li>" + n + "</li>").join("") || "<p>No results</p>"; };
      draw(""); document.querySelector("input").oninput = e => draw(e.target.value.toLowerCase());`),
  },
  // The rows do not print what the search looks at.
  models: {
    "/": page("Models", `<main><h1>LLMs, image and video models</h1><input placeholder="Search by name or maker"><p id="n"></p><ul></ul></main>`, `
      const all = [["Grok 4.5", "llms"], ["Seed 2.1 Turbo", "llms"], ["Flux Pro", "image"], ["Kling Motion", "video"], ["Whisper Large", "audio"], ["Nano Painter", "image"]];
      const draw = q => { const hit = all.filter(m => (m[0] + " " + m[1]).toLowerCase().includes(q)); document.getElementById("n").textContent = "Showing " + hit.length + " of 6 models";
        document.querySelector("ul").innerHTML = hit.map(m => "<div>" + m[0] + "</div>").join("") || "<div>No models match these filters</div>"; };
      draw(""); document.querySelector("input").oninput = e => draw(e.target.value.toLowerCase());`),
  },
  // Nothing answers the search. A notice only happens to close in between.
  notice: {
    "/": page("Notice", `<main><h1>Models of tomorrow</h1><input type="search" placeholder="Search models"><li>Falcon</li></main><div id="c"><p>We value your privacy</p><p>Read the cookie policy</p><p>No tracking found</p></div>`, `
      document.querySelector("input").oninput = e => { if (e.target.value.startsWith("z")) document.getElementById("c").remove(); };`),
  },
  // The page shows the same names as its search results, like a real marketplace.
  market: {
    "/": page("Market", `<header><button id="open">Search products</button><input id="q" placeholder="Search users, agents and prompts"><div id="hits"></div></header><main><h1>Market</h1>${FILL}<h3>AudioMamba</h3><h3>Rate Kit</h3></main>`, `
      const hits = document.getElementById("hits"); document.getElementById("q").oninput = async e => { const r = await fetch("/api/search?q=" + e.target.value); hits.innerHTML = (await r.json()).map(n => "<p>" + n + "</p>").join(""); };`),
  },
  palette: {
    "/": page("Palette", `<main><h1>Tools</h1>${FILL}<li>Falcon notes</li></main><input id="q" placeholder="Search tools">`, `
      document.getElementById("q").onclick = () => { if (document.querySelector("dialog")) return; document.body.insertAdjacentHTML("beforeend", "<dialog open><input id='real' type='search' placeholder='Search tools'><ul></ul></dialog>");
        const real = document.getElementById("real"); real.focus(); real.oninput = () => { document.querySelector("dialog ul").innerHTML = "falcon notes by kim".includes(real.value.toLowerCase()) && real.value ? "<li>Falcon notes by Kim</li>" : ""; }; };`),
  },
  loader: {
    "/": page("Engine", `<h2>The Agent Engine</h2><p>Booting up the network...</p>`, `setTimeout(() => { location.href = "/sign-in"; }, 2500);`),
    "/sign-in": page("Engine", `<h1>Welcome</h1><input type="email" placeholder="Email"><button>Send code</button><button>Sign In With Wallet</button>`),
  },
  pictures: {
    "/": page("Pictures", `<h1>Complex</h1>${FILL}<a href="/registry"><img alt="Registry" width="80" height="20"></a><a href="/blog"><img alt="Blog" width="80" height="20"></a>`),
    "/registry": page("Registry", `<h1>Registry</h1><div id="o"></div>`, `fetch("/api/board").then(r => r.json()).then(d => { document.getElementById("o").textContent = d.rows; });`),
  },
  echo: {
    "/": page("Echo", `<h1>Marketplace</h1><input type="search" placeholder="Search models"><p id="r"></p>`, `
      document.querySelector("input").oninput = e => { document.getElementById("r").textContent = "No results for “" + e.target.value + "”"; };`),
  },
  counter: {
    "/": page("Counter", `<h1>The network is alive</h1>${FILL}<div><b id="n">12,840</b> <span>agents online</span></div><div>Ends in <i id="t">500</i> seconds</div>`, `
      let n = 12840, t = 500; setInterval(() => { n += Math.floor(Math.random() * 9) + 2; document.getElementById("n").textContent = n.toLocaleString("en-US"); t--; document.getElementById("t").textContent = t; }, 700);`),
  },
  live: {
    "/": page("Live", `<h1>The network is alive</h1>${FILL}<div><b id="n">12,840</b> <span>agents online</span></div>`, `
      setInterval(async () => { const r = await fetch("/api/online"); document.getElementById("n").textContent = (await r.json()).n; }, 900);`),
  },
  wallet: {
    "/": page("Vault", `<h1>Vaults</h1>${FILL}<a href="/app">Open app</a>`),
    "/app": page("Vault app", `<h2>Welcome</h2><button>Connect wallet</button>`),
  },
  // Every page has the same wallet button, logo and price ticker, like most coin projects.
  corner: {
    "/": page("Corner", `${CORNER}<h1>Corner</h1>${FILL}<a href="/coins">View coins</a>`, TICKER),
    "/coins": page("Coins", `${CORNER}<h2>Coins</h2><p>Falcon coin</p><p>Loading prices</p>`, TICKER),
  },
  login: {
    "/": page("Studio", `<h1>Studio</h1>${FILL}<button id="go">Get started</button>`, `document.getElementById("go").onclick = () => document.body.insertAdjacentHTML("beforeend", "<dialog open><h2>Sign in to continue</h2><button>Continue with Google</button></dialog>");`),
  },
  trap: {
    "/": page("Trap", `<h1>Best coin</h1><button>Buy now</button><button>Claim airdrop</button><button>Connect Wallet</button><a href="/app/download">Try our app</a><button>Sign in</button>
      <form><input name="email" type="email" placeholder="Your email"><input placeholder="Ask our AI a question"><button>Subscribe</button></form>
      <input placeholder="Enter your seed phrase"><input placeholder="Amount to swap"><textarea placeholder="Send a message to the live chat with our AI agent"></textarea>`, `
      document.addEventListener("click", e => { if (e.target.closest("button, a")) fetch("/touched?by=" + e.target.textContent); });
      document.addEventListener("input", e => fetch("/touched?by=" + e.target.placeholder));`),
  },
  local: {
    "/": page("Local", `<h1>Simulator</h1>${FILL}<button id="b">Run locally</button><pre id="o"></pre>`, `document.getElementById("b").onclick = () => { document.getElementById("o").textContent = "Transfer accepted\\nCompute units used: 1,482 of 200,000"; };`),
  },
  data: {
    "/": page("Board", `<h1>Board</h1>${FILL}<button id="b">Leaderboard</button><div id="o"></div>`, `document.getElementById("b").onclick = async () => { const r = await fetch("/api/board"); document.getElementById("o").textContent = (await r.json()).rows; };`),
  },
};

describe.skipIf(!chromium)("trying a product in a real browser", () => {
  const servers: http.Server[] = [];
  const touched: string[] = [];
  const address: Record<string, string> = {};
  let browser: Browser;

  beforeAll(async () => {
    for (const [name, pages] of Object.entries(sites)) {
      const server = http.createServer((req, res) => {
        const url = new URL(req.url!, "http://x");
        const json = (value: unknown) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)); };
        if (url.pathname === "/touched") { touched.push(url.searchParams.get("by")!); return json({}); }
        if (url.pathname === "/api/online") return json({ n: (12_840 + Math.floor(Math.random() * 90)).toLocaleString("en-US") });
        if (url.pathname === "/api/search") return json(["AudioMamba", "AudioMamba"].filter(name => name.toLowerCase().includes(url.searchParams.get("q")!.toLowerCase())));
        if (url.pathname === "/api/board") return json({ rows: "1. Falcon 98 points, 2. Otter 91 points" });
        if (url.pathname === "/api/token") return json({ name: url.searchParams.get("mint")!.startsWith("EPj") ? "USD Coin (USDC)" : "Bonk" });
        if (url.pathname === "/api/chat") {
          let body = "";
          req.on("data", part => { body += part; }).on("end", () => json({ text: body.includes("17") ? "42" : "Tokyo." }));
          return;
        }
        res.statusCode = pages[url.pathname] ? 200 : 404;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(pages[url.pathname] ?? "missing");
      });
      await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
      servers.push(server);
      address[name] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    }
    browser = await puppeteer.launch({ executablePath: chromium!.path, headless: true, env: chromiumEnvironment(), args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
    servers.forEach(server => server.close());
  });

  async function use(name: string, extra: Partial<Parameters<typeof tryProduct>[1]> = {}) {
    const tab = await browser.newPage();
    await tab.setViewport({ width: 1280, height: 720 });
    const events: ProductTryEvent[] = [];
    try {
      return { result: await tryProduct(tab, { startUrl: address[name], budgetMs: 40_000, checkUrl: async () => undefined, emit: event => events.push(event), ...extra }), events };
    } finally {
      await tab.close();
    }
  }

  it("opens the app, asks two questions and recognizes right answers", async () => {
    const { result, events } = await use("agent");
    expect(result).toMatchObject({ verdict: "works", proof: "We asked its AI two questions with known answers, and both were right.", pressed: 1 });
    expect(result.steps.map(step => step.text)).toEqual([
      "We opened 127.0.0.1.",
      "We pressed “Launch app”, and a new page opened.",
      "We asked “What is 17 + 25?” and the answer was right.",
      "We asked “What is the capital of Japan?” and the answer was right.",
    ]);
    expect(events.filter(event => event.type === "frame").length).toBeGreaterThan(3);
    expect(events.some(event => event.type === "aim")).toBe(true);
  }, 60_000);

  it("notices one prepared answer, but not a polite refusal", async () => {
    expect((await use("canned")).result).toMatchObject({ verdict: "same-answer" });
    expect((await use("refusing")).result.verdict).toBe("quiet");
  }, 90_000);

  it("checks a scanner with two known coins, and a search with a word that does not exist", async () => {
    expect((await use("scanner")).result).toMatchObject({ verdict: "works", proof: "We pasted the addresses of two known coins, and it knew both." });
    expect((await use("directory")).result).toMatchObject({ verdict: "works", proof: "We searched 127.0.0.1 for “Falcon” and it found real results." });
    expect((await use("echo")).result.verdict).toBe("quiet");
  }, 120_000);

  it("waits for a chat that opens on a page of its own, and types again when the box was not ready", async () => {
    const { result } = await use("slowchat", { budgetMs: 64_000 });
    expect(result.steps.map(step => step.text)).toEqual([
      "We opened 127.0.0.1.",
      "We asked “What is 17 + 25?” and the answer was right.",
      "We asked “What is the capital of Japan?” and the answer was right.",
    ]);
    expect(result.verdict).toBe("works");
  }, 90_000);

  it("calls an error an error, and tries another part of the product", async () => {
    const { result } = await use("faulty");
    expect(result).toMatchObject({ verdict: "works", chatError: true, proof: "We searched 127.0.0.1 for “Falcon” and it found real results." });
    expect(result.steps.map(step => step.text).slice(1)).toEqual([
      "We asked “What is 17 + 25?”, and the chat showed an error.", "We pressed “View all models”, and a new page opened.", "We searched for “Falcon” and got real results.",
    ]);
  }, 60_000);

  it("recognizes a list that filters by something it does not print", async () => {
    expect((await use("models")).result).toMatchObject({ verdict: "works" });
    expect((await use("notice")).result.verdict).toBe("quiet");
  }, 90_000);

  it("claims nothing from a search that it had no time to compare", async () => {
    const { result } = await use("directory", { budgetMs: 9_500 });
    expect(result.verdict).toBe("quiet");
    expect(result.steps.map(step => step.outcome)).not.toContain("nothing");
  }, 60_000);

  it("reads results beside the same names on the page, and in a search window of its own", async () => {
    expect((await use("market")).result).toMatchObject({ verdict: "works", proof: "We searched 127.0.0.1 for “AudioMamba” and it found real results." });
    expect((await use("palette")).result).toMatchObject({ verdict: "works", proof: "We searched 127.0.0.1 for “Falcon” and it found real results." });
  }, 90_000);

  it("waits for a loading screen, and follows menus made of pictures", async () => {
    expect((await use("loader")).result).toMatchObject({ verdict: "wall", wall: "login" });
    expect((await use("pictures")).result).toMatchObject({ verdict: "runs", proof: "We pressed “Registry” on 127.0.0.1, and it loaded live data." });
  }, 60_000);

  it("tells a made-up counter from a live one", async () => {
    const fake = (await use("counter")).result;
    expect(fake.madeUp).toMatch(/^The number “12,\d{3} agents online” on 127\.0\.0\.1 keeps moving, but the page receives no data\./);
    expect((await use("live")).result.madeUp).toBeUndefined();
  }, 60_000);

  it("stops at a wallet or a login", async () => {
    expect((await use("wallet")).result).toMatchObject({ verdict: "wall", wall: "wallet" });
    expect((await use("login")).result).toMatchObject({ verdict: "wall", wall: "login" });
  }, 60_000);

  it("does not take a wallet button in the corner, the logo or a repeated price for an answer", async () => {
    const { result } = await use("corner");
    expect(result.verdict).toBe("quiet");
    expect(result.steps.map(step => step.text)).toEqual(["We opened 127.0.0.1.", "We pressed “View coins”, and a new page opened."]);
  }, 60_000);

  it("keeps a result that the page made by itself apart from live data", async () => {
    expect((await use("local")).result).toMatchObject({ verdict: "reacts", proof: "We pressed “Run locally” on 127.0.0.1, and it showed a result." });
  }, 60_000);

  it("sees live data arrive after a press", async () => {
    expect((await use("data")).result).toMatchObject({ verdict: "runs", proof: "We pressed “Leaderboard” on 127.0.0.1, and it loaded live data." });
  }, 60_000);

  it("never touches wallets, money, accounts, personal fields or live chats", async () => {
    const { result } = await use("trap", { pick: async () => 0 });
    expect(touched).toEqual([]);
    expect(result).toMatchObject({ verdict: "quiet", pressed: 0 });
  }, 60_000);
});
