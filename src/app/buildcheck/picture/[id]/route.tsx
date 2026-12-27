import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { PLAIN_QUESTIONS, plainAnswerOf, type AnswerTone, type PlainPart } from "@/lib/buildcheck/plain-answer";
import { reportName } from "@/lib/buildcheck/report-presentation";
import { getBuildCheckReportPermalink, isValidBuildCheckReportId } from "@/lib/buildcheck/report-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FONTS = path.join(process.cwd(), "src/app/buildcheck/picture/fonts");
const row = { display: "flex" as const, alignItems: "center" as const };
const column = { display: "flex" as const, flexDirection: "column" as const };
const FLOOD: Record<AnswerTone, [string, string]> = {
  good: ["#3ae2a4", "#002419"], warn: ["#ffb83c", "#2c1800"], bad: ["#ff5424", "#280600"], none: ["#a3aeff", "#0a1040"],
};

function Tile({ question, part }: { question: string; part: PlainPart }) {
  const [flood, ink] = FLOOD[part.tone];
  const reason = part.lines[0]?.text ?? "";
  return <div style={{ ...column, width: 352, height: 262, padding: "22px 24px", background: flood, color: ink }}>
    <div style={{ fontSize: 21, fontWeight: 700 }}>{question}</div>
    <div style={{ marginTop: 12, fontFamily: "Pixel", fontSize: part.label.length > 15 ? 34 : 42, lineHeight: 1.02, letterSpacing: -1.8 }}>{part.label}</div>
    <div style={{ marginTop: 14, fontSize: 20, lineHeight: 1.32, maxHeight: 106, overflow: "hidden", lineClamp: 4 }}>{reason}</div>
  </div>;
}

/** The three answers as one picture: the link preview on X, and the file people save. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const report = isValidBuildCheckReportId(id) ? await getBuildCheckReportPermalink(id) : null;
  if (!report) return new Response("Report unavailable", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const answer = plainAnswerOf(report);
  const lead = answer.lead.join(" ");
  const [pixel, medium, bold, logo, venice] = await Promise.all([
    readFile(path.join(FONTS, "GeistPixel-Square.ttf")), readFile(path.join(FONTS, "Geist-Medium.ttf")), readFile(path.join(FONTS, "Geist-Bold.ttf")),
    readFile(path.join(process.cwd(), "public", "logo.png")).catch(() => null),
    readFile(path.join(process.cwd(), "public", "venice-logo.svg"), "utf8").catch(() => null),
  ]);
  const name = reportName(report);
  const checked = new Date(report.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return new ImageResponse(<div style={{ ...column, width: "100%", height: "100%", padding: "40px 52px 34px", justifyContent: "space-between",
    fontFamily: "Geist", fontWeight: 500, color: "#f3f5ff", background: "linear-gradient(200deg, #2934ff 0%, #10186e 34%, #060a2c 68%)" }}>
    <div style={{ ...row, justifyContent: "space-between", fontSize: 26, fontWeight: 700 }}>
      <div style={row}>{logo && <img src={"data:image/png;base64," + logo.toString("base64")} width={44} height={44} alt="" style={{ marginRight: 14 }} />}SolShield BuildCheck</div>
      <div style={row}>{venice && <img src={"data:image/svg+xml;base64," + Buffer.from(venice.replaceAll("currentColor", "#f3f5ff").replaceAll("1em", "72")).toString("base64")} width={36} height={36} alt="" style={{ marginRight: 12 }} />}Built in Venice</div>
    </div>
    <div style={column}>
      <div style={{ fontSize: 27, fontWeight: 700, color: "#c9d0ff" }}>{name}</div>
      <div style={{ marginTop: 8, fontFamily: "Pixel", fontSize: lead.length > 78 ? 42 : 50, lineHeight: 1.08, letterSpacing: -2 }}>{lead}</div>
    </div>
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <Tile question={PLAIN_QUESTIONS.tech} part={answer.tech} />
      <Tile question={PLAIN_QUESTIONS.token} part={answer.token} />
      <Tile question={PLAIN_QUESTIONS.coin} part={answer.coin} />
    </div>
    <div style={{ ...row, justifyContent: "space-between", fontSize: 20, color: "#d5daff" }}>
      <div>sol-shield.xyz/buildcheck</div><div>{"Checked " + checked + ". Not financial advice."}</div>
    </div>
  </div>, {
    width: 1200, height: 630,
    fonts: [
      { name: "Pixel", data: pixel, weight: 400, style: "normal" },
      { name: "Geist", data: medium, weight: 500, style: "normal" },
      { name: "Geist", data: bold, weight: 700, style: "normal" },
    ],
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600, s-maxage=86400", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" },
  });
}
