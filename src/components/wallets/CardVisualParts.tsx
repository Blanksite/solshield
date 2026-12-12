"use client";

import React from "react";
import type { WatchWalletChain } from "@/lib/wallet-watch-client";

/**
 * Minimalist geometric blockchain glyph rendered inside each wallet card's frosted emblem badge
 * (replaces bank EMV chips with authentic Web3 chain identity).
 */
export function ChainGlyphSvg({
  chain,
  size = 15,
}: {
  chain: WatchWalletChain;
  size?: number;
}) {
  switch (chain) {
    case "solana":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5.5 7.2h11.8l2-2.2H7.5l-2 2.2Z" fill="currentColor" />
          <path d="M18.5 13.1H6.7l-2-2.2h11.8l2 2.2Z" fill="currentColor" opacity="0.88" />
          <path d="M5.5 19h11.8l2-2.2H7.5L5.5 19Z" fill="currentColor" />
        </svg>
      );
    case "bsc":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.5 16.8 8.3l-1.9 1.9L12 7.3 9.1 10.2 7.2 8.3 12 3.5Z" fill="currentColor" />
          <path d="M12 20.5 7.2 15.7l1.9-1.9 2.9 2.9 2.9-2.9 1.9 1.9L12 20.5Z" fill="currentColor" />
          <path d="M12 9.6 14.4 12 12 14.4 9.6 12 12 9.6Z" fill="currentColor" />
          <path d="M5.2 10.1 7.1 12 5.2 13.9 3.3 12l1.9-1.9Zm13.6 0L20.7 12l-1.9 1.9L16.9 12l1.9-1.9Z" fill="currentColor" opacity="0.85" />
        </svg>
      );
    case "base":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-5.8 7.1h7.6a.9.9 0 1 1 0 1.8H6.2a5.8 5.8 0 1 0 0-1.8Z"
            fill="currentColor"
          />
        </svg>
      );
    case "robinhood":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M18.8 4.4c-4.8.7-8.7 3.7-10.7 8.1l2.8.8-4.5 6.3 1.4-6.9-2.4-.7c2.1-4.8 6.8-8.1 13.4-7.6Z"
            fill="currentColor"
          />
        </svg>
      );
    case "ethereum":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3.2 6.5 12.2 12 15.4l5.5-3.2L12 3.2Z" fill="currentColor" />
          <path d="M12 20.8 6.5 13.6 12 16.8l5.5-3.2L12 20.8Z" fill="currentColor" opacity="0.78" />
        </svg>
      );
    case "arbitrum":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 3 19.5 7.3v9.4L12 21 4.5 16.7V7.3L12 3Z"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path d="M9.6 15.8 12.2 8.2m1.8 7.6 1.6-4.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "optimism":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="9.2" cy="12" r="4.2" stroke="currentColor" strokeWidth="2.4" />
          <path d="M15.4 16V8.2h2.5a2.3 2.3 0 0 1 0 4.6h-2.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "polygon":
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M8.5 7.2 12 9.2v4l-3.5 2-3.5-2v-4l3.5-2Zm7 1.6 3.5 2v4l-3.5 2-3.5-2v-4l3.5-2Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
