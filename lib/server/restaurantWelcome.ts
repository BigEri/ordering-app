import { parseWelcomeLayoutPreset, type WelcomeLayoutPreset } from "../menu/welcomeLayoutPreset";
import { uniqueWelcomeImageUrls } from "../menu/welcomeShowcaseSlots";
import { WELCOME_SHOWCASE_IMAGE_URLS } from "../menu/welcomeShowcaseImages";
import { parseWelcomeMenuItemRef } from "../menu/welcomeMenuItemRef";
import {
  flattenWelcomeScreenUrls,
  normalizeWelcomeScreensInput,
  parseWelcomeRotateIntervalSec,
  resolveWelcomeScreens,
  welcomeScreensToJson,
  WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
  WELCOME_MAX_URLS_PER_SCREEN,
  type WelcomeScreenConfig,
} from "../menu/welcomeScreens";
import { isAllowedWelcomeImageUrl, tryDeleteStoredWelcomeImage } from "./welcomeImageStorage";
import { resolveWelcomeMenuItemPhotos, type WelcomeMenuItemPhoto } from "./welcomeMenuItemPhotos";
import { nowIso } from "./db";
import { prisma } from "./prisma";
import { isPrismaMissingColumnError } from "./prismaKnownError";

export type { WelcomeLayoutPreset, WelcomeScreenConfig };

/** Vyhozeno při zápisu multi-screen, dokud migrace nepřidá screensJson / rotateIntervalSec. */
export class WelcomeScreensSchemaMissingError extends Error {
  constructor() {
    super(
      "Na databázi chybí sloupce úvodních obrazovek (screensJson / rotateIntervalSec). Spusťte: npx prisma migrate deploy.",
    );
    this.name = "WelcomeScreensSchemaMissingError";
  }
}

type WelcomeRowFull = {
  layoutPreset: string;
  imageUrlsJson: string;
  screensJson: string | null;
  rotateIntervalSec: number | null;
};

async function findWelcomeRow(restaurantId: string): Promise<WelcomeRowFull | null> {
  try {
    const row = await prisma.restaurantWelcome.findUnique({
      where: { restaurantId },
      select: { layoutPreset: true, imageUrlsJson: true, screensJson: true, rotateIntervalSec: true },
    });
    return row;
  } catch (e) {
    if (!isPrismaMissingColumnError(e)) throw e;
    // Migrace ještě neproběhla — čti jen legacy sloupce.
    const row = await prisma.restaurantWelcome.findUnique({
      where: { restaurantId },
      select: { layoutPreset: true, imageUrlsJson: true },
    });
    if (!row) return null;
    return { ...row, screensJson: "[]", rotateIntervalSec: WELCOME_DEFAULT_ROTATE_INTERVAL_SEC };
  }
}

function defaultUrls(): string[] {
  const u = [...WELCOME_SHOWCASE_IMAGE_URLS];
  if (u.length >= 3) return u.slice(0, WELCOME_MAX_URLS_PER_SCREEN);
  while (u.length < 3 && WELCOME_SHOWCASE_IMAGE_URLS.length > 0) {
    u.push(WELCOME_SHOWCASE_IMAGE_URLS[u.length % WELCOME_SHOWCASE_IMAGE_URLS.length]!);
  }
  return u.slice(0, WELCOME_MAX_URLS_PER_SCREEN);
}

function defaultScreens(): WelcomeScreenConfig[] {
  return [{ layoutPreset: "mosaic", imageUrls: defaultUrls() }];
}

function isAllowedWelcomeEntry(value: string, restaurantId: string): boolean {
  return parseWelcomeMenuItemRef(value) != null || isAllowedWelcomeImageUrl(value, restaurantId);
}

async function resolveScreenUrlsForPublic(
  restaurantId: string,
  screen: WelcomeScreenConfig,
): Promise<WelcomeScreenConfig> {
  const allowed = screen.imageUrls.filter((u) => u && isAllowedWelcomeEntry(u, restaurantId));
  const photos = await resolveWelcomeMenuItemPhotos(restaurantId, allowed);
  const urls = uniqueWelcomeImageUrls(
    allowed
      .map((u) => {
        const itemId = parseWelcomeMenuItemRef(u);
        return itemId == null ? u : (photos.get(itemId)?.imageUrl ?? "");
      })
      .filter(Boolean),
  ).slice(0, WELCOME_MAX_URLS_PER_SCREEN);
  return { layoutPreset: screen.layoutPreset, imageUrls: urls };
}

