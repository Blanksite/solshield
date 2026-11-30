import { NextRequest } from "next/server";
import { queryArchivedDeployers } from "../../../../lib/buildcheck/archive-store";
import { corsJson, corsOptionsResponse } from "../../../../lib/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return corsOptionsResponse(req, "web");
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const sortRaw = sp.get("sort")?.trim().toLowerCase();
  const sort =
    sortRaw === "verified" || sortRaw === "flagged" ? sortRaw : "checked";
  const limit = Math.max(1, Math.min(100, Number(sp.get("limit") || 50) || 50));

  const items = await queryArchivedDeployers({ sort, limit });

  return corsJson(
    {
      ok: true,
      sort,
      items,
      total: items.length,
    },
    {
      req,
      policy: "web",
      headers: { "Cache-Control": "no-store" },
    }
  );
}
