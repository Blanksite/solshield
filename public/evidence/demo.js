const localApp = window.location.origin;
for (const link of document.querySelectorAll("[data-app-route]")) {
  link.href = new URL(link.dataset.appRoute, localApp).href;
}
const toolsMenu = document.querySelector(".tool-menu");
const toolsToggle = toolsMenu.querySelector("summary");
for (const eventType of ["pointerdown", "focusin"]) {
  document.addEventListener(eventType, event => {
    if (toolsMenu.open && !toolsMenu.contains(event.target)) toolsMenu.open = false;
  });
}
toolsMenu.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !toolsMenu.open) return;
  event.preventDefault();
  toolsMenu.open = false;
  toolsToggle.focus();
});
toolsMenu.addEventListener("click", event => {
  if (event.target.closest("a")) toolsMenu.open = false;
});
const input = document.querySelector("#project-address");
const feedback = document.querySelector("#feedback");
const pasteStatus = document.querySelector("#paste-status");
const guardian = document.querySelector(".guardian-art");
const portrait = guardian.querySelector(".guardian-portrait");
const glassTarget = guardian.querySelector(".guardian-hit");
const hoverAllowed = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
function revealRim() {
  if (portrait.naturalWidth) guardian.classList.add("is-ready");
}
if (portrait.complete) revealRim();
else portrait.addEventListener("load", revealRim, { once: true });

function followPointer(event) {
  if (!hoverAllowed.matches || event.pointerType === "touch") return;
  const bounds = glassTarget.getBoundingClientRect();
  const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
  const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
  guardian.dataset.hover = "";
  guardian.style.setProperty("--glass-x", (-y * 4).toFixed(2) + "deg");
  guardian.style.setProperty("--glass-y", (x * 6).toFixed(2) + "deg");
  guardian.style.setProperty("--glint-offset", (x * 48).toFixed(1) + "px");
}
function settleGlass() {
  guardian.removeAttribute("data-hover");
  for (const property of ["--glass-x", "--glass-y", "--glint-offset"]) {
    guardian.style.removeProperty(property);
  }
}
glassTarget.addEventListener("pointerenter", followPointer);
glassTarget.addEventListener("pointermove", followPointer);
glassTarget.addEventListener("pointerleave", settleGlass);
glassTarget.addEventListener("pointercancel", settleGlass);
hoverAllowed.addEventListener("change", settleGlass);
window.addEventListener("blur", settleGlass);

const checkButton = document.querySelector("#check-form .primary");
checkButton.addEventListener("pointermove", event => {
  if (!hoverAllowed.matches || event.pointerType === "touch") return;
  // Measure the fixed click target while its surface and label follow the pointer.
  const bounds = checkButton.getBoundingClientRect();
  const x = (event.clientX - bounds.left) / bounds.width - 0.5;
  const y = (event.clientY - bounds.top) / bounds.height - 0.5;
  checkButton.style.setProperty("--magnet-x", (x * 5).toFixed(2) + "px");
  checkButton.style.setProperty("--magnet-y", (y * 4).toFixed(2) + "px");
});
function settleCheckButton() {
  checkButton.style.removeProperty("--magnet-x");
  checkButton.style.removeProperty("--magnet-y");
}
checkButton.addEventListener("pointerleave", settleCheckButton);
checkButton.addEventListener("pointercancel", settleCheckButton);
hoverAllowed.addEventListener("change", settleCheckButton);
window.addEventListener("blur", settleCheckButton);

const addressRow = input.closest(".form-row");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const stories = document.querySelector("#latest-stories");
const storyControls = document.querySelector(".latest-controls");
const [previousStory, nextStory] = storyControls.querySelectorAll("button");
const storyPosition = storyControls.querySelector(".story-position");