export type WelcomeShowcasePublic = {
  screens: WelcomeScreenConfig[];
  rotateIntervalSec: number;
  /** Legacy convenience — první obrazovka (pro starší volající). */
  imageUrls: string[];
  layoutPreset: WelcomeLayoutPreset;
};

export function getWelcomeShowcaseForPublic(restaurantId: string | null): WelcomeShowcasePublic {
  const rid = restaurantId?.trim() ?? "";
  if (!rid) {
    const screens = defaultScreens();
    return {
      screens,
      rotateIntervalSec: WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
      imageUrls: screens[0]!.imageUrls,
      layoutPreset: screens[0]!.layoutPreset,
    };
  }
  throw new Error("Use getWelcomeShowcaseForPublicAsync (Prisma refactor)");
}

export async function getWelcomeShowcaseForPublicAsync(
  restaurantId: string | null,
): Promise<WelcomeShowcasePublic> {
  const rid = restaurantId?.trim() ?? "";
  if (!rid) {
    const screens = defaultScreens();
    return {
      screens,
      rotateIntervalSec: WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
      imageUrls: screens[0]!.imageUrls,
      layoutPreset: screens[0]!.layoutPreset,
    };
  }

  const row = await findWelcomeRow(rid);
  if (!row) {
    const screens = defaultScreens();
    return {
      screens,
      rotateIntervalSec: WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
      imageUrls: screens[0]!.imageUrls,
      layoutPreset: screens[0]!.layoutPreset,
    };
  }

  const rotateIntervalSec = parseWelcomeRotateIntervalSec(row.rotateIntervalSec);
  let screens = resolveWelcomeScreens({
    screensJson: row.screensJson,
    layoutPreset: row.layoutPreset,
    imageUrlsJson: row.imageUrlsJson,
  });

  screens = await Promise.all(screens.map((s) => resolveScreenUrlsForPublic(rid, s)));
  // Obrazovky bez jakékoli fotky vynecháme; když nic nezůstane, výchozí mozaika.
  screens = screens.filter((s) => s.imageUrls.length > 0);
  if (screens.length === 0) screens = defaultScreens();

  const first = screens[0]!;
  return {
    screens,
    rotateIntervalSec,
    imageUrls: first.imageUrls,
    layoutPreset: first.layoutPreset,
  };
}

export async function getRestaurantWelcomeRow(restaurantId: string): Promise<{
  layoutPreset: WelcomeLayoutPreset;
  imageUrls: string[];
  screens: WelcomeScreenConfig[];
  rotateIntervalSec: number;
} | null> {
  const rid = restaurantId.trim();
  if (!rid) return null;
  const row = await findWelcomeRow(rid);
  if (!row) return null;

  const screens = resolveWelcomeScreens({
    screensJson: row.screensJson,
    layoutPreset: row.layoutPreset,
    imageUrlsJson: row.imageUrlsJson,
  }).map((s) => ({
    layoutPreset: s.layoutPreset,
    imageUrls: s.imageUrls.filter(Boolean).slice(0, WELCOME_MAX_URLS_PER_SCREEN),
  }));

  const first = screens[0] ?? { layoutPreset: parseWelcomeLayoutPreset(row.layoutPreset), imageUrls: [] };
  return {
    layoutPreset: first.layoutPreset,
    imageUrls: first.imageUrls,
    screens,
    rotateIntervalSec: parseWelcomeRotateIntervalSec(row.rotateIntervalSec),
  };
}

