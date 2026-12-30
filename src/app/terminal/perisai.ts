import { addItem, caseForServer, choices, closeCase, guessAbout, hear, newCase, ruleChoice, type AskFor, type Case, type Check, type Choice, type DoneCheck } from "@/lib/terminal-agent";
import type { About, CaseFacts } from "@/lib/terminal-case";
import { NO_ANSWERS, nextQuestion, QUESTIONS, type CauseEvidence, type CauseFacts, type CauseQuestion } from "@/lib/terminal-cause";
import type { TrailFacts, TrailProof, TrailStep } from "@/lib/terminal-trail";
import type { TxFacts } from "@/lib/terminal-transaction";
import type { Loss } from "@/lib/recent-losses";
import type { SiteLanguage } from "@/lib/site-language";
import { findPasted, isSolanaPrivateKey, looksLikeSecret, verdictFor, type Line, type LinkFacts, type NetworkToCheck, type TerminalFacts, type WalletFacts } from "@/lib/wallet-terminal";
import { loadAddress, post, trailEvents, type StepState } from "./checks";

/** What the screen can do for Perisai. */
export interface Desk {
  signal: AbortSignal; lang: SiteLanguage; networks: NetworkToCheck[];
  /** Shows a check that starts. Call the result to show how it ended. */
  job: (label: Line) => (state: StepState, finding: Line) => void;
  say: (text: string) => void;
  /** Null when the person can't give it. */
  need: (what: AskFor, words: string) => Promise<string | null>;
  pick: (losses: Loss[]) => Promise<Loss | null>;
  question: (question: CauseQuestion) => Promise<string[]>;
}
export type Outcome = { type: "question" | "other" | "secret" }
  | { type: "case"; facts: CaseFacts; trail: { facts: TrailFacts; proofs: TrailProof[] } | null; wallet: { address: string; facts: WalletFacts } | null };

const LABELS: Record<Check, Line> = {
  payments: ["Looking through your latest payments"], cause: ["Finding out how they got in"], trail: ["Following the money"],
  wallet: ["Checking what can still be taken"], link: ["Opening the link for you"], payment: ["Reading that payment"],
};
const MARK: Record<string, StepState> = { danger: "warn", look: "warn", unfinished: "fail" };

/** Nothing may be sent anywhere when someone pastes a key by mistake. */
export async function hasSecret(text: string): Promise<boolean> {
  if (looksLikeSecret(text)) return true;
  for (const { kind, value } of findPasted(text)) if (kind === "payment" && !value.startsWith("0x") && await isSolanaPrivateKey(value).catch(() => true)) return true;
  return false;
}

/** When it happened, from now. */
export function lossLine({ amount, token, time }: Loss, now = Date.now()): Line {
  const minutes = Math.max(0, Math.round((now / 1000 - time) / 60)), money = `${amount} ${token}`;
  return minutes < 60 ? ["{0} left in the last hour", money] : minutes < 2880 ? ["{0} left {1} hours ago", money, Math.round(minutes / 60)] : ["{0} left {1} days ago", money, Math.round(minutes / 1440)];
}

async function decide(state: Case, { signal, lang }: Desk): Promise<{ about: About; choice: Choice; say: string }> {
  const reply = await post<{ decision: { about: About; choice: Choice; say: string } | null }>("/api/terminal/next", { state: caseForServer(state), lang }, signal, 16).then(result => result.decision, () => null);
  if (signal.aborted) throw new Error("Stopped");
  if (reply && choices({ ...state, about: reply.about }).includes(reply.choice)) return reply;
  const about = state.about ?? guessAbout(state);
  return { about, choice: ruleChoice({ ...state, about }), say: "" };
}

