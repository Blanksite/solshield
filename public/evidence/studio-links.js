// Bookmarked Studio tools used to share the homepage URL.
function openStudioAnchor(){
  if (/^#(?:security-tab-(?:payload|token|intent|vault|blinks)|security-workspace|technical-side|browser-guard(?:-heading)?|intent-copilot|policy-vault|blinks-studio|tx-audit-(?:payload|signer)|security-suite-heading)$/.test(location.hash)) {
    location.replace("/studio" + location.search + location.hash);
  }
}
openStudioAnchor();
window.addEventListener("hashchange", openStudioAnchor);
