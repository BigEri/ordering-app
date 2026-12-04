"use client";

import * as React from "react";

import { KioskAnchor } from "./kiosk/KioskAnchor";
import { KioskStaffBackButton } from "./kiosk/KioskStaffBackButton";
import { buildKioskMenuUrl, kioskNavigate } from "../lib/kiosk/nav";
import type { WelcomeLayoutPreset } from "../lib/menu/welcomeLayoutPreset";
import {
  parseWelcomeRotateIntervalSec,
  WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
  type WelcomeScreenConfig,
} from "../lib/menu/welcomeScreens";
import {
  assignWelcomeShowcaseSlots,
  welcomeLayoutInsufficientMessage,
} from "../lib/menu/welcomeShowcaseSlots";
import { usePosTableFields } from "./DeviceTableProvider";
import { LocaleFlag, type FlagCode } from "./LocaleFlag";
import { useLanguage } from "./LanguageProvider";

function rotateIntervalMs(sec: number | undefined): number {
  return parseWelcomeRotateIntervalSec(sec ?? WELCOME_DEFAULT_ROTATE_INTERVAL_SEC) * 1000;
}

function normalizeScreensProp(
  screens: readonly WelcomeScreenConfig[] | undefined,
  showcaseImageUrls: readonly string[],
  layoutPreset: WelcomeLayoutPreset,
): WelcomeScreenConfig[] {
  if (screens && screens.length > 0) {
    return screens.map((s) => ({
      layoutPreset: s.layoutPreset,
      imageUrls: s.imageUrls.filter(Boolean),
    }));
  }
  return [{ layoutPreset, imageUrls: showcaseImageUrls.filter(Boolean) }];
}

function GlobeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className} preserveAspectRatio="xMidYMid meet">
      <path
        fill="currentColor"
        d="M12 2a10 10 0 1 0 0 20a10 10 0 0 0 0-20Zm7.94 9h-3.14a16.7 16.7 0 0 0-1.44-6.02A8.03 8.03 0 0 1 19.94 11ZM12 4c.9 0 2.35 2.18 3.08 7H8.92C9.65 6.18 11.1 4 12 4Zm-3.36.98A16.7 16.7 0 0 0 7.2 11H4.06a8.03 8.03 0 0 1 4.58-6.02ZM4.06 13H7.2c.3 2.11.85 4.2 1.44 6.02A8.03 8.03 0 0 1 4.06 13ZM12 20c-.9 0-2.35-2.18-3.08-7h6.16c-.73 4.82-2.18 7-3.08 7Zm3.36-.98c.59-1.82 1.14-3.91 1.44-6.02h3.14a8.03 8.03 0 0 1-4.58 6.02Z"
      />
    </svg>
  );
}

function flagForLocale(code: string): FlagCode | null {
  const lc = code.trim().toLowerCase();
  if (lc === "cs") return "cz";
  if (lc === "en") return "gb";
  if (lc === "ko") return "kr";
  return null;
}

function shuffleUrls(urls: readonly string[]): string[] {
  const a = [...urls];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a;
}

function baseGalleryFromProps(showcaseImageUrls: readonly string[]): string[] {
  const u = showcaseImageUrls.filter(Boolean);
  if (u.length > 0) return [...u];
  return [];
}

/** Lokální i externí fotky přes `<img>` — ve WebView kiosku spolehlivější než next/image. */
function ShowcaseFillImage({
  src,
  className,
  reduceMotion,
  animKey,
  onError,
}: {
  src: string;
  className: string;
  priority?: boolean;
  sizes: string;
  reduceMotion: boolean;
  animKey: string;
  onError?: (src: string) => void;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={reduceMotion ? src : animKey}
      src={src}
      alt=""
      className={className}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
      onError={() => onError?.(src)}
    />
  );
}

/**
 * Úvodní stránka: texty podle aktivního jazyka (rotace + výběr).
 * Klepnutí na jazyk uloží preferenci a přejde do veřejného menu (`/menu`).
 */