export async function runPerisai(text: string, desk: Desk): Promise<Outcome> {
  if (await hasSecret(text)) return { type: "secret" };
  let state = hear(newCase(), text), trail: { facts: TrailFacts; proofs: TrailProof[] } | null = null, wallet: { address: string; facts: WalletFacts } | null = null;
  const { signal } = desk;

  /** Runs one check and says in one line what came out. A check that fails never stops the others. */
  async function check(name: Check, ref: string): Promise<DoneCheck> {
    const end = desk.job(LABELS[name]);
    return read(name, ref, end).catch(error => {
      if (signal.aborted) throw error;
      end("fail", ["We couldn’t read this right now"]);
      return { check: name, ref, facts: null };
    });
  }

  async function read(name: Check, ref: string, end: ReturnType<Desk["job"]>): Promise<DoneCheck> {
    const item = state.items.find(old => old.ref === ref)!;
    const done = (facts: TerminalFacts | null, finding?: Line): DoneCheck => {
      const verdict = facts && verdictFor(facts);
      end(!verdict ? "fail" : MARK[verdict.level] ?? "ok", finding ?? verdict?.title ?? ["We couldn’t read this right now"]);
      return { check: name, ref, facts };
    };
    if (name === "wallet") {
      const facts = await loadAddress(item.value, desk.networks, signal);
      if (facts.kind === "wallet") wallet = { address: item.value, facts };
      return done(facts);
    }
    if (name === "link") return done((await post<{ facts: LinkFacts }>("/api/terminal/link", { url: item.value }, signal, 45)).facts);
    if (name === "payment") return done((await post<{ facts: TxFacts | null }>("/api/terminal/transaction", { id: item.value }, signal, 55)).facts);
    if (name === "payments") {
      const { losses } = await post<{ losses: Loss[] | null }>("/api/terminal/payments", { address: item.value }, signal, 60);
      if (!losses) return done(null);
      if (!losses.length) { end("ok", ["No payment stood out"]); return { check: name, ref, facts: null, found: 0 }; }
      end("warn", losses.length === 1 ? ["1 payment stands out"] : ["{0} payments stand out", losses.length]);
      const loss = await desk.pick(losses);
      if (loss) state = addItem(state, "payment", loss.id);
      return { check: name, ref, facts: null, found: losses.length, picked: !!loss };
    }
    if (name === "cause") {
      const { evidence, reason } = await post<{ evidence: CauseEvidence | null; reason: string | null }>("/api/terminal/cause", { id: item.value }, signal, 70);
      if (!evidence) return done(null, reason === "nothing" ? ["No wallet lost money in this transaction"] : undefined);
      let facts: CauseFacts = { kind: "cause", ...evidence, ...NO_ANSWERS };
      const first = nextQuestion(facts);
      if (first) end("ok", ["The blockchain can’t show everything, so I have a question"]);
      for (let question = first; question; question = nextQuestion(facts)) {
        const values = await desk.question(question);
        facts = { ...facts, [question]: QUESTIONS[question].many ? values : values[0] } as CauseFacts;
      }
      return first ? { check: name, ref, facts } : done(facts);
    }
    const steps: TrailStep[] = [], proofs: TrailProof[] = [];
    let facts: TrailFacts | null = null;
    for await (const event of trailEvents(item.value, signal)) {
      if (event.type === "step") { steps.push(event.step); proofs.push(event.proof); }
      else if (event.type === "end") facts = { kind: "trail", steps, end: event.end };
    }
    if (facts && steps.length) {
      trail = { facts, proofs };
      // The money came out of this wallet, so the next check can look at it without asking.
      if (!state.items.some(old => old.kind === "wallet")) state = addItem(state, "wallet", proofs[0].from);
    }
    return done(steps.length ? facts : null);
  }

  for (let turn = 0; turn < 14; turn++) {
    const { about, choice, say } = await decide(state, desk);
    state = { ...state, about: state.about ?? about };
    if (about === "question" || about === "other") return { type: about };
    if (choice === "finish") break;
    if (choice.startsWith("ask ")) {
      const what = choice.slice(4) as AskFor, reply = await desk.need(what, say);
      state = { ...state, asked: [...state.asked, what] };
      if (reply !== null && await hasSecret(reply)) return { type: "secret" };
      const count = state.items.length;
      if (reply !== null) state = hear(state, reply);
      // They told more, but not what we asked for. Asking again won't help.
      if (state.items.length === count) state = { ...state, declined: [...state.declined, what] };
      continue;
    }
    if (say) desk.say(say);
    const space = choice.indexOf(" "), name = choice.slice(0, space) as Check, ref = choice.slice(space + 1);
    const result = await check(name, ref);
    if (signal.aborted) throw new Error("Stopped");
    state = { ...state, done: [...state.done, result] };
  }
  return { type: "case", facts: closeCase(state), trail, wallet };
}
