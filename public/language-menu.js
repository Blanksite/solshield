(() => {
  if (customElements.get("solshield-language-menu")) return;
  const assets = new URL(".", document.currentScript.src);
  const names = { en: "English", id: "Bahasa Indonesia", nl: "Nederlands", fr: "Français" };
  const labels = { en: "Language", id: "Bahasa", nl: "Taal", fr: "Langue" };
  const codes = Object.keys(names);
  const flag = '<svg class="flag" aria-hidden="true" viewBox="0 0 24 16"><use></use></svg>';
  const template = document.createElement("template");
  template.innerHTML = `
    <button type="button" class="trigger" aria-haspopup="menu" aria-controls="choices" aria-expanded="false">
      ${flag}<span class="code"></span><svg class="arrow" aria-hidden="true" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>
    </button>
    <div id="choices" role="menu" hidden>
      ${codes.map(code => `<button type="button" role="menuitemradio" data-code="${code}" tabindex="-1">
        ${flag}<span lang="${code}">${names[code]}</span><span class="tick" aria-hidden="true">✓</span>
      </button>`).join("")}
    </div>`;

  customElements.define("solshield-language-menu", class extends HTMLElement {
    static get observedAttributes() { return ["value", "flag-src"]; }
    constructor() {
      super();
      const root = this.attachShadow({ mode: "open" });
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = new URL("language-menu.css", assets).href;
      root.append(css, template.content.cloneNode(true));
      this.trigger = root.querySelector(".trigger");
      this.menu = root.querySelector("[role=menu]");
      this.options = [...this.menu.querySelectorAll("button")];
      this.outside = event => { if (!event.composedPath().includes(this)) this.close(); };
      this.trigger.addEventListener("click", () => this.menu.hidden ? this.open() : this.close());
      this.menu.addEventListener("click", event => {
        const option = event.target.closest("[data-code]");
        if (!option) return;
        const code = option.dataset.code;
        this.setAttribute("value", code);
        this.close(true);
        this.dispatchEvent(new CustomEvent("languagepick", { detail: code, bubbles: true, composed: true }));
      });
      root.addEventListener("keydown", event => {
        const index = this.options.indexOf(root.activeElement);
        if (event.key === "Escape" && !this.menu.hidden) {
          event.preventDefault(); event.stopPropagation(); this.close(true); return;
        }
        if (index < 0) {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); this.open(); }
          return;
        }
        let target;
        if (event.key === "ArrowUp") target = (index + codes.length - 1) % codes.length;
        if (event.key === "ArrowDown") target = (index + 1) % codes.length;
        if (event.key === "Home") target = 0;
        if (event.key === "End") target = codes.length - 1;
        if (event.key.length === 1) target = codes.findIndex(code => names[code][0].toLowerCase() === event.key.toLowerCase());
        if (target >= 0) { event.preventDefault(); this.options[target].focus(); }
      });
      root.addEventListener("focusout", event => {
        if (!root.contains(event.relatedTarget)) this.close();
      });
    }
    connectedCallback() { this.refresh(); }
    disconnectedCallback() { this.close(); }
    attributeChangedCallback() { this.refresh(); }
    refresh() {
      const raw = this.getAttribute("value");
      const current = Object.hasOwn(names, raw) ? raw : "en";
      const src = this.getAttribute("flag-src") || new URL("language-flags.svg", assets).href;
      this.trigger.setAttribute("aria-label", labels[current] + " · " + names[current]);
      this.trigger.querySelector("use").setAttribute("href", src + "#" + current);
      this.trigger.querySelector(".code").textContent = current.toUpperCase();
      this.menu.setAttribute("aria-label", labels[current]);
      for (const option of this.options) {
        option.querySelector("use").setAttribute("href", src + "#" + option.dataset.code);
        option.setAttribute("aria-checked", String(option.dataset.code === current));
      }
    }
    open() {
      this.menu.hidden = false;
      this.menu.style.left = this.getBoundingClientRect().right < this.menu.offsetWidth + 8 ? "0" : "";
      this.trigger.setAttribute("aria-expanded", "true");
      this.menu.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
      document.addEventListener("pointerdown", this.outside, true);
    }
    close(restoreFocus = false) {
      if (restoreFocus) this.trigger.focus({ preventScroll: true });
      this.trigger.setAttribute("aria-expanded", "false");
      this.menu.hidden = true;
      document.removeEventListener("pointerdown", this.outside, true);
    }
  });
})();
