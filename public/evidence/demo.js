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

const toolChoices = document.querySelector(".tool-choices");
const projectTab = document.getElementById("pick-project");
const sample = document.getElementById("sample");

function setupTabs(tablist, onSelect = () => {}, onActivate = () => {}) {
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  const pairs = tabs.map(tab => [tab, document.getElementById(tab.getAttribute("aria-controls"))]);
  function select(selected) {
    for (const [tab, panel] of pairs) {
      const active = tab === selected;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      panel.hidden = !active;
    }
    onSelect(selected);
  }
  function activate(tab) {
    select(tab);
    tab.focus({ preventScroll: true });
    onActivate(tab);
  }
  for (const [tab, panel] of pairs) {
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    tab.addEventListener("click", () => activate(tab));
    tab.addEventListener("keydown", event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const index = tabs.indexOf(tab);
      const next = { Home: 0, End: tabs.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activate(tabs[(next + tabs.length) % tabs.length]);
    });
  }
  select(tablist.querySelector('[aria-selected="true"]') ?? tabs[0]);
  tablist.hidden = false;
  return select;
}
const featuredToolIndex = document.getElementById("featured-tool-index");
const automationToolIndex = document.getElementById("automation-tool-index");
const toolMethods = Array.from(document.querySelectorAll("#how-solshield-checks details"));
const signal = document.getElementById("tool-signal");
const sealRings = signal.querySelectorAll(".seal-ring");
let sealVisible = false;
let selectedTool;
function stopSealPulse() {
  for (const ring of sealRings) {
    for (const animation of ring.getAnimations()) animation.cancel();
  }
}
function pulseSeal() {
  if (!sealVisible || document.hidden || reducedMotion.matches) return;
  stopSealPulse();
  sealRings.forEach((ring, index) => {
    ring.animate([
      { transform: "scale(1.06)", opacity: 0 },
      { transform: "scale(1.22)", opacity: .56, offset: .16 },
      { transform: "scale(1.94)", opacity: 0 }
    ], { duration: 1200, delay: index * 260, easing: "ease-out" });
  });
}
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(([entry]) => {
    const visible = entry.intersectionRatio >= .2;
    if (visible === sealVisible) return;
    sealVisible = visible;
    if (visible) pulseSeal();
    else stopSealPulse();
  }, {threshold: .2});
  observer.observe(signal);
}
reducedMotion.addEventListener("change", stopSealPulse);
const showTool = setupTabs(toolChoices, tab => {
  if (tab !== selectedTool) {
    selectedTool = tab;
    pulseSeal();
  }
  const automation = tab.id === "pick-automate";
  featuredToolIndex.hidden = automation;
  automationToolIndex.hidden = !automation;
  const methodOpen = toolMethods.some(method => !method.hidden && method.open);
  for (const method of toolMethods) {
    method.hidden = method.id !== "flow-" + tab.dataset.flow;
    method.open = !method.hidden && methodOpen;
  }
}, tab => {
  if (tab.id !== "pick-transfer" || !matchMedia("(max-width: 760px)").matches) return;
  const action = document.querySelector("#path-transfer .tool-action");
  const bounds = action.getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > document.documentElement.clientHeight) {
    action.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reducedMotion.matches ? "instant" : "smooth" });
  }
});
const exampleTabs = Array.from(document.querySelectorAll("[data-example-tabs]"), list => ({
  key: list.dataset.exampleTabs,
  list,
  select: setupTabs(list)
}));

const toolSection = toolChoices.closest(".tool-section");
function sizeToolExamples() {
  // Read all examples together before paint. Normal tab switches only toggle hidden.
  toolSection.removeAttribute("data-sized");
  toolSection.setAttribute("data-measuring", "");
  toolSection.style.removeProperty("--caption-height");
  function reserveTallest(selector, property) {
    const heights = Array.from(toolSection.querySelectorAll(selector), element => element.getBoundingClientRect().height);
    toolSection.style.setProperty(property, Math.ceil(Math.max(...heights)) + "px");
  }
  reserveTallest(".tool-sample figcaption", "--caption-height");
  reserveTallest(".tool-copy", "--copy-height");
  reserveTallest(".tool-sample", "--report-height");
  reserveTallest(".tool-index", "--index-height");
  toolSection.removeAttribute("data-measuring");
  toolSection.setAttribute("data-sized", "");
}
sizeToolExamples();
document.fonts.ready.then(sizeToolExamples);
document.addEventListener("solshield:languagechange", sizeToolExamples);
let pendingToolResize;
let toolViewportWidth = document.documentElement.clientWidth;
window.addEventListener("resize", () => {
  const width = document.documentElement.clientWidth;
  if (width === toolViewportWidth) return;
  toolViewportWidth = width;
  cancelAnimationFrame(pendingToolResize);
  pendingToolResize = requestAnimationFrame(sizeToolExamples);
});

