(() => {
  const button = document.querySelector("#demo-request");
  const status = document.querySelector("#demo-status");
  const result = document.querySelector("#demo-result");
  const count = document.querySelector("#demo-count");
  let signerCalls = 0;

  if (window.glow) {
    result.textContent = "A Glow provider is already present. Open the demo in a separate Chrome profile with only Browser Guard enabled.";
    return;
  }

  const message = new TextEncoder().encode("SolShield Browser Guard demo. This is a test message.");
  window.glow = {
    isGlow: true,
    publicKey: { toBase58: () => "11111111111111111111111111111111" },
    async signMessage() {
      signerCalls += 1;
      count.textContent = "Mock wallet calls: " + signerCalls;
      return { signature: new Uint8Array(64) };
    },
  };

  button.disabled = false;
  button.addEventListener("click", async () => {
    const previous = signerCalls;
    button.disabled = true;
    status.classList.remove("rejected");
    result.textContent = "Request started. Look for the SolShield review window.";
    try {
      await window.glow.signMessage(message);
      result.textContent = "The mock wallet received this request. Reload to try again from zero.";
    } catch (error) {
      const rejected = error?.code === 4001 && signerCalls === previous;
      status.classList.toggle("rejected", rejected);
      result.textContent = rejected
        ? "Request rejected before it reached the mock wallet."
        : "Could not complete the demo review. Check that Browser Guard is enabled and reload.";
    } finally {
      button.disabled = false;
    }
  });
})();