function updateStoryControls() {
  const lastPosition = stories.scrollWidth - stories.clientWidth;
  storyControls.hidden = lastPosition <= 2;
  if (storyControls.hidden) return;
  const start = stories.getBoundingClientRect().left;
  const distances = Array.from(stories.children, story => Math.abs(story.getBoundingClientRect().left - start));
  const active = distances.indexOf(Math.min(...distances));
  const position = (active + 1) + " / " + stories.children.length;
  if (storyPosition.textContent !== position) storyPosition.textContent = position;
  previousStory.setAttribute("aria-disabled", String(stories.scrollLeft <= 2));
  nextStory.setAttribute("aria-disabled", String(stories.scrollLeft >= lastPosition - 2));
}

function moveStory(direction) {
  const control = direction < 0 ? previousStory : nextStory;
  if (control.getAttribute("aria-disabled") === "true") return;
  const firstLeft = stories.firstElementChild.getBoundingClientRect().left;
  const stops = Array.from(stories.children, card => card.getBoundingClientRect().left - firstLeft);
  if (direction < 0) stops.reverse();
  const nextStop = stops.find(stop => direction * (stop - stories.scrollLeft) > 2);
  if (nextStop !== undefined) {
    stories.scrollTo({ left: nextStop, behavior: reducedMotion.matches ? "instant" : "smooth" });
  }
}
previousStory.addEventListener("click", () => moveStory(-1));
nextStory.addEventListener("click", () => moveStory(1));
stories.addEventListener("scroll", updateStoryControls, { passive: true });
window.addEventListener("resize", updateStoryControls);
updateStoryControls();

function setupTechnologyStrip() {
  const viewport = document.querySelector(".tech-window");
  const logos = viewport.querySelector(".tech-logos");
  const button = document.querySelector(".tech-motion");
  // The second copy fills the seam. Only the first set appears in keyboard and screen-reader navigation.
  const repeat = logos.cloneNode(true);
  repeat.setAttribute("aria-hidden", "true");
  for (const link of repeat.querySelectorAll("a")) link.tabIndex = -1;
  viewport.append(repeat);

  let cycleWidth = logos.getBoundingClientRect().width;
  let visible = false;
  let hovering = false;
  let paused = false;
  let frame = 0;
  let lastTime = 0;
  let remainder = 0;
  const pixelsPerSecond = 32;

  function advance(now) {
    const delta = lastTime ? Math.min(now - lastTime, 64) : 0;
    lastTime = now;
    remainder += delta * pixelsPerSecond / 1000;
    const step = Math.floor(remainder);
    if (step && cycleWidth > 0) {
      viewport.scrollLeft = (viewport.scrollLeft + step) % cycleWidth;
      remainder -= step;
    }
    frame = requestAnimationFrame(advance);
  }

  function syncMotion() {
    cancelAnimationFrame(frame);
    lastTime = 0;
    if (visible && !document.hidden && !reducedMotion.matches && !paused && !hovering && !viewport.matches(":focus-within")) {
      frame = requestAnimationFrame(advance);
    }
  }

  function setPaused(value) {
    paused = value;
    const label = paused ? "Resume logo motion" : "Pause logo motion";
    button.toggleAttribute("data-paused", paused);
    button.setAttribute("aria-label", label);
    button.title = label;
    syncMotion();
  }

  function applyPreference() {
    if (cycleWidth > 0 && viewport.scrollLeft >= cycleWidth) viewport.scrollLeft %= cycleWidth;
    repeat.hidden = reducedMotion.matches;
    button.hidden = reducedMotion.matches;
    viewport.toggleAttribute("data-loop", !reducedMotion.matches);
    syncMotion();
  }

  new ResizeObserver(() => { cycleWidth = logos.getBoundingClientRect().width; }).observe(logos);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncMotion();
  }).observe(viewport);
  button.addEventListener("click", () => setPaused(!paused));
  viewport.addEventListener("pointerenter", event => {
    hovering = event.pointerType === "mouse";
    syncMotion();
  });
  viewport.addEventListener("pointerleave", () => {
    hovering = false;
    syncMotion();
  });
  viewport.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch" && !reducedMotion.matches) setPaused(true);
  });
  viewport.addEventListener("focusin", syncMotion);
  viewport.addEventListener("focusout", () => queueMicrotask(syncMotion));
  document.addEventListener("visibilitychange", syncMotion);
  reducedMotion.addEventListener("change", applyPreference);
  applyPreference();
}
setupTechnologyStrip();

