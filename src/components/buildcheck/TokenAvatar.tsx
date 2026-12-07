"use client";

import { useState } from "react";
import { useBuildText } from "./BuildTechnicalText";

export function TokenAvatar({ imageUrl, symbol }: { imageUrl?: string | null; symbol?: string | null }) {
  const { bt } = useBuildText();
  const [failedUrl, setFailedUrl] = useState<string>();

  if (imageUrl && imageUrl !== failedUrl) {
    return <img
      src={imageUrl}
      alt={symbol || bt("Token")}
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(imageUrl)}
      className="w-11 h-11 rounded-xl border border-white/15 object-cover bg-[#080A0F] shrink-0"
    />;
  }

  return <div aria-hidden="true" className="w-11 h-11 rounded-xl border border-[#2934FF]/40 bg-[#12162A] flex items-center justify-center font-mono text-sm font-bold text-[#93C5FD] shrink-0">
    {(symbol || "TK").slice(0, 3).toUpperCase()}
  </div>;
}
