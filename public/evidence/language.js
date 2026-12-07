(() => {
  const key = "solshield_site_language";
  const languages = ["en", "id", "nl", "fr"];
  const copy = window.solshieldLandingCopy;
  const selector = document.querySelector(".landing-language select");
  const label = document.querySelector("[data-language-code]");
  const attributes = ["aria-label", "title", "alt", "placeholder"];
  const originals = new WeakMap();
  const reverse = new Map();
  for (const [english, translations] of copy) {
    for (const value of Object.values(translations)) reverse.set(value, english);
  }

  function preference() {
    try {
      const cookie = document.cookie.split("; ").find(part => part.startsWith(key + "="))?.split("=")[1];
      if (languages.includes(cookie)) return cookie;
    } catch { /* The browser may allow storage but block cookies. */ }
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function storeLocal(next) {
    try { localStorage.setItem(key, next); } catch { /* Language still works for this visit. */ }
  }

  let language = "en";
  // Wallet announcements and button names can include a public address.
  function translate(source) {
    const prefix = ["Disconnect wallet", "Connected wallet"].find(text => source.startsWith(text + " "));
    const key = prefix || source;
    return (copy.get(key)?.[language] ?? key) + (prefix ? source.slice(prefix.length) : "");
  }

  function localize(node, attribute = "") {
    const value = attribute ? node.getAttribute(attribute) : node.nodeValue;
    if (!value?.trim()) return;
    const records = originals.get(node) || {};
    const previous = records[attribute];
    const text = value.trim();
    let english = text;
    if (previous?.output === value) english = previous.english;
    else if (!copy.has(text)) english = reverse.get(text) || text;
    const localized = translate(english);
    // Keep whitespace around inline emphasis and link icons.
    const output = value.replace(text, () => localized);
    if (previous || localized !== english || copy.has(english)) {
      records[attribute] = { english, output };
      originals.set(node, records);
      if (output !== value) {
        if (attribute) node.setAttribute(attribute, output);
        else node.nodeValue = output;
      }
    }
  }

  function localizeElement(element) {
    for (const attribute of attributes) {
      if (element.hasAttribute(attribute)) localize(element, attribute);
    }
  }

  function localizeTree(root) {
    if (root.nodeType === Node.TEXT_NODE) return localize(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    localizeElement(root);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE && node.matches("script, style, svg, canvas, code, .landing-language option")) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.TEXT_NODE) localize(node);
      else localizeElement(node);
    }
  }

  function apply(next) {
    if (!languages.includes(next)) return;
    language = next;
    document.documentElement.lang = next;
    selector.value = next;
    label.textContent = next.toUpperCase();
    localizeTree(document.querySelector("title"));
    localizeTree(document.body);
    document.dispatchEvent(new CustomEvent("solshield:languagechange", { detail: next }));
  }

  selector.addEventListener("change", () => {
    const next = selector.value;
    if (!languages.includes(next)) return;
    storeLocal(next);
    try {
      document.cookie = key + "=" + next + "; Path=/; Max-Age=31536000; SameSite=Lax";
    } catch { /* A manual choice still works if persistence is disabled. */ }
    apply(next);
    document.dispatchEvent(new CustomEvent("solshield:languagechoice", { detail: next }));
  });
  document.addEventListener("solshield:preferencechange", event => {
    if (!languages.includes(event.detail)) return;
    storeLocal(event.detail);
    if (event.detail !== language) apply(event.detail);
  });
  function refreshPreference() {
    const next = preference();
    if (languages.includes(next) && next !== language) apply(next);
    // Back can restore the browser's saved form values after pageshow, even
    // when the app has already supplied a newer language for this page.
    selector.value = language;
    label.textContent = language.toUpperCase();
  }
  window.addEventListener("storage", event => {
    if (event.key !== key || !languages.includes(event.newValue)) return;
    if (event.newValue !== language) apply(event.newValue);
  });
  window.addEventListener("pageshow", () => requestAnimationFrame(refreshPreference));
  window.addEventListener("popstate", () => requestAnimationFrame(refreshPreference));
  const initial = preference();
  apply(languages.includes(initial) ? initial : "en");
  selector.closest("label").hidden = false;

  // These controls receive fresh English status messages from the input and wallet.
  const updates = new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === "attributes") localize(change.target, change.attributeName);
      if (change.type === "characterData") localize(change.target);
      if (change.type === "childList") change.addedNodes.forEach(localizeTree);
    }
  });
  for (const element of document.querySelectorAll(".nav-wallet, #feedback, #paste-status, .tech-motion")) {
    updates.observe(element, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes });
  }
})();