/* Replays a real BuildCheck visit, scene by scene. Without motion or script, the page shows its result. */
function setupFilm() {
  const film = document.querySelector(".film");
  const button = film.querySelector(".film-toggle");
  const cursor = film.querySelector(".film-cursor");
  const shots = film.querySelectorAll("[data-shot]");
  const lines = film.querySelectorAll("[data-line]");
  const steps = film.querySelectorAll("[data-step]");
  // Which picture, where the browser points on it, and how long to look at it.
  const scenes = [
    { ms: 2300 },
    { ms: 2700, at: [57.2, 62.6] },
    { ms: 2000 },
    { ms: 3000, at: [16.2, 50] },
    { ms: 3200, at: [16.2, 50] },
  ];
  let scene = -1;
  let timer = 0;
  let stepTimer = 0;
  let visible = false;
  let paused = reducedMotion.matches;

  function show(index) {
    scene = index;
    const done = index >= scenes.length;
    const shot = Math.min(index, scenes.length - 1);
    for (const image of shots) image.toggleAttribute("data-on", Number(image.dataset.shot) === shot);
    for (const line of lines) line.toggleAttribute("data-on", Number(line.dataset.line) === shot);
    const at = !done && scenes[shot].at;
    cursor.toggleAttribute("data-on", Boolean(at));
    if (at) {
      cursor.style.left = at[0] + "%";
      cursor.style.top = at[1] + "%";
    }
    for (const step of steps) {
      const own = Number(step.dataset.step);
      step.dataset.at = own < shot || done ? "done" : own === shot ? "now" : "next";
    }
    film.toggleAttribute("data-done", done);
    clearTimeout(stepTimer);
    if (!done) stepTimer = setTimeout(() => {
      for (const step of steps) if (Number(step.dataset.step) === shot) step.dataset.at = "done";
    }, scenes[shot].ms * .62);
  }
  function next() {
    show(scene >= scenes.length ? 0 : scene + 1);
    timer = setTimeout(next, scene >= scenes.length ? 6500 : scenes[scene].ms);
  }
  function sync() {
    clearTimeout(timer);
    const playing = visible && !paused && !document.hidden;
    film.dataset.state = playing ? "playing" : paused && scene < 0 ? "still" : "paused";
    const label = paused ? "Play the recording" : "Pause the recording";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.toggleAttribute("data-paused", paused);
    if (playing) timer = setTimeout(next, scene < 0 ? 0 : 900);
  }
  button.hidden = false;
  button.addEventListener("click", () => {
    paused = !paused;
    sync();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    // The pictures must be there before the story starts.
    if (visible) for (const image of shots) image.loading = "eager";
    sync();
  }, { threshold: .35 }).observe(film);
  document.addEventListener("visibilitychange", sync);
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) paused = true;
    sync();
  });
}
setupFilm();

/* One question is always open. On a phone its answer sits right below it. */
const asks = Array.from(document.querySelectorAll(".ask"));
function openAsk(selected) {
  for (const ask of asks) {
    const active = ask === selected;
    ask.setAttribute("aria-expanded", String(active));
    document.getElementById(ask.getAttribute("aria-controls")).toggleAttribute("data-on", active);
  }
}

