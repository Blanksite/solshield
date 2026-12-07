// Use the original landing entry when available so its tab, focus and scroll are restored.
for (const link of document.querySelectorAll("[data-landing-back]")) {
  const fallback = new URL(link.href);
  const source = document.referrer ? new URL(document.referrer) : null;
  if (source?.origin !== location.origin) continue;

  if (source.pathname !== "/") continue;

  link.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (window.navigation) {
      const entryIndex = navigation.currentEntry.index;
      const entries = navigation.entries();
      // A skip link or another section in this article can add same-document entries.
      for (let index = entryIndex - 1; index >= 0; index--) {
        const entry = entries[index];
        if (!entry?.url) break;
        const url = new URL(entry.url);
        if (url.origin !== location.origin) break;
        if (url.pathname === source.pathname && url.search === source.search) {
          event.preventDefault();
          history.go(index - entryIndex);
          return;
        }
        if (url.pathname !== location.pathname || url.search !== location.search) break;
      }
    } else if (history.length > 1 && !location.hash) {
      event.preventDefault();
      history.back();
    }
  });
}