const WelcomeShowcaseInner = React.memo(function WelcomeShowcaseInner({
  onSelectLanguage,
  navigatingLang,
  brandName,
  locale,
  setLocale,
  t,
  availableLocales,
  actions,
  screens,
  rotateIntervalSec,
  previewMode = false,
  previewScreenIdx = 0,
}: {
  onSelectLanguage: (code: string) => void;
  navigatingLang: string | null;
  brandName: string;
  locale: string;
  setLocale: (code: string) => void;
  t: (key: string) => string;
  availableLocales: Array<{ code: string; label: string }>;
  actions?: React.ReactNode;
  screens: readonly WelcomeScreenConfig[];
  rotateIntervalSec: number;
  previewMode?: boolean;
  /** Admin: index obrazovky právě editované ve formuláři. */
  previewScreenIdx?: number;
}) {
  const langCount = availableLocales.length;
  const langCols = Math.max(1, Math.min(3, langCount));
  const langMaxRem = langCols === 1 ? 20 : langCols === 2 ? 32 : 44;

  const screensSeed = screens.map((s) => `${s.layoutPreset}:${s.imageUrls.join(",")}`).join("|");
  const clampPreviewIdx = React.useCallback(
    (idx: number, len: number) => Math.min(Math.max(0, idx), Math.max(0, len - 1)),
    [],
  );
  // DŮLEŽITÉ: tento Client Component se SSR renderuje.
  // Random shuffle v initial state by způsobil hydration mismatch (server a klient vygenerují jiné pořadí).
  // Proto je initial pořadí deterministické a shuffle děláme až po mountu v effectu.
  const [orderedScreens, setOrderedScreens] = React.useState<WelcomeScreenConfig[]>(() =>
    screens.map((s) => ({ layoutPreset: s.layoutPreset, imageUrls: [...s.imageUrls] })),
  );
  const [failedUrls, setFailedUrls] = React.useState<Set<string>>(() => new Set());
  const [reduceMotion, setReduceMotion] = React.useState(false);
  const [screenIdx, setScreenIdx] = React.useState(() =>
    previewMode ? clampPreviewIdx(previewScreenIdx, Math.max(1, screens.length)) : 0,
  );
  const [imageIdx, setImageIdx] = React.useState(0);

  React.useEffect(() => {
    const multi = screens.length > 1;
    setOrderedScreens(
      screens.map((s) => ({
        layoutPreset: s.layoutPreset,
        // Admin náhled: pořadí slotů = formulář. Kiosk: u jedné obrazovky shuffle jako dřív.
        imageUrls:
          previewMode || multi ? [...s.imageUrls] : shuffleUrls(baseGalleryFromProps(s.imageUrls)),
      })),
    );
    setFailedUrls(new Set());
    setScreenIdx(previewMode ? clampPreviewIdx(previewScreenIdx, screens.length) : 0);
    setImageIdx(0);
  }, [screensSeed, screens, previewMode, previewScreenIdx, clampPreviewIdx]);

  // Po přepnutí záložky ve formuláři ihned ukaž tu obrazovku (i když seed layoutů zůstal stejný).
  React.useEffect(() => {
    if (!previewMode) return;
    setScreenIdx(clampPreviewIdx(previewScreenIdx, orderedScreens.length));
    setImageIdx(0);
  }, [previewMode, previewScreenIdx, orderedScreens.length, clampPreviewIdx]);

  const onImageError = React.useCallback((src: string) => {
    if (!src) return;
    setFailedUrls((prev) => {
      if (prev.has(src)) return prev;
      const next = new Set(prev);
      next.add(src);
      return next;
    });
  }, []);

  const screenCount = Math.max(1, orderedScreens.length);
  const activeScreen =
    orderedScreens[screenIdx % screenCount] ??
    orderedScreens[0] ?? { layoutPreset: "mosaic" as WelcomeLayoutPreset, imageUrls: [] as string[] };
  const showcaseImageUrls = activeScreen.imageUrls;
  const layoutPreset = activeScreen.layoutPreset;

  const effectiveGalleryUrls = React.useMemo(() => {
    const filtered = showcaseImageUrls.filter((u) => !failedUrls.has(u));
    if (filtered.length > 0) return filtered;
    return baseGalleryFromProps(showcaseImageUrls).filter((u) => !failedUrls.has(u));
  }, [failedUrls, showcaseImageUrls]);

  // Respektuj layout z Admin → Úvodní stránka (fade / mosaic / split / grid_four).
  const presetForRender: WelcomeLayoutPreset = layoutPreset;
  const multiScreen = orderedScreens.length > 1;
  const tickMs = rotateIntervalMs(rotateIntervalSec);

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  const localeCodes = React.useMemo(
    () => availableLocales.map((l) => l.code.trim().toLowerCase()).filter(Boolean),
    [availableLocales],
  );
  const localeRef = React.useRef(locale);
  localeRef.current = locale;

  React.useEffect(() => {
    // Po volbě jazyka (odchod do menu) už nestrídat.
    if (navigatingLang !== null) return;

    const nScreens = orderedScreens.length;
    const nImg = effectiveGalleryUrls.length;
    const nLang = previewMode ? 0 : localeCodes.length;
    const shouldAdvanceScreens = nScreens > 1;
    const shouldAdvanceImages = !shouldAdvanceScreens && nImg > 1;
    if (!shouldAdvanceScreens && !shouldAdvanceImages && nLang <= 1) return;

    const id = window.setInterval(() => {
      if (shouldAdvanceScreens) {
        setScreenIdx((j) => (j + 1) % nScreens);
        setImageIdx(0);
      } else if (shouldAdvanceImages) {
        setImageIdx((j) => (j + 1) % nImg);
      }
      if (nLang > 1) {
        const cur = localeRef.current.trim().toLowerCase();
        const i = localeCodes.indexOf(cur);
        const next = localeCodes[(i < 0 ? 0 : i + 1) % nLang]!;
        setLocale(next);
      }
    }, tickMs);

    return () => window.clearInterval(id);
  }, [
    effectiveGalleryUrls.length,
    localeCodes,
    navigatingLang,
    orderedScreens.length,
    previewMode,
    setLocale,
    tickMs,
  ]);

  const slotAssignment = assignWelcomeShowcaseSlots(
    effectiveGalleryUrls,
    presetForRender,
    multiScreen ? 0 : imageIdx,
    { narrowWhenInsufficient: !previewMode },
  );
  const { slots, sufficient, uniqueCount, layoutPreset: renderPreset } = slotAssignment;
  const insufficientMsg = !sufficient ? welcomeLayoutInsufficientMessage(layoutPreset, uniqueCount) : null;
  const src0 = slots[0] ?? "";
  const src1 = slots[1] ?? "";
  const src2 = slots[2] ?? "";
  const src3 = slots[3] ?? "";
  const galleryLabel = t("welcome.slideshow.alt");

  const renderCell = (
    src: string,
    opts: {
      sizes: string;
      priority?: boolean;
      animKey: string;
      className?: string;
      vignette?: "main" | false;
    },
  ) => {
    const cellClass = ["welcomePhotoCell", opts.className].filter(Boolean).join(" ");
    if (!src.trim()) {
      return (
        <div className={`${cellClass} welcomePhotoCell--empty`} aria-hidden="true">
          <div className="welcomePhotoEmptyFill" />
        </div>
      );
    }
    return (
      <div className={cellClass}>
        <ShowcaseFillImage
          src={src}
          sizes={opts.sizes}
          priority={opts.priority}
          reduceMotion={reduceMotion}
          animKey={opts.animKey}
          className={`welcomePhotoImg${anim}`}
          onError={onImageError}
        />
        {opts.vignette === "main" ? <div className="welcomePhotoVignette welcomePhotoVignette--main" aria-hidden="true" /> : null}
        <div className="welcomePhotoFrameLine" aria-hidden="true" />
      </div>
    );
  };
  const anim = reduceMotion ? "" : " welcomePhotoImg--enter";
  const motionStatic = reduceMotion ? " welcomePhotoMosaic--static" : "";

  let media: React.ReactNode;
  if (renderPreset === "fade") {
    media = (
      <div className={`welcomePhotoFade${motionStatic}`} role="presentation">
        <div className="welcomePhotoFadeCell">{renderCell(src0, { sizes: "100vw", priority: imageIdx === 0, animKey: `${src0}-${imageIdx}-fade`, vignette: "main" })}</div>
      </div>
    );
  } else if (renderPreset === "split_half") {
    media = (
      <div className={`welcomePhotoSplit${motionStatic}`} role="presentation">
        {renderCell(src0, { sizes: "50vw", priority: imageIdx === 0, animKey: `${src0}-${imageIdx}-sh0` })}
        {renderCell(src1, { sizes: "50vw", animKey: `${src1}-${imageIdx}-sh1` })}
      </div>
    );
  } else if (renderPreset === "grid_four") {
    media = (
      <div className={`welcomePhotoGridFour${motionStatic}`} role="presentation">
        {renderCell(src0, { sizes: "50vw", priority: imageIdx === 0, animKey: `${src0}-${imageIdx}-g0` })}
        {renderCell(src1, { sizes: "50vw", animKey: `${src1}-${imageIdx}-g1` })}
        {renderCell(src2, { sizes: "50vw", animKey: `${src2}-${imageIdx}-g2` })}
        {renderCell(src3, { sizes: "50vw", animKey: `${src3}-${imageIdx}-g3` })}
      </div>
    );
  } else {
    media = (
      <div className={`welcomePhotoMosaic${motionStatic}`} role="presentation">
        {renderCell(src0, {
          sizes: "100vw",
          priority: imageIdx === 0,
          animKey: `${src0}-${imageIdx}-0`,
          className: "welcomePhotoCell--main",
          vignette: "main",
        })}
        {renderCell(src1, {
          sizes: "50vw",
          animKey: `${src1}-${imageIdx}-1`,
          className: "welcomePhotoCell--side welcomePhotoCell--a",
        })}
        {renderCell(src2, {
          sizes: "50vw",
          animKey: `${src2}-${imageIdx}-2`,
          className: "welcomePhotoCell--side welcomePhotoCell--b",
        })}
      </div>
    );
  }

  return (
    <main className={`welcomePage${previewMode ? " welcomePage--preview" : ""}`}>
      <div className={`welcomeFullscreenMedia${effectiveGalleryUrls.length === 0 ? " welcomeFullscreenMedia--fallback" : ""}`} aria-hidden="true">
        {media}
        <div className="welcomeMediaScrim" aria-hidden="true" />
      </div>

      <div className="welcomeOverlayStack">
        {previewMode ? null : <KioskStaffBackButton />}
        {insufficientMsg ? (
          <p className="welcomeLayoutWarn" role="alert">
            {insufficientMsg}
          </p>
        ) : null}
        <div className="welcomeCopyCard">
          <div className="welcomeRotatingCopy" role="group" aria-label={galleryLabel} aria-live="polite" aria-atomic="true">
            <p className="welcomeBrand">{brandName}</p>
            <p className="welcomeKicker">{t("welcome.kicker")}</p>
            <h1 className="welcomeTitle">{t("welcome.title")}</h1>
            <p className="welcomeSubtitle">{t("welcome.subtitle")}</p>
          </div>
        </div>

        {actions ?? null}

        <div
          className="welcomeLangDock"
          role="group"
          aria-label={t("welcome.langHint")}
          style={
            {
              // 2 jazyky => 2 sloupce, 3+ => 3 sloupce; panel se zvětší podle sloupců.
              // 5 jazyků => 3 + 2 (bez scrollu), 6 => 3 + 3.
              "--welcome-lang-cols": langCols,
              "--welcome-lang-max": `${langMaxRem}rem`,
            } as React.CSSProperties
          }
        >
          <div className="welcomeLangPanel">
            <span className="welcomeLangHint">{t("welcome.langHint")}</span>
            <div className="welcomeLangGrid">
              {availableLocales.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  className="welcomeLangBtn"
                  disabled={navigatingLang !== null}
                  onClick={() => onSelectLanguage(item.code)}
                  style={{ cursor: navigatingLang !== null ? "wait" : "pointer" }}
                >
                  <span className="welcomeLangBtnInner">
                    {navigatingLang === item.code ? (
                      <span className="welcomeLangLabel">…</span>
                    ) : (
                      <>
                        {(() => {
                          const f = flagForLocale(item.code);
                          return f ? (
                            <LocaleFlag code={f} className={`welcomeLangFlag welcomeLangFlag--${f}`} />
                          ) : (
                            <GlobeIcon className="welcomeLangFlag" />
                          );
                        })()}
                        <span className="welcomeLangLabel">{item.label}</span>
                      </>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
});

export function WelcomePage({
  brandName,
  showcaseImageUrls = [],
  layoutPreset = "mosaic",
  screens,
  rotateIntervalSec = WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
  previewMode = false,
  previewScreenIdx = 0,
}: {
  brandName: string;
  /** SSR: URL fotek pro aktivní / výchozí provozovnu (legacy / první obrazovka). */
  showcaseImageUrls?: readonly string[];
  layoutPreset?: WelcomeLayoutPreset;
  /** Více úvodních obrazovek s vlastním layoutem. */
  screens?: readonly WelcomeScreenConfig[];
  /** Globální interval střídání (sekundy). */
  rotateIntervalSec?: number;
  /** Admin náhled — bez párování a bez navigace do menu. */
  previewMode?: boolean;
  /** Admin: která obrazovka z formuláře se má v náhledu zvýraznit. */
  previewScreenIdx?: number;
}) {
  const { locale, setLocale, t, availableLocales } = useLanguage();
  const { ready, needsPairing, pairingCode, pairingExpiresAtIso, restaurantName: boundRestaurantName } = usePosTableFields();
  const [navigatingLang, setNavigatingLang] = React.useState<string | null>(null);

  const resolvedScreens = React.useMemo(
    () => normalizeScreensProp(screens, showcaseImageUrls, layoutPreset),
    [screens, showcaseImageUrls, layoutPreset],
  );
  const resolvedInterval = parseWelcomeRotateIntervalSec(rotateIntervalSec);
  const resolvedPreviewScreenIdx = previewMode
    ? Math.min(Math.max(0, previewScreenIdx), Math.max(0, resolvedScreens.length - 1))
    : 0;

  const onSelectLanguage = React.useCallback(
    (code: string) => {
      if (previewMode) return;
      setLocale(code);
      if (!ready || needsPairing) return;
      setNavigatingLang(code);
      kioskNavigate(buildKioskMenuUrl());
    },
    [needsPairing, previewMode, ready, setLocale],
  );

  // Important: `ready` starts false and flips after client-side init.
  // If we render the staff/login block before `ready`, it will "flash" briefly on already-paired tablets.
  const actions =
    previewMode || !ready || !needsPairing ? null : (
      <div className="welcomeKioskPairingDock" role="region" aria-label="Akce">
        <div className="welcomeKioskPairingCard">
          <p className="welcomeKioskPairingTitle">Personál</p>
          <p className="welcomeKioskPairingText">
            Přihlaste se do administrace (vedoucí / správce) pro nastavení zařízení a propojení s pokladnou.
          </p>
          <KioskAnchor href="/admin/login" className="chip" style={{ display: "inline-block", textDecoration: "none" }}>
            Přihlásit se →
          </KioskAnchor>
        </div>

        <div className="welcomeKioskPairingCard" style={{ marginTop: 12 }}>
          <p className="welcomeKioskPairingTitle">Tablet u stolu</p>
          <>
            <p className="welcomeKioskPairingText">
              V administraci otevřete <strong>Zařízení → Párování u stolů</strong> a zadejte tento kód.
            </p>
            <p style={{ margin: "10px 0 6px" }}>
              <code
                style={{
                  display: "inline-block",
                  fontSize: 20,
                  fontWeight: 800,
                  letterSpacing: "0.18em",
                  padding: "10px 14px",
                  borderRadius: 12,
                  background: "rgba(0,0,0,0.35)",
                }}
              >
                {pairingCode ?? "—"}
              </code>
            </p>
            {pairingExpiresAtIso ? (
              <p className="welcomeKioskPairingMuted" style={{ marginTop: 6 }}>
                Platnost do {new Date(pairingExpiresAtIso).toLocaleString("cs-CZ")}
              </p>
            ) : null}
            <p className="welcomeKioskPairingMuted" style={{ marginTop: 10 }}>
              Až bude zařízení spárováno, menu se automaticky zpřístupní.
            </p>
          </>
        </div>
      </div>
    );

  // Remount when form-driven preview inputs change so layout/photos/interval never stick on stale state.
  const innerKey = `${previewMode ? `p${resolvedPreviewScreenIdx}` : "k"}::${resolvedInterval}::${resolvedScreens
    .map((s) => `${s.layoutPreset}:${s.imageUrls.join(",")}`)
    .join("|")}`;

  return (
    <WelcomeShowcaseInner
      key={innerKey}
      onSelectLanguage={onSelectLanguage}
      navigatingLang={navigatingLang}
      brandName={previewMode ? brandName : boundRestaurantName?.trim() || brandName}
      locale={locale}
      setLocale={setLocale}
      t={t}
      availableLocales={availableLocales}
      actions={actions}
      screens={resolvedScreens}
      rotateIntervalSec={resolvedInterval}
      previewMode={previewMode}
      previewScreenIdx={resolvedPreviewScreenIdx}
    />
  );
}