/* The guard takes the question, looks it up and turns to the answer. */
function setupGuard() {
  const stage = document.querySelector(".asks"), post = stage.querySelector(".ask-guard"), button = post.querySelector(".guard");
  const lines = stage.querySelector(".ask-lines"), says = Array.from(post.querySelectorAll("[data-says]"));
  const phone = window.matchMedia("(max-width: 900px)");
  const guard = window.solshieldGuard(button);
  let timers = [], spoken = "idle";
  const current = () => asks.find(ask => ask.getAttribute("aria-expanded") === "true");
  const screenOf = ask => document.getElementById(ask.getAttribute("aria-controls"));
  const say = key => { for (const line of says) line.toggleAttribute("data-on", line.dataset.says === key); };
  const later = (wait, run) => timers.push(setTimeout(run, wait));

  // On a phone the guard stands in the answer itself, so it is never out of sight.
  function place() {
    const home = phone.matches ? screenOf(current()).querySelector(".ask-body") : stage;
    if (post.parentElement !== home) home.prepend(post);
  }
  function draw() {
    if (phone.matches) return lines.replaceChildren();
    const base = stage.getBoundingClientRect(), box = button.getBoundingClientRect(), ask = current(), screen = screenOf(ask);
    const middle = box.top - base.top + box.height * .46;
    const curve = (x1, y1, x2, y2) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
    const wires = asks.map(item => {
      const from = item.getBoundingClientRect();
      return [item === ask ? "in" : "", curve(from.right - base.left, from.top - base.top + from.height / 2, box.left - base.left + 6, middle)];
    }).sort((a, b) => a[0].length - b[0].length);
    wires.push(["out", `M${box.right - base.left - 6} ${middle}H${screen.getBoundingClientRect().left - base.left}`]);
    lines.setAttribute("viewBox", `0 0 ${base.width} ${base.height}`);
    lines.innerHTML = wires.map(([role, d]) => `<g data-role="${role}"><path class="ask-wire" d="${d}"/><path class="ask-packet" d="${d}"/></g>`).join("");
  }
  function settle(ask) {
    const screen = screenOf(ask), tone = screen.dataset.tone;
    stage.dataset.tone = tone;
    stage.removeAttribute("data-busy");
    guard.mood(tone);
    guard.lights([tone, tone, tone]);
    say(spoken = screen.id);
  }
  function play(ask) {
    timers.forEach(clearTimeout);
    timers = [];
    stage.removeAttribute("data-idle");
    place();
    draw();
    if (reducedMotion.matches) return settle(ask);
    stage.dataset.busy = "";
    delete stage.dataset.tone;
    guard.mood("work");
    guard.lights([]);
    guard.look(ask);
    say(spoken = "work");
    later(420, () => guard.look(screenOf(ask)));
    later(760, () => settle(ask));
    later(2300, () => guard.look(null));
  }
  button.addEventListener("click", () => {
    say("poke");
    later(2600, () => say(spoken));
  });
  for (const ask of asks) {
    ask.addEventListener("focus", () => { if (ask.matches(":focus-visible")) guard.look(ask); });
    ask.addEventListener("blur", () => guard.look(null));
  }
  place();
  phone.addEventListener("change", () => { place(); draw(); });
  new ResizeObserver(draw).observe(stage);
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect();
    if (stage.hasAttribute("data-idle")) play(current());
  }, { threshold: .5 });
  seen.observe(stage);
  return play;
}
const playAsk = setupGuard();

for (const ask of asks) {
  ask.addEventListener("click", () => {
    const top = ask.getBoundingClientRect().top;
    openAsk(ask);
    playAsk(ask);
    // Closing the answer above must not push the question away from the finger.
    const moved = ask.getBoundingClientRect().top - top;
    if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: "instant" });
  });
}
// Store the view on this browser-history entry so two visits can return to different tools.
function rememberLanding(trigger) {
  const view = {
    address: input.value,
    ask: asks.find(ask => ask.getAttribute("aria-expanded") === "true")?.id,
    storyOffset: stories.scrollLeft,
    scrollY: window.scrollY,
    menuOpen: toolsMenu.open,
    linkIndex: Array.from(document.links).indexOf(trigger),
    href: trigger instanceof HTMLAnchorElement ? trigger.href : null
  };
  history.replaceState({ ...history.state, landingView: view }, "");
}
document.addEventListener("click", event => {
  const link = event.target.closest("a[href]");
  if (link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    rememberLanding(link);
  }
}, true);

