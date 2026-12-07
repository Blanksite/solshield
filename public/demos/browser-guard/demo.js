(() => {
  const button = document.querySelector("#demo-request");
  const status = document.querySelector("#demo-status");
  const result = document.querySelector("#demo-result");
  const count = document.querySelector("#demo-count");
  let signerCalls = 0;
  const menu = document.querySelector(".language");
  const trigger = menu.querySelector("summary");
  const names = { en: "English", id: "Bahasa Indonesia", nl: "Nederlands", fr: "Français" };
  const phrases = {
    en: { install: "Add SolShield Browser Guard from the Chrome Web Store.", reject: "Reject Transaction", message: "SolShield Browser Guard demo. This is a test message.", lang: "Language", home: "Home", title: "Browser Guard Demo", intro: "See what happens when you reject a signing request before it reaches a wallet.", steps: "Try the signing review", reload: "Reload this page and click", request: "Request demo review", review: "In the SolShield review window, select", zero: "The mock wallet call counter stays at zero.", safe: "This page uses a mock wallet and a harmless message. It cannot sign a real transaction or spend SOL.", idle: "Waiting for your request.", calls: "Mock wallet calls", provider: "A Glow provider is already present. Open the demo in a separate Chrome profile with only Browser Guard enabled.", started: "Request started. Look for the SolShield review window.", received: "The mock wallet received this request. Reload to try again from zero.", rejected: "Request rejected before it reached the mock wallet.", failed: "Could not complete the demo review. Check that Browser Guard is enabled and reload." },
    id: { install: "Pasang SolShield Browser Guard dari Chrome Web Store.", reject: "Tolak transaksi", message: "Demo SolShield Browser Guard. Ini pesan uji.", lang: "Bahasa", home: "Beranda", title: "Demo Browser Guard", intro: "Lihat apa yang terjadi saat kamu menolak permintaan tanda tangan sebelum sampai ke dompet.", steps: "Coba periksa permintaan tanda tangan", reload: "Muat ulang halaman ini lalu klik", request: "Coba periksa permintaan", review: "Di jendela pemeriksaan SolShield, pilih", zero: "Jumlah panggilan ke dompet simulasi tetap nol.", safe: "Halaman ini menggunakan dompet simulasi dan pesan uji. Dompet tersebut tidak bisa menandatangani transaksi sungguhan atau membelanjakan SOL.", idle: "Menunggu permintaanmu.", calls: "Panggilan ke dompet simulasi", provider: "Glow sudah aktif. Buka demo di profil Chrome terpisah dan aktifkan hanya Browser Guard.", started: "Permintaan dimulai. Buka jendela pemeriksaan SolShield.", received: "Dompet simulasi menerima permintaan. Muat ulang untuk mencoba lagi dari nol.", rejected: "Permintaan ditolak sebelum sampai ke dompet simulasi.", failed: "Pemeriksaan belum selesai. Pastikan Browser Guard aktif lalu muat ulang halaman." },
    nl: { install: "Voeg SolShield Browser Guard toe via de Chrome Web Store.", reject: "Transactie weigeren", message: "SolShield Browser Guard-demo. Dit is een testbericht.", lang: "Taal", home: "Start", title: "Browser Guard-demo", intro: "Bekijk wat er gebeurt als je een ondertekeningsverzoek weigert voordat het je wallet bereikt.", steps: "Probeer een ondertekeningsverzoek te controleren", reload: "Vernieuw deze pagina en klik op", request: "Demoverzoek controleren", review: "Kies in het controlevenster van SolShield", zero: "De teller voor de testwallet blijft op nul staan.", safe: "Deze pagina gebruikt een testwallet en een onschuldig testbericht. De testwallet kan geen echte transactie ondertekenen of SOL uitgeven.", idle: "In afwachting van je verzoek.", calls: "Aanroepen van de testwallet", provider: "Glow is al actief. Open de demo in een apart Chrome-profiel waarin alleen Browser Guard is ingeschakeld.", started: "Verzoek gestart. Open het controlevenster van SolShield.", received: "De testwallet heeft dit verzoek ontvangen. Vernieuw de pagina om weer bij nul te beginnen.", rejected: "Het verzoek is geweigerd voordat het de testwallet bereikte.", failed: "Controle mislukt. Controleer of Browser Guard is ingeschakeld en vernieuw de pagina." },
    fr: { install: "Ajoutez SolShield Browser Guard depuis le Chrome Web Store.", reject: "Refuser la transaction", message: "Démo SolShield Browser Guard. Ceci est un message de test.", lang: "Langue", home: "Accueil", title: "Démo de Browser Guard", intro: "Découvrez ce qui se passe lorsque vous refusez une demande de signature avant qu’elle n’atteigne un portefeuille.", steps: "Essayer la vérification d’une demande de signature", reload: "Rechargez cette page et cliquez sur", request: "Tester la vérification", review: "Dans la fenêtre de vérification SolShield, choisissez", zero: "Le compteur d’appels au portefeuille de test reste à zéro.", safe: "Cette page utilise un portefeuille fictif et un message de test. Elle ne peut ni signer une transaction réelle ni dépenser de SOL.", idle: "En attente de votre demande.", calls: "Appels au portefeuille de test", provider: "Glow est déjà actif. Ouvrez la démo dans un profil Chrome distinct où seul Browser Guard est activé.", started: "Demande lancée. Ouvrez la fenêtre de vérification de SolShield.", received: "Le portefeuille fictif a reçu la demande. Rechargez la page pour remettre le compteur à zéro.", rejected: "La demande a été refusée avant d’atteindre le portefeuille de test.", failed: "La vérification a échoué. Vérifiez que Browser Guard est activé, puis rechargez la page." },
  };
  let lang = "en";
  let state = "idle";
  const key = "solshield_site_language";
  function renderStatus(next = state) {
    state = next;
    result.textContent = phrases[lang][state];
    count.textContent = phrases[lang].calls + ": " + signerCalls;
  }
  function render(code) {
    lang = Object.hasOwn(names, code) ? code : "en";
    document.documentElement.lang = lang;
    document.title = phrases[lang].title + " | SolShield";
    document.querySelector('meta[name="description"]').content = phrases[lang].intro;
    document.querySelectorAll("[data-text]").forEach(el => { el.textContent = phrases[lang][el.dataset.text]; });
    trigger.setAttribute("aria-label", phrases[lang].lang + " · " + names[lang]);
    trigger.querySelector("span").textContent = lang.toUpperCase();
    trigger.querySelector("use").setAttribute("href", "/language-flags.svg#" + lang);
    for (const item of menu.querySelectorAll("[data-lang]")) item.setAttribute("aria-pressed", String(item.dataset.lang === lang));
    renderStatus();
  }
  const list = menu.querySelector(".options");
  for (const [code, name] of Object.entries(names)) {
    const item = document.createElement("button");
    item.type = "button";
    item.dataset.lang = code;
    item.lang = code;
    const flag = trigger.querySelector(".flag").cloneNode(true);
    flag.querySelector("use").setAttribute("href", "/language-flags.svg#" + code);
    item.append(flag, name);
    item.addEventListener("click", () => {
      render(code);
      try { localStorage.setItem(key, code); } catch { /* Keep the current choice. */ }
      try { document.cookie = key + "=" + code + "; Path=/; SameSite=Lax; Max-Age=31536000" + (location.protocol === "https:" ? "; Secure" : ""); } catch {}
      menu.open = false;
      trigger.focus();
    });
    list.append(item);
  }
  function restore() {
    let code;
    try { code = document.cookie.split("; ").find(item => item.startsWith(key + "="))?.slice(key.length + 1); } catch {}
    if (!Object.hasOwn(names, code)) {
      try { code = localStorage.getItem(key); } catch {}
    }
    render(Object.hasOwn(names, code) ? code : lang);
  }
  restore();
  window.addEventListener("storage", event => { if (event.key === key || event.key === null) restore(); });
  window.addEventListener("focus", restore);
  window.addEventListener("pageshow", restore);
  document.addEventListener("pointerdown", event => { if (!menu.contains(event.target)) menu.open = false; });
  menu.addEventListener("keydown", event => { if (event.key === "Escape") { menu.open = false; trigger.focus(); } });

  if (window.glow) {
    renderStatus("provider");
    return;
  }


  window.glow = {
    isGlow: true,
    publicKey: { toBase58: () => "11111111111111111111111111111111" },
    async signMessage() {
      signerCalls += 1;
      renderStatus();
      return { signature: new Uint8Array(64) };
    },
  };

  button.disabled = false;
  button.addEventListener("click", async () => {
    const previous = signerCalls;
    button.disabled = true;
    status.classList.remove("rejected");
    renderStatus("started");
    try {
      await window.glow.signMessage(new TextEncoder().encode(phrases[lang].message));
      renderStatus("received");
    } catch (error) {
      const rejected = error?.code === 4001 && signerCalls === previous;
      status.classList.toggle("rejected", rejected);
      renderStatus(rejected ? "rejected" : "failed");
    } finally {
      button.disabled = false;
    }
  });
})();
