(() => {
  const link = document.querySelector("[data-return-to-landing]");
  if (!link || !document.referrer) return;
  const source = new URL(document.referrer);
  const landing = source.pathname === "/" || source.pathname === "/tools" || source.pathname.startsWith("/evidence/read/");
  if (!landing || source.origin !== location.origin) return;
  const sourcePath = source.pathname + source.search;
  link.href = sourcePath;
  const bar = link.closest("[data-return-bar]");
  if (bar) bar.hidden = false;
  const copy = { en: "Back to landing", id: "Kembali ke beranda", nl: "Terug naar start", fr: "Retour à l’accueil" };
  function localize() {
    const caption = link.querySelector("[data-return-caption]") || link.lastElementChild;
    if (caption) caption.textContent = copy[document.documentElement.lang] || copy.en;
  }
  localize();
  new MutationObserver(localize).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  const destination = location.pathname + location.search;
  link.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const nav = window.navigation;
    if (nav) {
      const previous = nav.entries().slice(0, nav.currentEntry.index).reverse();
      const entry = previous.find(item => {
        if (!item.url) return false;
        const url = new URL(item.url);
        return url.origin === location.origin && url.pathname + url.search === sourcePath;
      });
      if (!entry) return;
      event.preventDefault();
      history.go(entry.index - nav.currentEntry.index);
    } else if (history.length > 1 && !location.hash && location.pathname + location.search === destination) {
      event.preventDefault();
      history.back();
    }
  });
})();
