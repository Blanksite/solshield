import { NextRequest } from "next/server";
import { getArchivedCoverScreenshot } from "../../../../../lib/buildcheck/archive-store";
import { isValidBuildCheckReportId } from "../../../../../lib/buildcheck/report-store";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isValidBuildCheckReportId(id)) {
    return new Response("Invalid report ID", { status: 400 });
  }

  const shot = await getArchivedCoverScreenshot(id);
  if (!shot) {
    return new Response("Screenshot not found", { status: 404 });
  }

  if (shot.kind === "redirect") {
    return Response.redirect(shot.url, 302);
  }

  return new Response(new Uint8Array(shot.data), {
    status: 200,
    headers: {
      "Content-Type": shot.contentType,
      "Cache-Control": "public, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
