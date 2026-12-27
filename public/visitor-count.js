/* Counts visits without cookies. What a visitor checks never leaves this page:
   wallet addresses, coins, report numbers and search terms are cut from the address first. */
(function () {
  "use strict";
  var OWN = "solshield_own_visit";

  function isPrivateMode() {
    return navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1";
  }

  /** Keeps plain page names such as /buildcheck/feed and replaces everything that could identify a check. */
  function plainAddress(address) {
    var url = new URL(address, location.origin);
    var path = url.pathname.split("/").map(function (part) {
      return part === "" || /^[a-z][a-z-]{0,30}$/.test(part) ? part : "id";
    });
    // The words after a report number repeat its result.
    var id = path.indexOf("id");
    if (id >= 0) path = path.slice(0, id + 1);
    var campaign = ["utm_source", "utm_medium", "utm_campaign"].filter(function (name) {
      return /^[\w-]{1,40}$/.test(url.searchParams.get(name) || "");
    }).map(function (name) { return name + "=" + url.searchParams.get(name); });
    return url.origin + path.join("/") + (campaign.length ? "?" + campaign.join("&") : "");
  }

  if (typeof module === "object" && module.exports) {
    module.exports = { plainAddress: plainAddress };
    return;
  }

  try {
    // Open sol-shield.xyz/#not-a-visitor once on a device to leave it out of the count.
    if (location.hash === "#not-a-visitor") localStorage.setItem(OWN, "1");
    if (localStorage.getItem(OWN)) return;
  } catch (error) { /* Storage can be switched off. The visit still counts. */ }
  if (location.hostname !== "sol-shield.xyz" || isPrivateMode()) return;

  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.va("beforeSend", function (event) {
    return Object.assign({}, event, { url: plainAddress(event.url) });
  });
  var script = document.createElement("script");
  script.src = "/_vercel/insights/script.js";
  script.defer = true;
  document.head.appendChild(script);
})();
