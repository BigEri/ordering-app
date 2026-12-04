import { NextResponse } from "next/server";

import { buildLiveOrdersBoard } from "../../../../lib/admin/liveOrdersBoard";
import { requireActiveRestaurantId, requireAdminSession } from "../../../../lib/server/adminGuard";
import { userHasRestaurantAccess } from "../../../../lib/server/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await requireAdminSession(req.headers.get("cookie"));
    const url = new URL(req.url);
    const fromQuery = url.searchParams.get("restaurantId")?.trim() ?? "";
    let restaurantId = fromQuery;
    if (!restaurantId) {
      restaurantId = (await requireActiveRestaurantId(session, req.headers.get("cookie"))) ?? "";
    }
    if (!restaurantId) {
      return NextResponse.json(
        { ok: false, error: "Nejdřív dokončete nastavení v Přehledu administrace." },
        { status: 400 },
      );
    }
    if (session.globalRole !== "SUPER_ADMIN") {
      const access = await userHasRestaurantAccess(session.userId, restaurantId);
      if (!access.ok) {
        return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
      }
    }

    const board = await buildLiveOrdersBoard(restaurantId);
    return NextResponse.json(
      { ok: true, ...board },
      { headers: { "Cache-Control": "private, no-store, no-cache, must-revalidate" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "UNAUTHORIZED" || msg === "NO_RESTAURANT") {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    if (msg === "FORBIDDEN") {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    console.error("GET /api/admin/live-orders", e);
    return NextResponse.json({ ok: false, error: "Nepodařilo se načíst živý přehled objednávek." }, { status: 500 });
  }
}
