"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/** Folds a secondary panel behind one tap on phones. From the md breakpoint up it is always open. */
export function MobileSection({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="md:hidden w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-white/[0.08] bg-[#0D1017] text-sm font-medium text-slate-200 flex items-center justify-between gap-3 cursor-pointer"
      >
        <span>{title}</span>
        <ChevronDown aria-hidden="true" className={`w-4 h-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={id} className={open ? "" : "hidden md:block"}>{children}</div>
    </div>
  );
}
