import fs from "node:fs";
import path from "node:path";
import React, { type CSSProperties } from "react";
import type { BuildCheckReport } from "../src/lib/buildcheck/types";
import type { EvidenceCardAssets, EvidenceDossier } from "./card-renderer";
import { caSource } from "../src/lib/buildcheck/report-presentation";

const row: CSSProperties = { display: "flex", alignItems: "center" };
const col: CSSProperties = { display: "flex", flexDirection: "column" };
const panel: CSSProperties = { backgroundColor: "#0e1018", border: "1px solid #292b38", borderRadius: 14 };
const label: CSSProperties = { fontSize: 11, fontWeight: 700, letterSpacing: 1, color: "#9ba5b8" };

function localFont(liberation: string, windows: string, dejavu: string) {
  const paths = [
    "/usr/share/fonts/truetype/liberation/" + liberation,
    "/usr/share/fonts/truetype/liberation2/" + liberation,
    "/usr/share/fonts/truetype/dejavu/" + dejavu,
    path.join(process.env.WINDIR || "C:/Windows", "Fonts", windows),
  ];
  const file = paths.find(p => fs.existsSync(p));
  return file && fs.readFileSync(file);
}

function dossierFonts() {
  const regular = localFont("LiberationMono-Regular.ttf", "consola.ttf", "DejaVuSansMono.ttf");
  const bold = localFont("LiberationMono-Bold.ttf", "consolab.ttf", "DejaVuSansMono-Bold.ttf");
  const heading = localFont("LiberationSans-Bold.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf");
  if (!regular || !bold || !heading) return undefined;
  return [
    { name: "Dossier Mono", data: regular, weight: 400 as const },
    { name: "Dossier Mono", data: bold, weight: 700 as const },
    { name: "Dossier Sans", data: heading, weight: 700 as const },
  ];
}

export const xCardFonts = dossierFonts();
const fonts = xCardFonts;

function brief(text: string, limit: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  return clean.slice(0, limit - 1).replace(/\s+\S*$/, "") + "…";
}

function summaryExcerpt(text: string) {
  const clipped = brief(text, 205);
  if (!clipped.endsWith("…")) return clipped;
  const end = clipped.lastIndexOf(". ");
  return end > 65 ? clipped.slice(0, end + 1) : clipped;
}

function PanelHeading({ title, detail }: { title: string; detail: string }) {
  return <div style={{ ...row, ...label, color: "#9ac6ff", justifyContent: "space-between", borderBottom: "1px solid #252632", paddingBottom: 10 }}>
    <span>{title}</span><span style={{ color: "#8c97aa" }}>{detail}</span>
  </div>;
}

function Flags({ items, warning }: { items: string[]; warning?: boolean }) {
  const active = items.length > 0;
  const color = !active ? "#a6b0c1" : warning ? "#ffbdbf" : "#a7f3d0";
  const bg = !active ? "#171923" : warning ? "#29181f" : "#102521";
  const edge = !active ? "#333642" : warning ? "#70303e" : "#23564b";
  const lines = active ? items : [warning ? "No red flags recorded in this scan." : "No confirmed signals recorded."];
  return <div style={{ ...col, width: 304 }}>
    <span style={{ ...label, marginBottom: 7 }}>{warning ? "RED FLAGS & GAPS" : "GREEN FLAGS"}</span>
    {lines.slice(0, 2).map((item, i) => <div key={i} style={{ display: "flex", minHeight: 47, height: 64, alignItems: "center",
      overflow: "hidden", marginBottom: 6, fontSize: 12, lineHeight: 1.25, fontWeight: 700,
      border: "1px solid " + edge, borderRadius: 7, padding: "5px 9px", backgroundColor: bg, color }}>
      {active && (warning ? <span style={{ marginRight: 7 }}>!</span>
        : <svg width="12" height="12" viewBox="0 0 12 12" style={{ marginRight: 7 }}>
            <path d="M1.8 6.2 4.7 9 10.2 2.7" fill="none" stroke="#a7f3d0" strokeWidth="2" /></svg>)}
      <span style={{ flex: 1 }}>{brief(item, 99)}</span>
    </div>)}
  </div>;
}

