"use client";

import React, { useId } from "react";
import type { CardChipVariant, CardMotifKind } from "@/lib/wallet-card-themes";

export function EmvChipSvg({
  variant,
  compact = false,
}: {
  variant: CardChipVariant;
  compact?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const stops =
    variant === "gold"
      ? ["#f7df9c", "#d6a444", "#a9771d"]
      : variant === "platinum"
        ? ["#f1f5f9", "#cbd5e1", "#94a3b8"]
        : ["#e2e8f0", "#aeb9c9", "#7b8799"];
  const gradId = `chip-${variant}-${uid}`;
  const width = compact ? 36 : 42;
  const height = compact ? 27 : 31;

  return (
    <svg width={width} height={height} viewBox="0 0 42 31" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="42" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={stops[0]} />
          <stop offset="52%" stopColor={stops[1]} />
          <stop offset="100%" stopColor={stops[2]} />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="41" height="30" rx="5.5" fill={`url(#${gradId})`} stroke="rgba(15,23,42,0.38)" />
      <path d="M14 1v29M28 1v29M1 11h13M28 11h13M1 20h13M28 20h13M14 15.5h14" stroke="rgba(15,23,42,0.35)" strokeWidth="1" />
      <rect x="15.5" y="10" width="11" height="11" rx="2" fill="none" stroke="rgba(15,23,42,0.34)" strokeWidth="1" />
    </svg>
  );
}

export function ContactlessSvg() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ opacity: 0.68 }}>
      <path d="M8.5 16.5a6.5 6.5 0 0 1 0-9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M12.2 19a10.5 10.5 0 0 1 0-14" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M16 21.2a14.5 14.5 0 0 1 0-18.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function CardSurfaceMotif({
  motif,
  accent,
  className,
}: {
  motif: CardMotifKind;
  accent: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");

  switch (motif) {
    case "aurora-weave":
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="rgba(255,255,255,0.065)" strokeWidth="1">
            <path d="M-20 200 L160 -20 M30 260 L230 -20 M90 260 L290 -20 M150 260 L350 -20 M210 260 L410 -20" />
          </g>
          <path d="M220 240 Q310 155 390 118" fill="none" stroke={accent} strokeOpacity="0.24" strokeWidth="1.5" />
          <path d="M250 240 Q330 175 390 148" fill="none" stroke="#9945FF" strokeOpacity="0.28" strokeWidth="1.5" />
        </svg>
      );
    case "gold-batik": {
      const patternId = `batik-bsc-${uid}`;
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <pattern id={patternId} width="36" height="36" patternUnits="userSpaceOnUse">
              <path d="M18 2 L34 18 L18 34 L2 18 Z" fill="none" stroke="rgba(253,224,71,0.16)" strokeWidth="1" />
              <circle cx="18" cy="18" r="5" fill="none" stroke="rgba(250,204,21,0.18)" strokeWidth="1" />
              <circle cx="18" cy="18" r="1.5" fill="rgba(253,224,71,0.22)" />
            </pattern>
          </defs>
          <rect width="380" height="240" fill={`url(#${patternId})`} />
        </svg>
      );
    }
    case "diamond-facets":
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g fill="none" stroke="rgba(191,219,254,0.11)" strokeWidth="1">
            <polygon points="285,20 355,118 285,216 215,118" />
            <polygon points="285,52 332,118 285,184 238,118" />
            <line x1="215" y1="118" x2="355" y2="118" />
            <line x1="285" y1="20" x2="285" y2="216" />
          </g>
        </svg>
      );
    case "cobalt-arcs":
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g fill="none" stroke="rgba(255,255,255,0.13)" strokeWidth="1.2">
            <circle cx="330" cy="40" r="78" />
            <circle cx="330" cy="40" r="128" />
            <circle cx="330" cy="40" r="178" />
          </g>
        </svg>
      );
    case "hex-lattice": {
      const patternId = `hex-arb-${uid}`;
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <pattern id={patternId} width="32" height="28" patternUnits="userSpaceOnUse">
              <path d="M8 1 L24 1 L31 14 L24 27 L8 27 L1 14 Z" fill="none" stroke="rgba(125,211,252,0.12)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="380" height="240" fill={`url(#${patternId})`} />
        </svg>
      );
    }
    case "crimson-script":
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="none" aria-hidden="true">
          <path d="M-10 190 C90 120 210 250 390 85" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2.2" />
          <path d="M-10 215 C110 145 230 265 390 120" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
        </svg>
      );
    case "crystal-mesh":
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g fill="none" stroke="rgba(233,213,255,0.13)" strokeWidth="1">
            <polygon points="240,18 310,60 310,140 240,182 170,140 170,60" />
            <polygon points="310,60 375,98 375,178 310,216 240,182 240,100" />
          </g>
        </svg>
      );
    case "emerald-chevron":
    default: {
      const patternId = `chev-rh-${uid}`;
      return (
        <svg className={className} viewBox="0 0 380 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <pattern id={patternId} width="44" height="26" patternUnits="userSpaceOnUse">
              <path d="M0 20 L22 6 L44 20" fill="none" stroke="rgba(74,222,128,0.13)" strokeWidth="1.1" />
            </pattern>
          </defs>
          <rect width="380" height="240" fill={`url(#${patternId})`} />
        </svg>
      );
    }
  }
}