function restoreLanding() {
  const view = history.state?.landingView;
  if (view) {
    if (typeof view.address === "string") input.value = view.address;
    const ask = asks.find(item => item.id === view.ask);
    if (ask) { openAsk(ask); playAsk(ask); }
    toolsMenu.open = view.menuOpen;
    stories.scrollLeft = view.storyOffset;
    const source = view.href ? document.links[view.linkIndex] : input;
    if (source && (!view.href || source.href === view.href)) source.focus({ preventScroll: true });
    window.scrollTo({top:view.scrollY,behavior:"instant"});
    return;
  }
  const ask = asks.find(item => "#" + item.getAttribute("aria-controls") === location.hash);
  if (ask) {
    openAsk(ask);
    playAsk(ask);
    ask.scrollIntoView({ block: "start", behavior: "instant" });
  }
}
window.addEventListener("pageshow", () => requestAnimationFrame(restoreLanding));
window.addEventListener("popstate", () => requestAnimationFrame(restoreLanding));

const formHint = document.querySelector("#form-hint"), restingHint = formHint.textContent;
const HEARD = {
  coin: "That’s an address. We’ll see if it’s a coin or a wallet.",
  link: "That’s a link. We’ll check the project behind it.",
  transaction: "That’s a transaction. We’ll show what happened.",
  question: "We’ll answer that in Wallet Terminal."
};
let pasteEffect;
input.addEventListener("input", event => {
  feedback.replaceChildren();
  input.removeAttribute("aria-invalid");
  pasteEffect?.cancel();
  const { kind } = readPaste(input.value);
  const pasted = event.inputType === "insertFromPaste" && kind !== "empty";
  if (kind === "secret") return refuseSecret();
  const heard = pasted ? HEARD[kind] : undefined;
  formHint.textContent = heard ?? restingHint;
  addressRow.toggleAttribute("data-address-pasted", Boolean(heard) && kind !== "question");
  pasteStatus.textContent = heard ?? "";
  if (!pasted || reducedMotion.matches) return;

  const restingStyles = getComputedStyle(addressRow);
  pasteEffect = addressRow.animate([
    { borderColor: "#d1dcff", boxShadow: "0 0 0 0 rgb(125 145 255 / 48%)" },
    { borderColor: "#b1c1ff", boxShadow: "0 0 0 6px rgb(125 145 255 / 25%)", offset: 0.28 },
    { borderColor: restingStyles.borderTopColor, boxShadow: restingStyles.boxShadow }
  ], { id: "ca-paste", duration: 540, easing: "ease-out" });
});
reducedMotion.addEventListener("change", () => pasteEffect?.cancel());

function isSolanaAddress(address) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let number = 0n;
  for (const character of address) number = number * 58n + BigInt(alphabet.indexOf(character));
  const leadingZeroBytes = address.match(/^1*/)[0].length;
  const otherBytes = number === 0n ? 0 : Math.ceil(number.toString(16).length / 2);
  return leadingZeroBytes + otherBytes === 32;
}

