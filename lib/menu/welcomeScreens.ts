import { parseWelcomeLayoutPreset, type WelcomeLayoutPreset } from "./welcomeLayoutPreset";
import { uniqueWelcomeImageUrls } from "./welcomeShowcaseSlots";

/** Max počet úvodních obrazovek (admin + kiosk). */
export const WELCOME_MAX_SCREENS = 5;

/** Max obrázků na jednu obrazovku (stejný strop jako dřív na celý welcome). */
export const WELCOME_MAX_URLS_PER_SCREEN = 6;

/** Výchozí interval střídání obrazovek / fotek (sekundy). */
export const WELCOME_DEFAULT_ROTATE_INTERVAL_SEC = 15;

export const WELCOME_MIN_ROTATE_INTERVAL_SEC = 5;
export const WELCOME_MAX_ROTATE_INTERVAL_SEC = 120;

export type WelcomeScreenConfig = {
  layoutPreset: WelcomeLayoutPreset;
  imageUrls: string[];
};

export type WelcomeScreensConfig = {
  screens: WelcomeScreenConfig[];
  rotateIntervalSec: number;
};

export function parseWelcomeRotateIntervalSec(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return WELCOME_DEFAULT_ROTATE_INTERVAL_SEC;
  const sec = Math.round(n);
  if (sec < WELCOME_MIN_ROTATE_INTERVAL_SEC) return WELCOME_MIN_ROTATE_INTERVAL_SEC;
  if (sec > WELCOME_MAX_ROTATE_INTERVAL_SEC) return WELCOME_MAX_ROTATE_INTERVAL_SEC;
  return sec;
}

function parseScreen(raw: unknown): WelcomeScreenConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const layoutPreset = parseWelcomeLayoutPreset(typeof o.layoutPreset === "string" ? o.layoutPreset : "");
  const urlsRaw = o.imageUrls;
  const imageUrls = Array.isArray(urlsRaw)
    ? uniqueWelcomeImageUrls(
        urlsRaw.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean),
      ).slice(0, WELCOME_MAX_URLS_PER_SCREEN)
    : [];
  return { layoutPreset, imageUrls };
}

/** Parsuje screensJson z DB; prázdné / neplatné → []. */
export function parseWelcomeScreensJson(raw: string | null | undefined): WelcomeScreenConfig[] {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: WelcomeScreenConfig[] = [];
    for (const item of parsed) {
      const screen = parseScreen(item);
      if (!screen) continue;
      out.push(screen);
      if (out.length >= WELCOME_MAX_SCREENS) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Sjednotí vstup adminu / API: screens nebo legacy jedna obrazovka. */
export function normalizeWelcomeScreensInput(opts: {
  screens?: unknown;
  layoutPreset?: unknown;
  imageUrls?: unknown;
}): WelcomeScreenConfig[] {
  if (Array.isArray(opts.screens) && opts.screens.length > 0) {
    const out: WelcomeScreenConfig[] = [];
    for (const item of opts.screens) {
      const screen = parseScreen(item);
      if (!screen) continue;
      out.push(screen);
      if (out.length >= WELCOME_MAX_SCREENS) break;
    }
    if (out.length > 0) return out;
  }

  const layoutPreset = parseWelcomeLayoutPreset(
    typeof opts.layoutPreset === "string" ? opts.layoutPreset : "",
  );
  const imageUrls = Array.isArray(opts.imageUrls)
    ? uniqueWelcomeImageUrls(
        opts.imageUrls.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean),
      ).slice(0, WELCOME_MAX_URLS_PER_SCREEN)
    : [];
  return [{ layoutPreset, imageUrls }];
}

/** Když v DB nejsou screens, použije legacy layoutPreset + imageUrls. */
export function resolveWelcomeScreens(opts: {
  screensJson?: string | null;
  layoutPreset?: string | null;
  imageUrlsJson?: string | null;
}): WelcomeScreenConfig[] {
  const fromJson = parseWelcomeScreensJson(opts.screensJson);
  if (fromJson.length > 0) return fromJson;

  let imageUrls: string[] = [];
  try {
    const parsed = JSON.parse(String(opts.imageUrlsJson ?? "[]")) as unknown;
    if (Array.isArray(parsed)) {
      imageUrls = uniqueWelcomeImageUrls(
        parsed.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean),
      ).slice(0, WELCOME_MAX_URLS_PER_SCREEN);
    }
  } catch {
    imageUrls = [];
  }
  return [
    {
      layoutPreset: parseWelcomeLayoutPreset(opts.layoutPreset),
      imageUrls,
    },
  ];
}

export function flattenWelcomeScreenUrls(screens: readonly WelcomeScreenConfig[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const screen of screens) {
    for (const u of screen.imageUrls) {
      const t = u.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function welcomeScreensToJson(screens: readonly WelcomeScreenConfig[]): string {
  return JSON.stringify(
    screens.slice(0, WELCOME_MAX_SCREENS).map((s) => ({
      layoutPreset: s.layoutPreset,
      imageUrls: uniqueWelcomeImageUrls(s.imageUrls).slice(0, WELCOME_MAX_URLS_PER_SCREEN),
    })),
  );
}
