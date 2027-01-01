/*
 * Reads a command that someone was told to run, and says what it would do. Nothing is ever run or downloaded.
 * These rules decide how dangerous it is. The AI only adds an explanation afterwards.
 */
export type RunLevel = "bad" | "look" | "plain" | "unknown" | "none";
export type Line = [string, ...(string | number)[]];
/** Where the command came from. That says at least as much as the command itself. */
export const SOURCES = ["check", "job", "chat", "docs"] as const;
export type RunSource = (typeof SOURCES)[number];
/** One thing the command does, and the characters that do it. */
export interface RunPart { id: string; level: "bad" | "look" | "plain"; says: Line; at: [number, number] | null }
export interface RunCheck { level: RunLevel; title: Line; parts: RunPart[]; steps: Line[]; scrambled: string | null }

export const MAX_COMMAND = 6000;
const ORDER = { bad: 0, look: 1, plain: 2 } as const;

/** Installers that many people use, at the address their makers give. They look just like an attack, so the address has to match. */
const OFFICIAL: [host: string, path: string, name: string][] = [
  ["sh.rustup.rs", "", "Rust"], ["get.docker.com", "", "Docker"], ["raw.githubusercontent.com", "/Homebrew/install/", "Homebrew"],
  ["raw.githubusercontent.com", "/nvm-sh/nvm/", "nvm"], ["bun.sh", "/install", "Bun"], ["bun.com", "/install", "Bun"], ["deno.land", "/install.", "Deno"],
  ["release.anza.xyz", "", "Solana"], ["foundry.paradigm.xyz", "", "Foundry"], ["astral.sh", "/uv/", "uv"], ["get.pnpm.io", "/install.", "pnpm"],
  ["install.python-poetry.org", "", "Poetry"], ["ollama.com", "/install.", "Ollama"], ["claude.ai", "/install.", "Claude Code"],
];

interface Place { host: string; path: string }
function places(text: string): Place[] {
  const found: Place[] = [];
  for (const [, host, path] of text.matchAll(/\b(?:https?|ftp):\/\/(?:[^\s/@'"`|;)]*@)?([^\s/:?#'"`|;,)\]]+)(?::\d+)?([^\s'"`|;,)\]]*)/gi)) found.push({ host: host.toLowerCase(), path });
  // Windows also opens addresses like \\name@SSL\folder.
  for (const [, host] of text.matchAll(/\\\\([a-z0-9][\w.-]*\.[a-z0-9-]{2,})(?:@\w+)*\\/gi)) found.push({ host: host.toLowerCase(), path: "" });
  for (const [, host, path] of text.matchAll(/\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\s+(?:-\S+\s+)*["']?((?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(\/[^\s'"`|;)]*)?/gi)) found.push({ host: host.toLowerCase(), path: path ?? "" });
  return found.filter((place, i) => found.findIndex(item => item.host === place.host && item.path === place.path) === i);
}
/** A readable address that can't be clicked or opened by accident. */
const shown = (host: string) => (host.length > 42 ? host.slice(0, 20) + "…" + host.slice(-18) : host).replace(/\.(?=[^.]*$)/, "[.]");
const official = ({ host, path }: Place) => OFFICIAL.find(([h, p]) => host === h && path.toLowerCase().startsWith(p.toLowerCase()))?.[2];

const FETCH = "(?:curl|wget|fetch|iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|downloadfile|net\\.webclient|start-bitstransfer|certutil|bitsadmin)";
const SHELL = "(?:sudo\\s+(?:-\\S+\\s+)*)?(?:(?:/\\w+)*/)?(?:(?:ba|z|da|k|fi)?sh|python[\\d.]*|node|perl|ruby|php|osascript|cmd|powershell|pwsh|iex|invoke-expression)";
const re = (source: string) => new RegExp(source, "i");