function setupLandingWallet() {
  const button = document.querySelector("[data-wallet-toggle]");
  const label = button.querySelector("[data-wallet-label]");
  const notice = document.querySelector("[data-wallet-notice]");
  const message = notice.querySelector("[data-wallet-message]");
  const status = document.querySelector("[data-wallet-status]");
  let provider = null;
  let address = "";
  let pending = "";
  let unsubscribe = () => {};

  function browserWallet() {
    return [window.phantom?.solana, window.solflare, window.solana]
      .find(wallet => typeof wallet?.connect === "function");
  }
  function addressOf(key) {
    const value = key?.toString();
    return isSolanaAddress(value || "") ? value : "";
  }
  function render() {
    label.textContent = pending || (address ? address.slice(0, 4) + "…" + address.slice(-4) : "Connect wallet");
    button.toggleAttribute("data-connected", Boolean(address));
    button.setAttribute("aria-busy", String(Boolean(pending)));
    button.setAttribute("aria-disabled", String(Boolean(pending)));
    const action = address ? "Disconnect wallet " + address : "Connect wallet";
    button.setAttribute("aria-label", pending || action);
    button.title = action;
  }
  function showNotice(text) {
    message.textContent = text;
    notice.hidden = false;
    status.textContent = text;
  }
  function clearWallet() {
    unsubscribe();
    unsubscribe = () => {};
    provider = null;
    address = "";
  }
  function watch(wallet) {
    provider = wallet;
    function changed(key) {
      if (provider !== wallet) return;
      address = addressOf(key);
      if (!address) clearWallet();
      render();
      status.textContent = address ? "Connected wallet " + address : "Wallet disconnected.";
    }
    const remove = wallet.off || wallet.removeListener;
    if (typeof wallet.on !== "function" || typeof remove !== "function") return;
    const disconnected = () => changed(null);
    wallet.on("accountChanged", changed);
    wallet.on("disconnect", disconnected);
    unsubscribe = () => {
      remove.call(wallet, "accountChanged", changed);
      remove.call(wallet, "disconnect", disconnected);
    };
  }

  button.addEventListener("click", async () => {
    if (pending) return;
    notice.hidden = true;
    const wallet = provider || browserWallet();
    if (!wallet) {
      showNotice("Open this page in Phantom or Solflare, or install a Solana wallet extension in your browser.");
      return;
    }
    const disconnecting = Boolean(address);
    pending = disconnecting ? "Disconnecting…" : "Connecting…";
    render();
    try {
      if (disconnecting) {
        await wallet.disconnect?.();
        clearWallet();
        status.textContent = "Wallet disconnected.";
      } else {
        watch(wallet);
        const result = await wallet.connect();
        if (provider !== wallet) return;
        address = address || addressOf(result?.publicKey || wallet.publicKey);
        if (!address) throw new Error("Missing wallet address");
        status.textContent = "Connected wallet " + address;
      }
    } catch (error) {
      if (!disconnecting) clearWallet();
      if (error?.code === 4001 || /reject|cancel|denied/i.test(error?.message || "")) {
        showNotice("Request cancelled. Try again when you’re ready.");
      } else {
        showNotice(disconnecting ? "Couldn’t disconnect. Open your wallet and try again." : "Couldn’t connect. Unlock your wallet and try again.");
      }
    } finally {
      pending = "";
      render();
    }
  });
  function dismiss() {
    notice.hidden = true;
    button.focus();
  }
  notice.querySelector("[data-wallet-dismiss]").addEventListener("click", dismiss);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !notice.hidden) dismiss();
  });
  document.addEventListener("pointerdown", event => {
    if (!event.target.closest(".nav-wallet")) notice.hidden = true;
  });
  const wallet = browserWallet();
  if (wallet?.isConnected && addressOf(wallet.publicKey)) {
    address = addressOf(wallet.publicKey);
    watch(wallet);
  }
  render();
}
setupLandingWallet();

const shieldCopyButton = document.querySelector("[data-copy-shield]");
const shieldAddress = document.querySelector("#shield-contract-address");
const shieldCopyStatus = document.querySelector("[data-copy-shield-status]");
shieldCopyButton?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(shieldAddress.textContent.trim());
    shieldCopyButton.querySelector("span").textContent = "Copied";
    shieldCopyStatus.textContent = "Address copied.";
  } catch {
    window.getSelection()?.selectAllChildren(shieldAddress);
    shieldCopyButton.querySelector("span").textContent = "Copy manually";
    shieldCopyStatus.textContent = "Select the address to copy it manually.";
  }
});

const EXPLORERS = /(?:^|\.)(?:etherscan\.io|basescan\.org|arbiscan\.io|bscscan\.com|polygonscan\.com|blockscan\.com|debank\.com|solscan\.io|explorer\.solana\.com|solana\.fm)$/i;
/** Everyday words that no recovery phrase can contain. The terminal uses the same list. */
const NOT_PHRASE_WORDS = new Set(("the and are for not how why who was were has did does from them but its checking wallet tokens " +
  "thanks approval could should would money crypto scam hack hacked site your mine which been being show send sent").split(" "));

