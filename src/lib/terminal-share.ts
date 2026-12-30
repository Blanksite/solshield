import { hideAddresses, type Line, type VerdictLevel } from "./terminal-text";
import type { CaseFacts } from "./terminal-case";
import type { CauseFacts } from "./terminal-cause";
import { verdictFor, type TerminalFacts } from "./wallet-terminal";

export interface ShareContent {
  level: VerdictLevel;
  /** What was checked. Never whose wallet it is. */
  subject: Line;
  /** A token's own address, because a name can be copied. */
  address: string | null;
  title: Line;
  points: Line[];
}

/** Results that tell nobody anything, or that nobody should pass on. */
const NOT_SHARED = new Set(["We couldn’t finish this check", "We couldn’t read this picture", "This picture shows a recovery phrase", "This transaction isn’t finished yet", "We lost the trail"]);

function subjectOf(facts: Exclude<TerminalFacts, CauseFacts | CaseFacts>): Line {
  if (facts.kind === "link") return ["{0}", facts.host];
  if (facts.kind === "image") return ["A screenshot"];
  if (facts.kind === "trail") return ["{0} on the move", `${facts.steps[0].amount} ${facts.steps[0].token}`];
  if (facts.kind === "transaction") return ["A transaction on {0}", facts.network];
  if (facts.kind === "wallet") return ["A wallet, address hidden"];
  const name = facts.name ?? facts.symbol;
  return name ? ["{0}", `${facts.symbol && facts.symbol !== name ? `${name} (${facts.symbol})` : name}, ${facts.network}`] : ["A token on {0}", facts.network];
}

const clean = ([text, ...values]: Line): Line => [text, ...values.map(value => typeof value === "string" ? hideAddresses(value) : value)];

/**
 * What goes on the picture. Null when this result isn't worth passing on.
 * A picture travels without the page around it, so a calm result always carries its own warning.
 */
export function shareContent(facts: TerminalFacts, tokenAddress: string | null = null): ShareContent | null {
  // How someone lost their money, and what they answered about it, is theirs alone.
  if (facts.kind === "cause" || facts.kind === "case") return null;
  const { level, title, points } = verdictFor(facts);
  if (level === "unused" || NOT_SHARED.has(title[0])) return null;
  // The name is already at the top, and the numbers say when it was and what it cost.
  const known = /^(The token calls itself|The page calls itself|The network fee was|This happened)/, useful = points.filter(([text]) => !known.test(text));
  // For a link, token or picture the last point says what to do, or what the check doesn't prove.
  const chosen = facts.kind === "wallet" || facts.kind === "transaction" || useful.length < 3 ? useful.slice(0, 2) : [useful[0], useful[useful.length - 1]];
  return { level, subject: clean(subjectOf(facts)), address: facts.kind === "token" ? tokenAddress : null, title: clean(title), points: chosen.map(clean) };
}