export async function renderXEvidenceCard(
  report: BuildCheckReport, d: EvidenceDossier, assets: EvidenceCardAssets, monogram: string,
): Promise<Buffer> {
  const { ImageResponse } = await import("next/og.js");
  const accent = d.accentColor;
  const mono = fonts ? "Dossier Mono" : "sans-serif";
  const sans = fonts ? "Dossier Sans" : "sans-serif";
  const origin = new URL(assets.appPublicUrl || "https://sol-shield.xyz").host;
  const handle = (assets.botHandle || "SolShieldScan").replace(/^@/, "");
  const shortMint = report.target.mintAddress || report.chain?.mintAddress;
  const target = shortMint ? shortMint.slice(0, 6) + "..." + shortMint.slice(-5) : d.shortTargetDisplay;
  const matrix = [
    ["CODE / PRODUCT", d.row1Sub, d.row1Val, d.row1Color],
    ["TOKEN RISK · " + d.evidence.tokenRiskLabel.toUpperCase(), d.row2Sub, d.row2Val, d.row2Color],
    ["DEX LIQUIDITY", d.row3Sub, d.row3Val, d.row3Color],
    [d.row4Label, d.row4Sub, d.row4Val, d.row4Color],
  ];
  if (d.selling) matrix.push(["WHO’S SELLING?", d.selling.detail, d.selling.value, d.selling.color]);
  const pill: CSSProperties = { ...row, borderRadius: 5, padding: "3px 9px", fontSize: 11, fontWeight: 700 };
  const image = <div style={{ ...col, width: 1200, height: 675, padding: "24px 40px 18px", color: "#f4f6fb", fontFamily: mono,
    backgroundColor: "#070810", backgroundImage: "linear-gradient(112deg, #11113a 0%, #080910 56%, " + d.accentGlow + " 100%)" }}>
    <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 675, backgroundImage: "linear-gradient(180deg, rgba(7,8,16,0.12), #070810 97%)" }} />
    <div style={{ position: "absolute", top: 0, left: 0, width: 1200, height: 4, backgroundImage: "linear-gradient(90deg, #323fff, " + accent + ")" }} />
    <div style={{ ...row, height: 38, justifyContent: "space-between" }}>
      <div style={row}>{assets.logoDataUri && <img src={assets.logoDataUri} width={37} height={37} style={{ border: "1px solid #39367d", borderRadius: 9 }} />}
        <span style={{ marginLeft: 12, fontWeight: 700, fontSize: 14, letterSpacing: 1 }}>SOLSHIELD</span>
        <span style={{ marginLeft: 8, fontSize: 14, fontWeight: 700, letterSpacing: 1, color: "#9da5ff" }}>// BUILDCHECK</span>
        <span style={{ ...pill, marginLeft: 13, color: accent, backgroundColor: "#171827", border: "1px solid #34354a" }}>{brief(d.chainHeaderTag, 30)}</span>
      </div>
      <div style={{ ...row, backgroundColor: "#0e111a", border: "1px solid #2c3262", padding: "5px 12px", borderRadius: 7 }}>
        {assets.veniceLogoDataUri && <img src={assets.veniceLogoDataUri} width={20} height={20} style={{ marginRight: 9 }} />}
        <div style={{ ...col, fontWeight: 700 }}><span style={{ fontSize: 12, color: "#fff" }}>BUILT IN VENICE</span><span style={{ fontSize: 10, color: "#9ac6ff" }}>@Veniceai</span></div>
      </div>
    </div>
    <div style={{ ...row, ...panel, height: 145, marginTop: 14, padding: "15px 20px", justifyContent: "space-between" }}>
      <div style={{ ...row, width: 832 }}>
        {(d.tokenIdentity || shortMint) && <div style={{ ...row, justifyContent: "center", width: 68, height: 68, marginRight: 18, overflow: "hidden",
          color: accent, borderRadius: 13, border: "2px solid " + accent, backgroundColor: "#101321", fontSize: 25, fontWeight: 700 }}>
          {assets.tokenLogoDataUri ? <img width={64} height={64} src={assets.tokenLogoDataUri} /> : monogram}
        </div>}
        <div style={{ ...col, width: 740 }}>
          <div style={row}><span style={{ ...pill, border: "1px solid " + accent, color: accent, backgroundColor: d.accentGlow }}>{d.verdictBadgeText}</span>
            {d.tokenIdentity && <span style={{ marginLeft: 9, fontSize: 15, fontWeight: 700 }}>{brief(d.tokenIdentity, 32)}</span>}
            <span style={{ ...pill, marginLeft: 9, color: "#a3c9ff", backgroundColor: "#1a1c3a" }}>{brief(target, 37)}</span></div>
          <span style={{ fontFamily: sans, fontSize: 35, letterSpacing: -1, marginTop: 5, fontWeight: 700 }}>{d.heroHeadline}</span>
          <span style={{ fontSize: 14, color: "#cbd5e1", marginTop: 4 }}>{brief(caSource(report) ?? report.headline, 90)}</span>
        </div>
      </div>
      <div style={{ ...col, width: 215, height: 112, justifyContent: "space-between", padding: "10px 14px", borderRadius: 9, border: "1px solid #252637", borderLeft: "3px solid " + accent, backgroundColor: "#08090f" }}>
        <span style={label}>BUILD INTEGRITY</span><div style={{ ...row, alignItems: "baseline" }}><span style={{ color: accent, fontFamily: sans, fontSize: 45, fontWeight: 700, lineHeight: 1 }}>{d.score}</span><span style={{ color: "#91a1b7", fontSize: 14, marginLeft: 6 }}>/ 100</span></div>
        <div style={row}>{Array.from({ length: 10 }, (_, i) => <span key={i} style={{ width: 15, height: 6, marginRight: 3, borderRadius: 2, backgroundColor: i < Math.round(d.score / 10) ? accent : "#292a33" }} />)}</div>
        <span style={{ color: accent, fontSize: 10, fontWeight: 700 }}>{d.scoreSubLabel}</span>
      </div>
    </div>
    <div style={{ display: "flex", marginTop: 14, flex: 1 }}>
      <div style={{ ...col, ...panel, width: 440, padding: "16px 20px" }}>
        <PanelHeading title="ON-CHAIN & BUILD MATRIX" detail="MULTI-CHAIN" />
        <div style={{ ...col, flex: 1, justifyContent: "space-between" }}>{matrix.map(([key, detail, value, color], i) =>
          <div key={key} style={{ ...row, justifyContent: "space-between", height: d.selling ? 53 : 67, borderBottom: i < matrix.length - 1 ? "1px dashed #292b39" : "0px solid transparent" }}>
            <div style={{ ...col, width: 240 }}><span style={label}>{key}</span><span style={{ fontSize: 13, marginTop: 4, color: "#ced5e0" }}>{brief(detail, 48)}</span></div>
            <span style={{ width: 142, justifyContent: "flex-end", fontFamily: sans, fontSize: value.length > 16 ? 16 : 21, fontWeight: 700, color, textAlign: "right" }}>{brief(value, 24)}</span>
          </div>)}</div>
      </div>
      <div style={{ ...col, ...panel, width: 664, padding: "16px 20px", marginLeft: 16 }}>
        <PanelHeading title="EVIDENCE & RISK BREAKDOWN" detail="BUILDCHECK" />
        <div style={{ ...col, flex: 1, justifyContent: "space-between", paddingTop: 10 }}>
          <div style={{ color: "#d7dce6", fontSize: 14, lineHeight: 1.3 }}>{summaryExcerpt(d.synthesisSummary)}</div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><Flags items={d.verifiedSignals} /><Flags items={d.keyRedFlags} warning /></div>
          <div style={{ ...row, justifyContent: "space-between", paddingTop: 8, borderTop: "1px solid #262835" }}>
            <span style={label}>PROOF STACK</span><div style={row}>{Array.from(new Set(d.proofChips)).slice(0, 4).map(chip =>
              <span key={chip} style={{ ...pill, marginLeft: 4, padding: "3px 6px", color: "#bac9ff", backgroundColor: "#191d3b", border: "1px solid #343c70" }}>{brief(chip, 18)}</span>)}</div>
          </div>
        </div>
      </div>
    </div>
    <div style={{ ...row, justifyContent: "space-between", marginTop: 14, height: 32, borderTop: "1px solid #292b38", paddingTop: 7, fontSize: 12 }}>
      <span style={{ color: "#99c6ff" }}>{origin}/buildcheck?report={report.id}{d.snapshotRef && " · " + d.snapshotRef}</span><span style={{ ...pill, color: "#ffffff", backgroundColor: "#3438df" }}>@{handle}</span>
    </div>
  </div>;
  return Buffer.from(await new ImageResponse(image, { width: 1200, height: 675, fonts }).arrayBuffer());
}