/** Pro admin editor: když v DB řádek není, vrátí stejný obsah jako veřejná stránka (výchozí fotky). */
export async function getRestaurantWelcomeForAdmin(restaurantId: string): Promise<{
  layoutPreset: WelcomeLayoutPreset;
  imageUrls: string[];
  screens: WelcomeScreenConfig[];
  rotateIntervalSec: number;
  hasCustomRow: boolean;
  /** Aktuální fotky jídel pro řádky `menu-item:` (náhled v editoru). */
  menuItemPhotos: Record<string, WelcomeMenuItemPhoto>;
}> {
  const rid = restaurantId.trim();
  if (!rid) {
    const pub = await getWelcomeShowcaseForPublicAsync(null);
    return { ...pub, hasCustomRow: false, menuItemPhotos: {} };
  }
  const raw = await getRestaurantWelcomeRow(rid);
  if (!raw) {
    const pub = await getWelcomeShowcaseForPublicAsync(rid);
    return { ...pub, hasCustomRow: false, menuItemPhotos: {} };
  }
  const allUrls = flattenWelcomeScreenUrls(raw.screens);
  const photos = await resolveWelcomeMenuItemPhotos(rid, allUrls);
  return {
    layoutPreset: raw.layoutPreset,
    imageUrls: raw.imageUrls,
    screens: raw.screens,
    rotateIntervalSec: raw.rotateIntervalSec,
    hasCustomRow: true,
    menuItemPhotos: Object.fromEntries(photos),
  };
}

export async function upsertRestaurantWelcome(opts: {
  restaurantId: string;
  layoutPreset?: WelcomeLayoutPreset | string;
  imageUrls?: string[];
  screens?: WelcomeScreenConfig[];
  rotateIntervalSec?: number;
  updatedByUserId: string | null;
}): Promise<{ savedUrls: string[]; rejectedUrls: string[]; screens: WelcomeScreenConfig[]; rotateIntervalSec: number }> {
  const rid = opts.restaurantId.trim();
  if (!rid) {
    return {
      savedUrls: [],
      rejectedUrls: [],
      screens: defaultScreens(),
      rotateIntervalSec: WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
    };
  }

  const screensIn = normalizeWelcomeScreensInput({
    screens: opts.screens,
    layoutPreset: opts.layoutPreset,
    imageUrls: opts.imageUrls,
  });

  const rejectedUrls: string[] = [];
  const cleanedScreens: WelcomeScreenConfig[] = [];
  for (const screen of screensIn) {
    const cleaned: string[] = [];
    for (const u of uniqueWelcomeImageUrls(screen.imageUrls)) {
      if (!isAllowedWelcomeEntry(u, rid)) {
        rejectedUrls.push(u);
        continue;
      }
      cleaned.push(u);
      if (cleaned.length >= WELCOME_MAX_URLS_PER_SCREEN) break;
    }
    cleanedScreens.push({ layoutPreset: parseWelcomeLayoutPreset(screen.layoutPreset), imageUrls: cleaned });
  }
  if (cleanedScreens.length === 0) {
    cleanedScreens.push({ layoutPreset: "mosaic", imageUrls: [] });
  }

  const rotateIntervalSec = parseWelcomeRotateIntervalSec(opts.rotateIntervalSec);
  const first = cleanedScreens[0]!;
  const allUrls = flattenWelcomeScreenUrls(cleanedScreens);

  const prev = await getRestaurantWelcomeRow(rid);
  const prevUrls = prev ? flattenWelcomeScreenUrls(prev.screens) : [];
  const removed = prevUrls.filter((u) => !allUrls.includes(u) && parseWelcomeMenuItemRef(u) == null);

  const urlsJson = JSON.stringify(first.imageUrls);
  const screensJson = welcomeScreensToJson(cleanedScreens);
  const ts = nowIso();
  try {
    await prisma.restaurantWelcome.upsert({
      where: { restaurantId: rid },
      update: {
        layoutPreset: first.layoutPreset,
        imageUrlsJson: urlsJson,
        screensJson,
        rotateIntervalSec,
        updatedAtIso: ts,
        updatedByUserId: opts.updatedByUserId,
      },
      create: {
        restaurantId: rid,
        layoutPreset: first.layoutPreset,
        imageUrlsJson: urlsJson,
        screensJson,
        rotateIntervalSec,
        updatedAtIso: ts,
        updatedByUserId: opts.updatedByUserId,
      },
    });
  } catch (e) {
    if (!isPrismaMissingColumnError(e)) throw e;
    // Prisma by i při legacy upsertu vložilo defaulty nových sloupců → znovu P2022.
    throw new WelcomeScreensSchemaMissingError();
  }
  for (const url of removed) {
    await tryDeleteStoredWelcomeImage(url);
  }
  return { savedUrls: allUrls, rejectedUrls, screens: cleanedScreens, rotateIntervalSec };
}