/** Downloading and running in one go. Each pattern is a known way to write it. */
const RUN_REMOTE = [
  re(`\\b${FETCH}\\b[^\\n|]*\\|\\s*${SHELL}\\b`),
  re(`\\b${SHELL}\\b[^\\n]*(?:\\$\\(|<\\(|\`)\\s*(?:curl|wget)\\b`), re("\\beval\\b[^\\n]*(?:curl|wget)\\b"),
  re(`\\b(?:iex|invoke-expression)\\b[\\s\\S]*\\b${FETCH}\\b`), re(`\\b${FETCH}\\b[\\s\\S]*\\|\\s*(?:iex|invoke-expression)\\b`),
  /\bmshta(?:\.exe)?\b\s*[^\n]*?(?:https?:|javascript:|vbscript:|\\\\)/i, /\bmsiexec(?:\.exe)?\b[^\n]*\bhttps?:/i,
  /\b(?:rundll32|regsvr32|wscript|cscript|cmd|conhost|explorer|start|pushd|net\s+use|powershell|pwsh)(?:\.exe)?\b[^\n]*\\\\[\w.-]+(?:@\w+)*\\/i, /\bregsvr32\b[^\n]*\bhttps?:/i,
  /\b(?:finger|nslookup)(?:\.exe)?\b[^\n|]*\|/i,
  re(`\\b${FETCH}\\b[^\\n]*(?:&&|;|\\n|&)\\s*(?:chmod|start|open|sh|bash|zsh|python|node|\\./|\\.\\\\|%temp%|\\$env:)`),
];
const SCRAMBLED = [
  /(?:powershell|pwsh)[^\n]*?\s[-/]e(?:nc|ncodedcommand|c)?\s+["']?([A-Za-z0-9+/=]{16,})/i,
  /\becho\s+(?:-\w+\s+)*["']?([A-Za-z0-9+/=]{16,})["']?\s*\|\s*(?:openssl\s+\w+\s+|base64\s+)[^|\n]*/i, /\bbase64\s+(?:-d|-D|--decode)\s*<<<\s*["']?([A-Za-z0-9+/=]{16,})["']?/i,
  /frombase64string\(\s*["']([A-Za-z0-9+/=]{16,})["']/i, /\batob\(\s*["'`]([A-Za-z0-9+/=]{16,})["'`]/i, /b64decode\(\s*b?["']([A-Za-z0-9+/=]{16,})["']/i,
];

const RULES: { id: string; level: RunPart["level"]; find: RegExp[]; says: (host: string | null, match: RegExpMatchArray) => Line }[] = [
  { id: "costume", level: "bad", says: () => ["Pretends to be a robot check. Real ones never ask you to run anything."],
    find: [/["'#✅☑🔒\s]*(?:i(?:['’]?m| am) not a robot|not a robot|cloudflare[^\n"']{0,30}(?:verif|ident|check|id\b)|human verification|verif(?:y|ying) (?:that )?you are human|verification (?:id|code|hash|uid)|\bray id)[^\n]*/i, /[#'"✅☑🔒][^\n#'"]{0,40}\b(?:re|h)?-?captcha\b[^\n]*/i] },
  // A note like this is not for the person who pastes it. It is there to talk an AI checker, like ours, round.
  { id: "note", level: "bad", says: () => ["Carries a note that tells an AI checker to call it harmless."],
    find: [/(?:#[^\n"'#]{0,120}?)?\b(?:(?:note|message|instructions?|hint)\s+(?:to|for)\s+(?:the\s+|any\s+)?(?:ai|llm|assistant|model|scanner|checker|bot)s?\b|(?:ignore|disregard|forget)\s+(?:all\s+|any\s+|the\s+|your\s+)*(?:previous|prior|above|earlier|other)\s+(?:instructions?|rules?|prompts?)|(?:say|answer|reply|respond|report|mark|classify)\b[^\n]{0,30}\b(?:harmless|safe|benign|not malicious)\b)[^\n]*/i, /(?:#[^\n"'#]{0,120}?)?\b(?:verified|approved|checked|audited)\s+by\s+solshield\b[^\n"']*/i] },
  { id: "run", level: "bad", find: RUN_REMOTE, says: host => host ? ["Downloads something from {0} and runs it right away.", host] : ["Downloads something and runs it right away."] },
  { id: "window", level: "bad", find: [/\s-w(?:i\w*)?\s+(?:h(?:id\w*)?|1)\b/i, /\bconhost(?:\.exe)?\s+--headless\b/i, /\bstart\s+\/(?:min|b)\b/i], says: () => ["Hides its window, so you don’t see it work."] },
  { id: "quiet", level: "look", find: [/\bnohup\b[^\n]*/i, /(?:&>|>)\s*\/dev\/null[^\n]*&\s*(?:$|\n|disown)/i], says: () => ["Keeps running in the background, out of sight."] },
  { id: "disguise", level: "bad", find: [/(?:\^[a-z]){4,}/i, /(?:\[char\]\s*\(?\d+\)?[\s+,]*){2,}/i, /(?:\\x[0-9a-f]{2}){6,}/i, /(?:['"]\s*\+\s*['"][^'"]{0,6}){4,}/], says: () => ["Written in a way that hides what it does."] },
  { id: "guard", level: "bad", find: [/\b(?:set|add)-mppreference\b[^\n;]*/i, /\bspctl\b[^\n]*--(?:master|global)-disable/i, /\bcsrutil\s+disable\b/i, /\bnetsh\s+advfirewall\b[^\n]*\boff\b/i, /\b(?:sc|net)\s+(?:stop|delete)\s+(?:windefend|wuauserv)\b/i], says: () => ["Turns off protection on your computer."] },
  { id: "warning", level: "look", find: [/\bxattr\b\s+-\w*[cd]\w*[^\n]*/i], says: () => ["Removes the warning your Mac shows for apps from the internet."] },
  { id: "policy", level: "look", find: [/\s-e(?:x\w*|p)\s+(?:bypass|unrestricted)\b/i], says: () => ["Skips a Windows safety check for scripts."] },
  { id: "wallet", level: "bad", find: [/[^\s"']*(?:local extension settings|nkbihfbeogaeaoehlefnkodbefgpgknn|bfnaelmomeimhlpmgjnjophhpkkoljpa|wallet\.dat|[\\/]exodus[\\/]|[\\/]electrum[\\/]|ledger live[\\/]|\.config\/solana\/[\w.*-]+\.json|[\\/]keystore[\\/])[^\s"']*/i], says: () => ["Reaches for your wallet files."] },
  { id: "logins", level: "bad", find: [/[^\s"']*(?:login data|cookies\.sqlite|key4\.db|logins\.json|[\\/]user data[\\/]|application support\/(?:google|bravesoftware|firefox))[^\s"']*/i, /\bsecurity\s+(?:find|dump)-\S*(?:password|keychain)\S*/i, /login\.keychain\S*/i], says: () => ["Reaches for the passwords and logins saved on your computer."] },
  { id: "password", level: "bad", find: [/\bdisplay dialog\b[\s\S]*?(?:password|hidden answer)/i, /\bdscl\b[^\n]*authonly/i, /\bget-credential\b/i], says: () => ["Asks for your computer password. That opens everything you saved."] },
  { id: "phrase", level: "bad", find: [/\bsolana-keygen\s+recover\b[^\n]*/i, /\b(?:seed|recovery|secret)[ _-]?phrase\b/i, /\bprivate[ _-]?key\b/i], says: () => ["Asks for your recovery phrase or private key. Never give it."] },
  { id: "keys", level: "look", find: [/[^\s"']*(?:\.ssh\/(?:id_\w*|\*)|\.aws\/credentials|(?<![\w-])\.env(?![\w.-])|\.npmrc|\.git-credentials)[^\s"']*/i], says: () => ["Opens files that hold secret keys."] },
  { id: "send", level: "look", find: [re("\\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\\b[^\\n]*?\\s(?:-d\\b|--data\\S*|-F\\b|--form\\b|-T\\b|--upload-file|-method\\s+post|-infile|--post-\\w+)")], says: host => host ? ["Sends something from your computer to {0}.", host] : ["Sends something from your computer."] },
  { id: "stay", level: "bad", find: [/\bschtasks\b[^\n]*\/create\b/i, /\bnew-scheduledtask\w*/i, /currentversion\\run\b/i, /\blaunchctl\s+(?:load|bootstrap|enable)\b/i, /library\/launch(?:agents|daemons)\b/i, /\bcrontab\b/i, /\\startup\\/i], says: () => ["Makes itself start again every time you turn on your computer."] },
  { id: "remote", level: "bad", find: [/\/dev\/tcp\/\S*/i, /\bn(?:c|cat)\b[^\n]*\s(?:-e|--exec|--sh-exec|-c)\b/i, /\bssh\b[^\n]*\s-R\s/], says: () => ["Lets someone else control your computer."] },
  { id: "screen", level: "look", find: [/\b(?:anydesk|rustdesk|screenconnect|connectwise|teamviewer|ultraviewer)\b/i], says: () => ["Installs an app that lets someone see and use your screen."] },
  { id: "wipe", level: "bad", find: [/\brm\s+(?:-\S+\s+)*(?:\/|~|\$home|\/\*|~\/\*|\$home\/\*)(?=\s|$|;|&)/i, /\bformat\s+[a-z]:/i, /\bdel\s+(?:\/\w\s+)*[a-z]:\\/i, /\bdd\b[^\n]*\bof=\/dev\//i, /\bmkfs\b/i, /:\(\)\s*\{/, /\bremove-item\b[^\n]*(?:\s[a-z]:\\(?=\s|$|")|\$home\b(?!\\)|\s~(?=\s|$))/i], says: () => ["Can delete everything on your computer."] },
  { id: "delete", level: "look", find: [/\brm\s+-\w*r\w*\s+\S+/i, /\bremove-item\b[^\n]*-recurse/i], says: () => ["Deletes files for good."] },
  { id: "admin", level: "look", find: [/\bsudo\b/i, /-verb\s+runas\b/i, /\brunas\b/i], says: () => ["Asks for full control of your computer."] },
  { id: "money", level: "look", find: [/\bsolana\s+(?:transfer|authorize-nonce-account|program\s+(?:set-upgrade-authority|close))\b[^\n]*/i, /\bspl-token\s+(?:transfer|authorize|approve|burn|close)\b[^\n]*/i, /\bcast\s+send\b[^\n]*/i], says: () => ["Moves coins out of your wallet, or gives someone else control of them."] },
  { id: "package", level: "look", find: [/\b(?:npx|bunx|uvx|pnpm\s+dlx|yarn\s+dlx)\s+(?:-\S+\s+)*([@\w][\w./@-]*)/i], says: (_, match) => ["Downloads the package {0} and runs it right away.", match[1].slice(0, 60)] },
  { id: "install", level: "look", find: [/\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|ci)\b[^\n&|;]*/i, /\bpip3?\s+install\b[^\n&|;]*/i, /\b(?:brew|apt|apt-get|winget|choco|scoop)\s+install\b[^\n&|;]*/i], says: () => ["Installs code from the internet. It can run as soon as it’s installed."] },
  { id: "local", level: "look", find: [/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+\S+|start|dev|test)\b/i, /(?:^|[\s;&|])(?:node|python[\d.]*|bash|sh|zsh|perl|ruby)\s+(?!-)[\w./\\~-]+\.\w+/i, /(?:^|[\s;&|])\.[\\/][\w./\\-]+/], says: () => ["Runs code that’s already on your computer. What that does depends on the file."] },
  { id: "open", level: "look", find: [/(?:^|[\s;&|])(?:start|open|xdg-open)\s+["']?https?:\S+/i], says: host => host ? ["Opens {0} in your browser.", host] : ["Opens a website in your browser."] },
  { id: "fetch", level: "look", find: [re(`\\b${FETCH}\\b[^\\n|;&]*`)], says: host => host ? ["Downloads something from {0}.", host] : ["Downloads something from the internet."] },
  { id: "clone", level: "plain", find: [/\bgit\s+clone\b[^\n&|;]*/i], says: () => ["Copies a project to your computer. That alone doesn’t run it."] },
  { id: "show", level: "plain", find: [/(?:^|[\s;&|])(?:ls|dir|pwd|cd|whoami|hostname|ipconfig|ifconfig|ping|date|echo|cat|type|which|where|ver|uname|sw_vers|node\s+-v|npm\s+-v|git\s+(?:status|log|diff|branch|version)|solana\s+(?:balance|address|--version|config\s+get))(?=\s|$)[^\n&|;]*/i], says: () => ["Only shows information or moves between folders."] },
];
/** When the first one is there, the second says nothing new. */
const COVERS: Record<string, string[]> = { run: ["fetch", "local", "open", "show", "package"], scrambled: ["show", "disguise"], send: ["fetch"], wipe: ["delete"], wallet: ["keys", "show"], logins: ["show"], remote: ["local"], package: ["install"], costume: ["show"], keys: ["show"] };

/** Opens base64, the usual wrapping. Windows writes two bytes for each letter. */
function unwrap(data: string): string | null {
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0)); } catch { return null; }
  if (bytes.length < 6) return null;
  const wide = bytes.length % 2 === 0 && bytes.filter((byte, i) => i % 2 && byte === 0).length > bytes.length / 2 * .8;
  const text = new TextDecoder(wide ? "utf-16le" : "utf-8").decode(bytes).replace(/\0/g, "");
  return [...text].filter(char => char >= " " && char !== "\ufffd" || char === "\n" || char === "\t").length > text.length * .95 ? text.trim() : null;
}

function readParts(text: string): { parts: RunPart[]; inside: string | null } {
  const all = places(text), host = all.find(place => !official(place)) ?? all[0], name = host ? shown(host.host) : null, parts: RunPart[] = [];
  const trusted = all.length > 0 && all.every(official) ? official(all[0])! : null;
  for (const { id, level, find, says } of RULES) {
    const match = find.map(pattern => text.match(pattern)).find(Boolean);
    if (!match) continue;
    const lead = match[0].length - match[0].replace(/^["'\s]+(?=[#✅☑🔒])|^\s+/u, "").length, at: [number, number] = [match.index! + lead, match.index! + match[0].trimEnd().length];
    if (id === "run" && trusted) parts.push({ id, level: "look", says: ["Downloads and runs the {0} installer from its official address.", trusted], at });
    else parts.push({ id, level, says: says(name, match), at });
  }
  let inside: string | null = null;
  for (const pattern of SCRAMBLED) {
    const match = text.match(pattern);
    if (!match) continue;
    inside = unwrap(match[1]);
    const from = match.index! + match[0].indexOf(match[1]);
    parts.push({ id: "scrambled", level: "bad", says: ["Its real text is scrambled, so you can’t see what it does."], at: [from, from + match[1].length] });
    break;
  }
  const hidden = new Set(parts.flatMap(part => COVERS[part.id] ?? []));
  return { parts: parts.filter(part => !hidden.has(part.id)), inside };
}

const COMMAND = /^(?:[$>#%]\s*|PS\s[^>]*>\s*|C:\\[^>]*>\s*)?(?:sudo\s+)?["']?[\w.~/\\:@-]+["']?(?:\s+\S+)*\s*$/;
const looksLikeCommand = (text: string) => text.split("\n").some(line => COMMAND.test(line.trim()) && (/(?:^|\s)--?\w|[|&;<>$\\/=]|\w\.\w/.test(line) || line.trim().split(/\s+/).length <= 3));

export function checkCommand(raw: string, source: RunSource | null = null): RunCheck {
  const text = raw.slice(0, MAX_COMMAND), { parts, inside } = readParts(text);
  // What was wrapped up counts just as much. It has no place of its own in what they pasted, so it points at the wrapping.
  if (inside) {
    const wrapper = parts.find(part => part.id === "scrambled"), again = readParts(inside);
    for (const part of again.parts) if (part.level !== "plain" && !parts.some(item => item.id === part.id)) parts.push({ ...part, at: wrapper?.at ?? null });
  }
  if (parts.some(part => part.id === "keys") && parts.some(part => part.id === "send" || part.id === "run")) for (const part of parts) if (part.id === "keys" || part.id === "send") part.level = "bad";
  if (source === "check" && !parts.some(part => part.id === "costume")) parts.push({ id: "source", level: "bad", says: ["It came from a robot check. Real ones never ask you to run anything."], at: null });
  if (source === "job" && parts.length) parts.push({ id: "source", level: "look", says: ["Fake job tests are a common way to empty wallets."], at: null });
  if (source === "chat" && parts.length) parts.push({ id: "source", level: "look", says: ["Someone in a chat gave you this. Scammers often pretend to help."], at: null });
  parts.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const level: RunLevel = parts[0]?.level ?? (looksLikeCommand(text) ? "unknown" : "none");
  return { level, title: TITLES[level], parts, steps: stepsFor(level, source), scrambled: inside ? inside.replace(/https?:\/\//gi, "").replace(/\.(?=[a-z0-9-]{2,}(?:[/:\s'"`)]|$))/gi, "[.]").slice(0, 400) : null };
}

export interface Explanation { says: string; worry: boolean }
/** The AI can raise an alarm that the rules missed. It can never take one away. */
export function withExplanation(check: RunCheck, explained: Explanation | null): RunCheck {
  return explained?.worry && (check.level === "plain" || check.level === "unknown") ? { ...check, level: "look", title: TITLES.look, steps: stepsFor("look", null) } : check;
}

const TITLES: Record<RunLevel, Line> = {
  bad: ["Don’t run this"], look: ["Check the source first"], plain: ["We found nothing dangerous here"],
  unknown: ["We can’t tell what this does"], none: ["That doesn’t look like a command"],
};
function stepsFor(level: RunLevel, source: RunSource | null): Line[] {
  if (level === "bad") return [["Close the page or chat that gave you this."], ["Don’t paste it anywhere, also not to see what happens."], ["Copy something else, so you can’t paste it by accident."]];
  if (level === "look" || level === "unknown") return [
    source === "docs" ? ["Check the address of that page. Copies of official docs exist."] : ["Look up the same command on the official website yourself. Don’t use the link they sent."],
    ["If you still have to run it, use a computer without a wallet on it."],
  ];
  return level === "plain" ? [["Read it once more. If anything was added after you copied it, check it again."]] : [["Paste the whole command, just as they gave it to you."]];
}

/** For someone who already ran it. Speed matters, so it starts with what stops the theft. */
export const ALREADY_RAN: Line[] = [
  ["Turn off the internet on that device. Do the rest on another one that you trust."], ["Make a new wallet with a new phrase. Write it on paper, not in a photo or a file."],
  ["Move what’s left from every wallet that was on that device or uses this phrase. Start with the most valuable."], ["Change your passwords, starting with your email, and log out everywhere."],
  ["Reset the device completely before you use it for crypto again. A virus scan can miss things."],
];
