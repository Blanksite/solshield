import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { loadSharedIncidentReport } from "@/lib/incident-case-revision";
import { previewAmount, previewReceipt, receiptTime, reportSummary, shortRef } from "../presentation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const row = { display: "flex" as const, alignItems: "center" };
const column = { display: "flex" as const, flexDirection: "column" as const };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const report = await loadSharedIncidentReport((await params).id);
  if (!report) return new Response("Report unavailable", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const { networks, receiptCount } = reportSummary(report);
  const featured = previewReceipt(report);
  const transfers = featured.status === "success" ? featured.transfers.slice(0, 2) : [];
  const valuation = report.valuation;
  const title = report.title.length > 100 ? report.title.slice(0, 97) + "…" : report.title;
  const logo = await readFile(path.join(process.cwd(), "public", "logo.png")).catch(() => null);
  const date = new Date(report.savedAt).toISOString().slice(0, 10);
  return new ImageResponse(<div style={{
    ...column, width: "100%", height: "100%", padding: "43px 56px 32px", fontFamily: "sans-serif",
    background: "#0e1829", color: "#f1f4fe", borderTop: "10px solid #a7bfff", justifyContent: "space-between",
  }}>
    <div style={{ ...row, justifyContent: "space-between", fontSize: 29 }}>
      <div style={{ ...row, fontWeight: 700 }}>{logo &&
        <img src={"data:image/png;base64," + logo.toString("base64")} width={46} height={46}
          style={{ borderRadius: 8, marginRight: 12 }} alt="" />}SolShield</div>
      <div style={{ color: "#b9caeb", fontSize: 24 }}>Wallet Incident Analyst</div>
    </div>
    <div style={{ ...column, marginTop: 15 }}>
      <div style={{ fontSize: title.length > 62 ? 56 : 68, lineHeight: 1.08, fontWeight: 700, letterSpacing: -2.4,
        maxHeight: 205, overflow: "hidden", lineClamp: 3 }}>{title}</div>
      <div style={{ ...row, marginTop: 17, fontSize: 25, color: "#c6d8ff" }}>
        {receiptCount + "  /  " + networks.join(" + ")}
      </div>
    </div>
    {valuation ? <div style={{ ...column, backgroundColor: "#192940", borderLeft: "5px solid #9cd7cd", padding: "20px 26px" }}>
      <div style={{ ...row, justifyContent: "space-between", color: "#c6d7f7", fontSize: 24 }}>
        <span>Estimated token outflow</span><span>{valuation.transferCount + " direct transfers"}</span>
      </div>
      <div style={{ ...row, justifyContent: "space-between", marginTop: 8 }}>
        <strong style={{ fontSize: 66, color: "#c9efe6", lineHeight: 1.1 }}>{"$" + valuation.estimatedUsd}</strong>
        <div style={{ ...column, alignItems: "flex-end", color: "#e4ecfa", fontSize: 27 }}>
          <span style={{ fontSize: 21, color: "#b3c4e0", marginBottom: 5 }}>First recipient</span>
          <span>{shortRef(valuation.recipient)}</span>
        </div>
      </div>
    </div> : <div style={{ ...column, backgroundColor: "#192940", borderLeft: "5px solid #9cd7cd", padding: "18px 23px" }}>
      <div style={{ ...row, justifyContent: "space-between", fontSize: 21, color: "#c6d7f7", marginBottom: 8 }}>
        <div>{transfers.length ? "Transfers in one receipt" : "Source receipt"}</div>
        <div>{featured.networkLabel + "  /  " + receiptTime(featured.time)}</div>
      </div>
      {transfers.length ? transfers.map((t, i) => <div key={i}
        style={{ ...row, justifyContent: "space-between", marginTop: 6 }}>
        <span style={{ fontSize: 28, color: "#eff8ff" }}>{previewAmount(t, featured.nativeSymbol)}</span>
        <div style={{ ...row, fontSize: 21, color: "#acdecf" }}><span>{shortRef(t.source)}</span>
          <svg width="38" height="20" viewBox="0 0 38 20"><path d="M7 10h23m-7-7 7 7-7 7" stroke="#acdecf" strokeWidth="2" fill="none" /></svg>
          <span>{shortRef(t.destination)}</span>
        </div>
      </div>) : <div style={{ ...row, fontSize: 25, color: "#e4edff" }}>
        {shortRef(featured.signature) + "  /  " + featured.status.replaceAll("-", " ")}
      </div>}
    </div>}
    <div style={{ ...row, justifyContent: "space-between", color: "#a8b8d3", fontSize: 18 }}>
      <div>sol-shield.xyz</div><div>{"Snapshot saved " + date + " UTC"}</div>
    </div>
  </div>, { width: 1200, height: 630, headers: {
    "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex",
  } });
}