function openSample(behavior) {
  showTool(projectTab);
  sample.scrollIntoView({ block: "center", behavior });
}
// Store the view on this browser-history entry so two visits can return to different tools.
function rememberLanding(trigger) {
  const view = {
    address: input.value,
    tool: toolChoices.querySelector('[aria-selected="true"]').id,
    examples: Object.fromEntries(exampleTabs.map(({key, list}) => [key, list.querySelector('[aria-selected="true"]').id])),
    methodOpen: toolMethods.some(method => !method.hidden && method.open),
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
    const tool = document.getElementById(view.tool);
    if (toolChoices.contains(tool)) showTool(tool);
    for (const {key, list, select} of exampleTabs) {
      const savedId = view.examples?.[key] ?? (key === "automation" ? view.automation : null);
      const tab = savedId && document.getElementById(savedId);
      if (tab && list.contains(tab)) select(tab);
    }
    const method = toolMethods.find(item => !item.hidden);
    if (method) method.open = view.methodOpen === true;
    toolsMenu.open = view.menuOpen;
    stories.scrollLeft = view.storyOffset;
    const source = view.href ? document.links[view.linkIndex] : input;
    if (source && (!view.href || source.href === view.href)) source.focus({ preventScroll: true });
    window.scrollTo({top:view.scrollY,behavior:"instant"});
    return;
  }
  if (location.hash === "#sample") {
    openSample("instant");
  } else if (location.hash === "#how-solshield-checks" || toolMethods.some(method => "#" + method.id === location.hash)) {
    const tool = Array.from(toolChoices.children).find(tab => "#flow-" + tab.dataset.flow === location.hash);
    if (tool) showTool(tool);
    const method = toolMethods.find(item => !item.hidden);
    method.open = true;
    method.scrollIntoView({ block: "start", behavior: "instant" });
  } else {
    const tab = Array.from(toolChoices.querySelectorAll('[role="tab"]')).find(button =>
      "#" + button.getAttribute("aria-controls") === location.hash);
    if (tab) {
      showTool(tab);
      document.getElementById("tools").scrollIntoView({behavior:"instant"});
    }
  }
}
window.addEventListener("pageshow", () => requestAnimationFrame(restoreLanding));
window.addEventListener("popstate", () => requestAnimationFrame(restoreLanding));

let pasteEffect;
input.addEventListener("input", event => {
  feedback.replaceChildren();
  input.removeAttribute("aria-invalid");
  pasteEffect?.cancel();
  const address = input.value.trim();
  const pasted = event.inputType === "insertFromPaste" && address !== "";
  const ready = pasted && !addressError(address);
  addressRow.toggleAttribute("data-address-pasted", ready);
  pasteStatus.textContent = ready ? "Address pasted. Ready to check." : "";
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

function addressError(address) {
  if (!address) return "Paste a coin address or a website to check it.";
  if (address === "11111111111111111111111111111111" || /^0x0{40}$/i.test(address)) {
    return "This is a system address. Paste the coin’s own address instead.";
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(address) || isSolanaAddress(address)) return "";
  // A website, a repository or a post. BuildCheck reads the address itself.
  if (/^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:[\/?#]\S*)?$/i.test(address)) return "";
  return "Paste a complete coin address, or a link to the project.";
}

document.querySelector("#check-form").addEventListener("submit", event => {
  pasteEffect?.cancel();
  const address = input.value.trim();
  const message = addressError(address);
  if (message) {
    event.preventDefault();
    feedback.textContent = message;
    input.setAttribute("aria-invalid", "true");
    input.focus();
    return;
  }
  input.removeAttribute("aria-invalid");
  input.value = address;
  rememberLanding(input);
});
