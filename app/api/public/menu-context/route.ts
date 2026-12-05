import { NextResponse } from "next/server";

import { parseRestaurantPos } from "../../../../lib/pos/restaurantPos";
import { prisma } from "../../../../lib/server/prisma";
import { resolvePublicMenuRestaurantIdFromRequestUrl } from "../../../../lib/server/publicMenuRestaurantResolve";
import { isRequirePrepaidOrderEnabled } from "../../../../lib/server/restaurantXpay";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const restaurantId = await resolvePublicMenuRestaurantIdFromRequestUrl(req);
  if (!restaurantId) {
    return NextResponse.json({
      ok: true,
      restaurantId: null,
      requirePrepaidOrder: false,
      restaurantName: null,
      pos: null,
    });
  }

  const [row, requirePrepaidOrder] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { name: true, pos: true },
    }),
    isRequirePrepaidOrderEnabled(restaurantId),
  ]);

  return NextResponse.json({
    ok: true,
    restaurantId,
    requirePrepaidOrder: Boolean(requirePrepaidOrder),
    restaurantName: row?.name?.trim() || null,
    pos: parseRestaurantPos(row?.pos),
  });
}
