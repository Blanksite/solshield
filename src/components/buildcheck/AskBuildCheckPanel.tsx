"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  buildSuggestedQuestions,
  type BuildCheckChatMessage,
} from "@/lib/buildcheck/chat-context";
import type { BuildCheckReport } from "@/lib/buildcheck/types";

interface AskBuildCheckPanelProps {
  report: BuildCheckReport;
  veniceApiKey?: string;
}

interface UiChatMessage extends BuildCheckChatMessage {
  id: string;
  mode?: "venice-live-api" | "deterministic-fallback";
  model?: string;
}

export function AskBuildCheckPanel({
  report,
  veniceApiKey,
}: AskBuildCheckPanelProps) {
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const suggestions = useMemo(() => buildSuggestedQuestions(report), [report]);

  async function askQuestion(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || isStreaming) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const userMsg: UiChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: question,
    };
    const assistantId = `a_${Date.now() + 1}`;
    const assistantMsg: UiChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
    };

    const historyPayload = messages
      .slice(-6)
      .map(({ role, content }) => ({ role, content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setInput("");
    setError(null);
    setIsStreaming(true);

    try {
      const res = await fetch("/api/buildcheck/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          reportId: report.id,
          report: report.shareable === false ? report : undefined,
          question,
          history: historyPayload,
          veniceApiKey: veniceApiKey?.trim() || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          errData?.error || `Ask BuildCheck request failed (${res.status}).`
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const frame = JSON.parse(line) as {
              d?: string;
              done?: boolean;
              mode?: "venice-live-api" | "deterministic-fallback";
              model?: string;
              error?: string;
            };
            if (frame.error) {
              setError(frame.error);
            }
            if (typeof frame.d === "string" && frame.d.length > 0) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + frame.d }
                    : m
                )
              );
            }
            if (frame.done) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, mode: frame.mode, model: frame.model }
                    : m
                )
              );
            }
          } catch {
            // Ignore partial JSON line
          }
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      const msg =
        err instanceof Error ? err.message : "Failed to stream answer.";
      setError(msg);
      setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.content.length > 0));
    } finally {
      setIsStreaming(false);
    }
  }

  function handleCopy(id: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    }).catch(() => {});
  }

  return (
    <section
      data-testid="ask-buildcheck-panel"
      className="rounded-xl border border-white/[0.08] bg-[#0D1017] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.08em] text-[#93C5FD]">
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Ask BuildCheck</span>
            <span className="px-1.5 py-0.5 rounded bg-[#2934FF]/15 border border-[#2934FF]/35 text-[10px] text-[#93C5FD]">
              NDJSON · Zero-Retention
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Interrogate this report&apos;s recorded evidence without re-running Chromium or RPC scans.
          </p>
        </div>

        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setMessages([]);
              setError(null);
              setIsStreaming(false);
            }}
            className="px-2.5 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-[11px] font-mono text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Contextual Suggested Questions */}
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={isStreaming}
            onClick={() => void askQuestion(prompt)}
            className="px-2.5 py-1.5 rounded-lg bg-[#090B10] hover:bg-white/[0.06] border border-white/[0.08] hover:border-[#2934FF]/45 text-[11px] text-slate-300 hover:text-white text-left inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
          >
            <Sparkles className="w-3 h-3 text-[#84A7FF] shrink-0" />
            <span>{prompt}</span>
          </button>
        ))}
      </div>

      {/* Conversation Thread */}
      {messages.length > 0 && (
        <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === "user"
                  ? "bg-[#2934FF]/12 border-[#2934FF]/30 text-slate-100 ml-6"
                  : "bg-[#090B10] border-white/[0.08] text-slate-200 mr-4"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  {msg.role === "user"
                    ? "You"
                    : msg.mode === "venice-live-api"
                      ? `Venice AI · ${msg.model || "llama-3.3-70b"}`
                      : msg.mode === "deterministic-fallback"
                        ? "Deterministic Evidence"
                        : "BuildCheck Analyst"}
                </span>
                {msg.role === "assistant" && msg.content && (
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.content)}
                    className="text-slate-500 hover:text-slate-200 inline-flex items-center gap-1 text-[10px] font-mono cursor-pointer"
                  >
                    {copiedId === msg.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              <div className="whitespace-pre-wrap break-words">
                {msg.content || (
                  <span className="inline-flex items-center gap-1.5 text-slate-400 font-mono">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Analyzing recorded proof...
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="text-xs font-mono text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
          {error}
        </p>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askQuestion(input);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isStreaming}
          maxLength={800}
          placeholder="Ask about claims, dev history, cluster risk, or missing evidence..."
          className="flex-1 px-3 py-2 rounded-lg bg-[#090B10] border border-white/[0.1] focus:border-[#2934FF]/60 outline-none text-xs text-slate-100 placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={isStreaming || !input.trim()}
          className="px-3.5 py-2 rounded-lg bg-[#2934FF] hover:bg-[#1E28E6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shrink-0"
        >
          {isStreaming ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Send className="w-3.5 h-3.5" />
          )}
          <span>Ask</span>
        </button>
      </form>
    </section>
  );
}
