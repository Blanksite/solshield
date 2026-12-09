// Older homepage bookmarks still open their corresponding tools.
(() => {
  const tools = new Map([
    ["#security-tab-payload", ["/tx-firewall", ""]],
    ["#security-tab-token", ["/token-audit", ""]],
    ["#security-tab-intent", ["/tx-firewall", "#security-tab-intent"]],
    ["#security-tab-vault", ["/vault", ""]],
    ["#security-tab-blinks", ["/vault", "#security-tab-blinks"]],
    ["#security-workspace", ["/tx-firewall", "#security-workspace"]],
    ["#technical-side", ["/tx-firewall", "#technical-side"]],
    ["#security-suite-heading", ["/tx-firewall", ""]],
    ["#browser-guard", ["/browser-guard", ""]],
    ["#browser-guard-heading", ["/browser-guard", ""]],
    ["#intent-copilot", ["/tx-firewall", "#security-tab-intent"]],
    ["#policy-vault", ["/vault", ""]],
    ["#blinks-studio", ["/vault", "#security-tab-blinks"]],
    ["#tx-audit-payload", ["/tx-firewall", "#tx-audit-payload"]],
    ["#tx-audit-signer", ["/tx-firewall", "#tx-audit-signer"]],
  ]);

  function openBookmarkedTool() {
    const target = tools.get(location.hash);
    if (target) {
      const [path, hash] = target;
      location.replace(path + location.search + hash);
    }
  }

  openBookmarkedTool();
  window.addEventListener("hashchange", openBookmarkedTool);
})();