function looksLikeSecret(text) {
  if (/(?:^|[^0-9a-zA-Z])[0-9a-f]{64}(?![0-9a-zA-Z])/i.test(text)) return true;
  if (/\[\s*(?:\d{1,3}\s*,\s*){31,}\d{1,3}\s*\]/.test(text)) return true;
  let run = 0;
  for (const word of text.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)) {
    run = /^[a-z]{3,8}$/.test(word) && !NOT_PHRASE_WORDS.has(word) ? run + 1 : 0;
    if (run >= 12) return true;
  }
  return false;
}

/** What did the person paste? Nothing leaves the page here. */
function readPaste(raw) {
  const text = raw.trim();
  if (!text) return { kind: "empty" };
  if (looksLikeSecret(text)) return { kind: "secret" };
  if (/^0x[0-9a-fA-F]{40}$/.test(text) || isSolanaAddress(text)) return { kind: "coin", text };
  // Also a transaction inside an explorer link. A Solana private key has the same shape, so the terminal checks that before it sends anything.
  if (/(?<![0-9a-zA-Z])(?:0x[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{85,90})(?![0-9a-zA-Z])/.test(text)) return { kind: "transaction", text };
  if (/^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:[\/?#]\S*)?$/i.test(text) && !/\.(?:eth|sol)$/i.test(text)) {
    try {
      const { hostname, pathname } = new URL(/^https?:/i.test(text) ? text : "https://" + text);
      // BuildCheck reads the coin on an explorer page by itself. Wallet pages are for the terminal.
      if (EXPLORERS.test(hostname) && /\/(?:account|address|profile)\//i.test(pathname)) return { kind: "coin", text: pathname.split("/").find(part => /^0x[0-9a-fA-F]{40}$/.test(part) || isSolanaAddress(part)) ?? text };
    } catch { /* Not a link after all. */ }
    return { kind: "link", text };
  }
  return { kind: "question", text };
}

function refuseSecret() {
  input.value = "";
  addressRow.removeAttribute("data-address-pasted");
  formHint.textContent = restingHint;
  pasteStatus.textContent = "";
  feedback.textContent = "Stop. That looks like a recovery phrase or private key. We didn’t send it anywhere. Never paste it on a website.";
}

/** The terminal picks this up in the same tab. An address or transaction never goes into the link, where other sites could see it. */
function openTerminal(text) {
  try {
    sessionStorage.setItem("solshield-paste", text);
  } catch { /* Without storage the terminal opens empty, and the person can paste again. */ }
  location.assign(new URL("/terminal", localApp).href);
}
const openBuildCheck = target => location.assign(new URL("/buildcheck?target=" + encodeURIComponent(target), localApp).href);

const checkForm = document.querySelector("#check-form"), checkLabel = document.querySelector("[data-check-label]");
function setLooking(looking) {
  checkLabel.textContent = looking ? "Looking…" : "Check";
  checkButton.setAttribute("aria-busy", String(looking));
}
let looking = null;
// Back in the browser can show this page exactly as it was left.
window.addEventListener("pageshow", () => { looking = null; setLooking(false); });

checkForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (looking) return;
  pasteEffect?.cancel();
  const { kind, text } = readPaste(input.value);
  if (kind === "secret") return refuseSecret();
  const system = text === "11111111111111111111111111111111" || /^0x0{40}$/i.test(text ?? "");
  if (kind === "empty" || system) {
    feedback.textContent = system ? "This is a system address. Paste the coin’s own address instead." : "Paste something first: an address, a link or a transaction.";
    input.setAttribute("aria-invalid", "true");
    input.focus();
    return;
  }
  input.removeAttribute("aria-invalid");
  input.value = input.value.trim();
  rememberLanding(input);
  if (kind === "link") return openBuildCheck(text);
  if (kind !== "coin") return openTerminal(text);
  const mine = looking = {};
  setLooking(true);
  // When this fails, the terminal still reads both coins and wallets.
  const found = await fetch(new URL("/api/terminal/kind", localApp), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address: text }), signal: AbortSignal.timeout(6000)
  }).then(response => response.ok ? response.json() : null, () => null);
  if (looking !== mine) return;
  if (found?.kind === "coin") openBuildCheck(text);
  else openTerminal(text);
});
