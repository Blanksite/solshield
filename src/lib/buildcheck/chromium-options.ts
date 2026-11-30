export function chromiumEnvironment(): Record<string, string | undefined> {
  const allowed = new Set([
    "PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "WINDIR", "SYSTEMDRIVE",
    "LOCALAPPDATA", "APPDATA", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL",
    "DISPLAY", "XDG_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_CACHE_HOME",
  ]);
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase()))
  );
}

export function chromiumConnectionOptions(endpoint: string) {
  const url = new URL(endpoint);
  if (url.protocol !== "wss:" &&
      !(url.protocol === "ws:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) {
    throw new Error("Use TLS for non-loopback Chromium connections.");
  }
  if (url.username || url.password || url.search) {
    throw new Error("Configure Chromium credentials in BUILDCHECK_BROWSER_AUTH_TOKEN.");
  }
  const token = process.env.BUILDCHECK_BROWSER_AUTH_TOKEN?.trim();
  return {
    browserWSEndpoint: url.toString(),
    protocolTimeout: 12_000,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  };
}
