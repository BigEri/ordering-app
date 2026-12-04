import { NextResponse } from "next/server";

import { requireAdminSession, type AdminSession } from "../../../../../../lib/server/adminGuard";
import { userHasRestaurantAccess } from "../../../../../../lib/server/auth";
import { parseWelcomeLayoutPreset } from "../../../../../../lib/menu/welcomeLayoutPreset";
import {
  normalizeWelcomeScreensInput,
  parseWelcomeRotateIntervalSec,
} from "../../../../../../lib/menu/welcomeScreens";
import {
  getRestaurantWelcomeForAdmin,
  upsertRestaurantWelcome,
  WelcomeScreensSchemaMissingError,
} from "../../../../../../lib/server/restaurantWelcome";
import { invalidateWelcomeShowcaseCache } from "../../../../../../lib/server/welcomeShowcaseCached";
import { prisma } from "../../../../../../lib/server/prisma";
import { isPrismaMissingColumnError } from "../../../../../../lib/server/prismaKnownError";

export const dynamic = "force-dynamic";

async function assertWelcomeRead(session: AdminSession, restaurantId: string) {
  if (session.globalRole === "SUPER_ADMIN") return;
  const a = await userHasRestaurantAccess(session.userId, restaurantId);
  if (!a.ok) throw new Error("FORBIDDEN");
}

async function assertWelcomeWrite(session: AdminSession, restaurantId: string) {
  if (session.globalRole === "SUPER_ADMIN") return;
  const a = await userHasRestaurantAccess(session.userId, restaurantId);
  if (!a.ok || a.role !== "RESTAURANT_ADMIN") throw new Error("FORBIDDEN");
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAdminSession(req.headers.get("cookie"));
    const { id } = await ctx.params;
    const rid = id?.trim() ?? "";
    if (!rid) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });
    await assertWelcomeRead(session, rid);
    const exists = await prisma.restaurant.findUnique({ where: { id: rid }, select: { id: true } });
    if (!exists?.id) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    const data = await getRestaurantWelcomeForAdmin(rid);
    return NextResponse.json({ ok: true, ...data });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "UNAUTHORIZED";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    if (e instanceof WelcomeScreensSchemaMissingError || isPrismaMissingColumnError(e)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Na databázi chybí sloupce úvodních obrazovek. Spusťte migraci: npx prisma migrate deploy (viz docs/DEPLOY-VERCEL.md).",
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false, error: "Error" }, { status: 500 });
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireAdminSession(req.headers.get("cookie"));
    const { id } = await ctx.params;
    const rid = id?.trim() ?? "";
    if (!rid) return NextResponse.json({ ok: false, error: "Missing id" }, { status: 400 });
    await assertWelcomeWrite(session, rid);

    const exists = await prisma.restaurant.findUnique({ where: { id: rid }, select: { id: true } });
    if (!exists?.id) return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });

    let body: unknown;
    try {
      body = (await req.json()) as unknown;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
    }
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
    }
    const o = body as Record<string, unknown>;
    const screens = normalizeWelcomeScreensInput({
      screens: o.screens,
      layoutPreset: typeof o.layoutPreset === "string" ? o.layoutPreset : "",
      imageUrls: o.imageUrls,
    });
    const rotateIntervalSec = parseWelcomeRotateIntervalSec(o.rotateIntervalSec);
    const first = screens[0]!;

    const { savedUrls, rejectedUrls } = await upsertRestaurantWelcome({
      restaurantId: rid,
      screens,
      layoutPreset: parseWelcomeLayoutPreset(first.layoutPreset),
      imageUrls: first.imageUrls,
      rotateIntervalSec,
      updatedByUserId: session.userId,
    });

    invalidateWelcomeShowcaseCache(rid);
    const data = await getRestaurantWelcomeForAdmin(rid);
    return NextResponse.json({ ok: true, ...data, rejectedUrls, savedCount: savedUrls.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "UNAUTHORIZED";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    if (e instanceof WelcomeScreensSchemaMissingError || isPrismaMissingColumnError(e)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            e instanceof WelcomeScreensSchemaMissingError
              ? e.message
              : "Na databázi chybí sloupce úvodních obrazovek. Spusťte migraci: npx prisma migrate deploy (viz docs/DEPLOY-VERCEL.md).",
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false, error: "Error" }, { status: 500 });
  }
}
