"use client";

import * as React from "react";
import { FilePickButton } from "../../../components/FilePickButton";
import { MenuItemPhoto } from "../../../components/MenuItemPhoto";
import { AdminChipLink } from "../../../components/admin/AdminNavLink";
import { useAdminLanguage } from "../../../components/admin/AdminLanguageProvider";
import { WelcomePage } from "../../../components/WelcomePage";

import { parseWelcomeLayoutPreset, type WelcomeLayoutPreset } from "../../../lib/menu/welcomeLayoutPreset";
import { parseWelcomeMenuItemRef, welcomeMenuItemRef } from "../../../lib/menu/welcomeMenuItemRef";
import { WELCOME_SHOWCASE_IMAGE_URLS } from "../../../lib/menu/welcomeShowcaseImages";
import { uniqueWelcomeImageUrls, welcomeLayoutVisibleSlotCount } from "../../../lib/menu/welcomeShowcaseSlots";
import {
  parseWelcomeRotateIntervalSec,
  WELCOME_DEFAULT_ROTATE_INTERVAL_SEC,
  WELCOME_MAX_SCREENS,
  WELCOME_MAX_URLS_PER_SCREEN,
  type WelcomeScreenConfig,
} from "../../../lib/menu/welcomeScreens";
import {
  formatUploadSizeMb,
  isWelcomeUploadTooLarge,
  WELCOME_UPLOAD_MAX_LABEL,
} from "../../../lib/upload/welcomeUploadLimits";
import { localeTag } from "../../../lib/i18n/messages";

type TFn = (key: string, vars?: Record<string, string | number>) => string;

type MeOk = {
  ok: true;
  session: { userId: string; email: string; globalRole: "SUPER_ADMIN" | "USER" };
  activeRestaurantId: string | null;
  memberships: { restaurantId: string; role: string }[];
};

type MenuItemPhotoRef = { imageUrl: string; name: string };

type WelcomePayload = {
  ok?: boolean;
  layoutPreset?: string;
  imageUrls?: string[];
  screens?: Array<{ layoutPreset?: string; imageUrls?: unknown }>;
  rotateIntervalSec?: number;
  hasCustomRow?: boolean;
  menuItemPhotos?: Record<string, MenuItemPhotoRef>;
  rejectedUrls?: string[];
  savedCount?: number;
  error?: string;
};

type EditorScreen = {
  layoutPreset: WelcomeLayoutPreset;
  imageUrls: string[];
};

type SlotTarget = { screenIdx: number; slotIdx: number };

/** V editoru vždy aspoň jeden řádek — po smazání všech jinak zmizí vstupy a nejde nahrát fotku. */
function editorImageSlots(urls: string[]): string[] {
  return urls.length > 0 ? [...urls] : [""];
}

function cleanedUrlsFromEditor(urls: string[]): string[] {
  return urls.map((x) => x.trim()).filter(Boolean);
}

function emptyEditorScreen(layoutPreset: WelcomeLayoutPreset = "mosaic"): EditorScreen {
  return { layoutPreset, imageUrls: editorImageSlots([]) };
}

function screensForSave(screens: readonly EditorScreen[]): WelcomeScreenConfig[] {
  return screens.slice(0, WELCOME_MAX_SCREENS).map((s) => ({
    layoutPreset: s.layoutPreset,
    imageUrls: cleanedUrlsFromEditor(s.imageUrls).slice(0, WELCOME_MAX_URLS_PER_SCREEN),
  }));
}

function normalizePayloadToEditorScreens(j: WelcomePayload): EditorScreen[] {
  if (Array.isArray(j.screens) && j.screens.length > 0) {
    return j.screens.slice(0, WELCOME_MAX_SCREENS).map((s) => {
      const layoutPreset = parseWelcomeLayoutPreset(typeof s.layoutPreset === "string" ? s.layoutPreset : "");
      const urls = Array.isArray(s.imageUrls)
        ? s.imageUrls.map((x) => (typeof x === "string" ? x : "")).slice(0, WELCOME_MAX_URLS_PER_SCREEN)
        : [];
      return { layoutPreset, imageUrls: editorImageSlots(urls) };
    });
  }

  const layoutPreset = parseWelcomeLayoutPreset(typeof j.layoutPreset === "string" ? j.layoutPreset : "");
  const urls = Array.isArray(j.imageUrls) ? j.imageUrls.slice(0, WELCOME_MAX_URLS_PER_SCREEN) : [];
  if (j.hasCustomRow) return [{ layoutPreset, imageUrls: editorImageSlots(urls) }];
  if (urls.length > 0) return [{ layoutPreset, imageUrls: [...urls] }];
  return [emptyEditorScreen(layoutPreset)];
}

/** Kam vložit fotku z menu — explicitní řádek nebo první prázdný slot. */
function resolvePickerTargetIdx(idx: number | null, urls: string[]): number {
  if (idx != null && Number.isFinite(idx) && idx >= 0) return idx;
  const empty = urls.findIndex((x) => !String(x ?? "").trim());
  if (empty >= 0) return empty;
  return urls.length;
}

function findDuplicateUrlRows(urls: string[], t: TFn): string[] {
  const first = new Map<string, number>();
  const lines: string[] = [];
  urls.forEach((raw, i) => {
    const u = raw.trim();
    if (!u) return;
    const prev = first.get(u);
    if (prev != null) lines.push(t("admin.welcome.dupRows", { a: prev + 1, b: i + 1 }));
    else first.set(u, i);
  });
  return lines;
}

function welcomeLayoutLabelKey(preset: WelcomeLayoutPreset): string {
  switch (preset) {
    case "split_half":
      return "admin.welcome.layoutLabel.splitHalf";
    case "grid_four":
      return "admin.welcome.layoutLabel.gridFour";
    case "fade":
      return "admin.welcome.layoutLabel.fade";
    default:
      return "admin.welcome.layoutLabel.mosaic";
  }
}

function fileTooLargeMessage(t: TFn, fileSize?: number): string {
  if (fileSize != null && isWelcomeUploadTooLarge(fileSize)) {
    return t("admin.welcome.fileTooLargeWithSize", {
      max: WELCOME_UPLOAD_MAX_LABEL,
      size: formatUploadSizeMb(fileSize),
    });
  }
  return t("admin.welcome.fileTooLarge", { max: WELCOME_UPLOAD_MAX_LABEL });
}

function messageFromWelcomeUploadFailure(t: TFn, res: Response, bodyText: string, fileSize?: number): string {
  if (res.status === 413 || (fileSize != null && isWelcomeUploadTooLarge(fileSize))) {
    return fileTooLargeMessage(t, fileSize);
  }

  const trimmed = bodyText.trim();
  if (trimmed) {
    try {
      const j = JSON.parse(trimmed) as { error?: string };
      if (typeof j.error === "string" && j.error.trim()) return j.error.trim();
    } catch {
      const lower = trimmed.toLowerCase();
      if (
        lower.includes("too large") ||
        lower.includes("entity too large") ||
        lower.includes("payload too large") ||
        lower.includes("request body exceeded")
      ) {
        return fileTooLargeMessage(t, fileSize);
      }
    }
  }

  if (res.status === 400) return t("admin.welcome.uploadInvalid");
  if (res.status === 401) return t("admin.welcome.notLoggedIn");
  if (res.status === 403) return t("admin.welcome.uploadForbidden");
  if (res.status >= 500) return t("admin.welcome.uploadServerErr");
  if (res.status >= 400) return t("admin.welcome.uploadHttpErr", { status: res.status });
  return t("admin.welcome.uploadFailed");
}

function fallbackShowcaseUrls(): string[] {
  const u = [...WELCOME_SHOWCASE_IMAGE_URLS];
  while (u.length < 3 && WELCOME_SHOWCASE_IMAGE_URLS.length > 0) {
    u.push(WELCOME_SHOWCASE_IMAGE_URLS[u.length % WELCOME_SHOWCASE_IMAGE_URLS.length]!);
  }
  return u.slice(0, WELCOME_MAX_URLS_PER_SCREEN);
}

function resolvePreviewUrlsForScreen(
  urls: string[],
  menuItemPhotos: Record<string, MenuItemPhotoRef>,
): string[] {
  const uniqueSaved = uniqueWelcomeImageUrls(cleanedUrlsFromEditor(urls));
  const resolved = uniqueWelcomeImageUrls(
    uniqueSaved
      .map((u) => {
        const itemId = parseWelcomeMenuItemRef(u);
        return itemId == null ? u : (menuItemPhotos[itemId]?.imageUrl ?? "");
      })
      .filter(Boolean),
  );
  if (resolved.length > 0) return resolved;
  // Stejná výchozí sada jako veřejná welcome stránka (doplnění na 3 sloty).
  return fallbackShowcaseUrls();
}

const PREVIEW_DESIGN_W = 1280;
const PREVIEW_DESIGN_H = 800;

function WelcomeLivePreview({
  brandName,
  screens,
  rotateIntervalSec,
}: {
  brandName: string;
  screens: readonly WelcomeScreenConfig[];
  rotateIntervalSec: number;
}) {
  const { t } = useAdminLanguage();
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = React.useState(0.3);

  React.useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w <= 0) return;
      setScale(w / PREVIEW_DESIGN_W);
    };
    update();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <aside className="welcomeAdminPreview" aria-label={t("admin.welcome.previewAria")}>
      <div className="welcomeAdminPreviewLabel">
        <span>{t("admin.welcome.previewLabel")}</span>
      </div>
      <p className="textMuted2 welcomeAdminPreviewHint">{t("admin.welcome.previewHint")}</p>
      <div className="welcomeAdminPreviewFrame">
        <div className="welcomeAdminPreviewStage" ref={stageRef}>
          <div
            className="welcomeAdminPreviewScaler"
            style={{ transform: `scale(${scale})`, height: PREVIEW_DESIGN_H }}
          >
            <WelcomePage
              brandName={brandName}
              screens={screens}
              rotateIntervalSec={rotateIntervalSec}
              previewMode
            />
          </div>
        </div>
      </div>
    </aside>
  );
}

export function WelcomeSettingsClient({
  restaurantId: restaurantIdProp,
  restaurantName: restaurantNameProp,
  embedded = false,
}: {
  restaurantId?: string;
  restaurantName?: string;
  embedded?: boolean;
} = {}) {
  const { t, locale } = useAdminLanguage();
  const [me, setMe] = React.useState<MeOk | null>(null);
  const [loadErr, setLoadErr] = React.useState<string | null>(null);
  const [saveErr, setSaveErr] = React.useState<string | null>(null);
  const [saveOk, setSaveOk] = React.useState<string | null>(null);
  const [healthErr, setHealthErr] = React.useState<string | null>(null);
  const [brokenExternalUrls, setBrokenExternalUrls] = React.useState<Array<{ url: string; status?: number; reason?: string }>>([]);
  const [healthCheckedAtIso, setHealthCheckedAtIso] = React.useState<string | null>(null);
  const [healthCheckedCount, setHealthCheckedCount] = React.useState<number | null>(null);
  const [healthChecking, setHealthChecking] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [uploadingKey, setUploadingKey] = React.useState<SlotTarget | null>(null);
  const [screens, setScreens] = React.useState<EditorScreen[]>(() => [emptyEditorScreen()]);
  const [rotateIntervalSec, setRotateIntervalSec] = React.useState(WELCOME_DEFAULT_ROTATE_INTERVAL_SEC);
  const [activeScreenIdx, setActiveScreenIdx] = React.useState(0);
  const [pageReady, setPageReady] = React.useState(false);
  const [welcomeLoading, setWelcomeLoading] = React.useState(true);
  const [menuPickerOpen, setMenuPickerOpen] = React.useState(false);
  const [menuPickerLoading, setMenuPickerLoading] = React.useState(false);
  const [menuPickerErr, setMenuPickerErr] = React.useState<string | null>(null);
  const [menuImages, setMenuImages] = React.useState<
    Array<{ menuItemId: string; imageUrl: string; name: string; fromPos: boolean }>
  >([]);
  const [menuItemPhotos, setMenuItemPhotos] = React.useState<Record<string, MenuItemPhotoRef>>({});
  const [pickerTarget, setPickerTarget] = React.useState<SlotTarget>({ screenIdx: 0, slotIdx: 0 });
  const [fetchedRestaurantName, setFetchedRestaurantName] = React.useState<string | null>(null);
  const pickerTargetRef = React.useRef<SlotTarget>({ screenIdx: 0, slotIdx: 0 });

  /** Po úpravě uživatele nepřepisovat starým načtením z API (race → „vrací se změny“). */
  const dirtyRef = React.useRef(false);
  const welcomeLoadGenRef = React.useRef(0);

  const ridFromProp = restaurantIdProp?.trim() || "";
  const rid = ridFromProp || (me?.ok ? me.activeRestaurantId : null);
  const brandName =
    (restaurantNameProp?.trim() || fetchedRestaurantName?.trim() || "").trim() || t("admin.welcome.brandFallback");
  const canEdit =
    me?.ok &&
    (me.session.globalRole === "SUPER_ADMIN" ||
      (rid ? me.memberships.some((m) => m.restaurantId === rid && m.role === "RESTAURANT_ADMIN") : false));

  const safeActiveIdx = Math.min(Math.max(0, activeScreenIdx), Math.max(0, screens.length - 1));
  const activeScreen = screens[safeActiveIdx] ?? emptyEditorScreen();
  const activeImageUrls = activeScreen.imageUrls;
  const activeLayoutPreset = activeScreen.layoutPreset;

  const markDirty = React.useCallback(() => {
    dirtyRef.current = true;
    setSaveOk(null);
  }, []);

  const applyWelcomePayload = React.useCallback((j: WelcomePayload, force = false) => {
    if (j.menuItemPhotos) setMenuItemPhotos((prev) => ({ ...prev, ...j.menuItemPhotos }));
    if (!force && dirtyRef.current) return;
    const nextScreens = normalizePayloadToEditorScreens(j);
    setScreens(nextScreens);
    setRotateIntervalSec(parseWelcomeRotateIntervalSec(j.rotateIntervalSec));
    setActiveScreenIdx((idx) => Math.min(idx, Math.max(0, nextScreens.length - 1)));
  }, []);

  React.useEffect(() => {
    void (async () => {
      setLoadErr(null);
      try {
        const meR = await fetch("/api/admin/me", { cache: "no-store", credentials: "same-origin" });
        const meJ = (await meR.json()) as MeOk | { ok: false };
        if (!meR.ok || !meJ.ok) {
          setLoadErr(t("admin.welcome.notLoggedIn"));
          setMe(null);
          setPageReady(true);
          setWelcomeLoading(false);
          return;
        }
        setMe(meJ);
        setPageReady(true);
        if (!ridFromProp && !meJ.activeRestaurantId?.trim()) {
          setLoadErr(t("admin.welcome.needSetup"));
          setWelcomeLoading(false);
        }
      } catch {
        setLoadErr(t("admin.welcome.networkErr"));
        setPageReady(true);
        setWelcomeLoading(false);
      }
    })();
  }, [ridFromProp, t]);

  React.useEffect(() => {
    const active = rid?.trim() ?? "";
    if (!active) return;

    const gen = ++welcomeLoadGenRef.current;
    setWelcomeLoading(true);
    void (async () => {
      try {
        const r = await fetch(`/api/admin/restaurants/${encodeURIComponent(active)}/welcome`, {
          cache: "no-store",
          credentials: "same-origin",
        });
        const j = (await r.json()) as WelcomePayload;
        if (gen !== welcomeLoadGenRef.current) return;
        if (!r.ok || !j.ok) {
          setLoadErr(j.error ?? t("admin.welcome.loadFailed"));
          return;
        }
        applyWelcomePayload(j);
      } catch {
        if (gen === welcomeLoadGenRef.current) setLoadErr(t("admin.welcome.loadNetworkErr"));
      } finally {
        if (gen === welcomeLoadGenRef.current) setWelcomeLoading(false);
      }
    })();
  }, [rid, applyWelcomePayload, t]);

  React.useEffect(() => {
    const active = rid?.trim() ?? "";
    if (!active || restaurantNameProp?.trim()) return;
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`/api/admin/restaurants/${encodeURIComponent(active)}`, {
          cache: "no-store",
          credentials: "same-origin",
        });
        const j = (await r.json()) as { ok?: boolean; restaurant?: { name?: string } };
        if (cancelled || !r.ok || !j.ok) return;
        const n = String(j.restaurant?.name ?? "").trim();
        if (n) setFetchedRestaurantName(n);
      } catch {
        /* náhled použije fallback */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rid, restaurantNameProp]);

  const runHealthCheck = React.useCallback(async () => {
    if (!rid) return;
    setHealthChecking(true);
    setHealthErr(null);
    try {
      const r = await fetch(`/api/admin/restaurants/${encodeURIComponent(rid)}/welcome/health`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const j = (await r.json()) as {
        ok?: boolean;
        broken?: Array<{ url?: string; status?: number; reason?: string }>;
        checkedCount?: number;
        error?: string;
      };
      if (!r.ok || !j.ok) {
        setHealthErr(j.error ?? t("admin.welcome.healthErr"));
        setBrokenExternalUrls([]);
        setHealthCheckedAtIso(new Date().toISOString());
        setHealthCheckedCount(null);
        return;
      }
      const broken = Array.isArray(j.broken)
        ? j.broken
            .map((x) => ({ url: String(x.url ?? ""), status: x.status, reason: x.reason }))
            .filter((x) => x.url)
        : [];
      setBrokenExternalUrls(broken);
      setHealthCheckedAtIso(new Date().toISOString());
      setHealthCheckedCount(typeof j.checkedCount === "number" ? j.checkedCount : null);
    } catch {
      setHealthErr(t("admin.welcome.healthNetworkErr"));
      setBrokenExternalUrls([]);
      setHealthCheckedAtIso(new Date().toISOString());
      setHealthCheckedCount(null);
    } finally {
      setHealthChecking(false);
    }
  }, [rid, t]);

  const setUrlAt = (slotIdx: number, val: string) => {
    markDirty();
    const screenIdx = safeActiveIdx;
    setScreens((prev) => {
      const next = [...prev];
      const cur = next[screenIdx] ?? emptyEditorScreen();
      const urls = [...cur.imageUrls];
      while (urls.length <= slotIdx) urls.push("");
      urls[slotIdx] = val;
      next[screenIdx] = { ...cur, imageUrls: urls };
      return next;
    });
  };

  const previewScreens = React.useMemo(
    () =>
      screens.map((s) => ({
        layoutPreset: s.layoutPreset,
        imageUrls: resolvePreviewUrlsForScreen(s.imageUrls, menuItemPhotos),
      })),
    [screens, menuItemPhotos],
  );

  const uniqueSavedUrls = React.useMemo(
    () => uniqueWelcomeImageUrls(cleanedUrlsFromEditor(activeImageUrls)),
    [activeImageUrls],
  );
  const duplicateRowMsgs = React.useMemo(() => findDuplicateUrlRows(activeImageUrls, t), [activeImageUrls, t]);
  const layoutNeeds = welcomeLayoutVisibleSlotCount(activeLayoutPreset);
  const layoutInsufficient =
    uniqueSavedUrls.length > 0 && uniqueSavedUrls.length < layoutNeeds && duplicateRowMsgs.length === 0;
  const layoutWarnMsg = layoutInsufficient
    ? t("admin.welcome.layoutInsufficient", {
        label: t(welcomeLayoutLabelKey(activeLayoutPreset)),
        need: layoutNeeds,
        count: uniqueSavedUrls.length,
      })
    : null;

  const persistWelcome = React.useCallback(
    async (
      screensToSave: WelcomeScreenConfig[],
      intervalSec: number,
      opts?: { silent?: boolean },
    ): Promise<boolean> => {
      if (!rid || !canEdit) return false;
      const busy = saving || uploadingKey != null;
      if (busy && !opts?.silent) return false;

      if (!opts?.silent) {
        setSaving(true);
        setSaveErr(null);
        setSaveOk(null);
      }
      try {
        const r = await fetch(`/api/admin/restaurants/${encodeURIComponent(rid)}/welcome`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            screens: screensToSave,
            rotateIntervalSec: parseWelcomeRotateIntervalSec(intervalSec),
          }),
        });
        const j = (await r.json()) as WelcomePayload;
        if (!r.ok || !j.ok) {
          setSaveErr(j.error ?? t("admin.welcome.saveFailed"));
          return false;
        }
        applyWelcomePayload(j, true);
        dirtyRef.current = false;

        const rejected = Array.isArray(j.rejectedUrls) ? j.rejectedUrls.filter(Boolean) : [];
        if (rejected.length > 0) {
          const preview = rejected.slice(0, 2).join(" · ");
          setSaveErr(
            t("admin.welcome.rejectedUrls", {
              count: rejected.length,
              preview: `${preview}${rejected.length > 2 ? "…" : ""}`,
            }),
          );
          return false;
        }
        setSaveOk(opts?.silent ? t("admin.welcome.savedUploaded") : t("admin.welcome.saved"));
        return true;
      } catch {
        setSaveErr(t("admin.welcome.saveNetworkErr"));
        return false;
      } finally {
        if (!opts?.silent) setSaving(false);
      }
    },
    [rid, canEdit, saving, uploadingKey, applyWelcomePayload, t],
  );

  const openMenuPicker = React.useCallback(
    async (slotIdx: number | null) => {
      if (!rid || !canEdit) return;
      const screenIdx = safeActiveIdx;
      const urls = screens[screenIdx]?.imageUrls ?? editorImageSlots([]);
      const targetSlot = resolvePickerTargetIdx(slotIdx, urls);
      const target: SlotTarget = { screenIdx, slotIdx: targetSlot };
      pickerTargetRef.current = target;
      setPickerTarget(target);
      setMenuPickerOpen(true);
      setMenuPickerErr(null);
      setMenuPickerLoading(true);
      try {
        const r = await fetch(`/api/admin/menu/images?restaurantId=${encodeURIComponent(rid)}`, {
          cache: "no-store",
          credentials: "same-origin",
        });
        const j = (await r.json()) as {
          ok?: boolean;
          images?: Array<{ menuItemId?: string; imageUrl?: string; name?: string; source?: string }>;
          error?: string;
        };
        if (!r.ok || !j.ok || !Array.isArray(j.images)) {
          setMenuPickerErr(j.error ?? t("admin.welcome.pickerLoadErr"));
          setMenuImages([]);
          return;
        }
        const cleaned = j.images
          .map((x) => ({
            menuItemId: String(x.menuItemId ?? "").trim(),
            imageUrl: String(x.imageUrl ?? "").trim(),
            name: String(x.name ?? "").trim(),
            fromPos: x.source === "pos",
          }))
          .filter((x) => x.menuItemId && x.imageUrl);
        setMenuImages(cleaned);
      } catch {
        setMenuPickerErr(t("admin.welcome.pickerNetworkErr"));
        setMenuImages([]);
      } finally {
        setMenuPickerLoading(false);
      }
    },
    [canEdit, rid, screens, safeActiveIdx, t],
  );

  const applyPickedMenuImage = React.useCallback(
    (img: { menuItemId: string; imageUrl: string; name: string }) => {
      const menuItemId = img.menuItemId.trim();
      if (!menuItemId || !img.imageUrl.trim()) return;
      const trimmed = welcomeMenuItemRef(menuItemId);
      setMenuItemPhotos((prev) => ({ ...prev, [menuItemId]: { imageUrl: img.imageUrl.trim(), name: img.name } }));
      const { screenIdx, slotIdx } = pickerTargetRef.current;

      setScreens((prev) => {
        const next = [...prev];
        const cur = next[screenIdx] ?? emptyEditorScreen();
        const urls = [...cur.imageUrls];
        const dupAt = urls.findIndex((u, i) => i !== slotIdx && u.trim() === trimmed);
        if (dupAt >= 0) {
          setSaveErr(
            t("admin.welcome.pickerDup", {
              id: img.name || menuItemId,
              row: dupAt + 1,
            }),
          );
          return prev;
        }
        while (urls.length <= slotIdx) urls.push("");
        urls[slotIdx] = trimmed;
        next[screenIdx] = { ...cur, imageUrls: editorImageSlots(urls) };
        setSaveErr(null);
        void persistWelcome(screensForSave(next), rotateIntervalSec, { silent: true });
        return next;
      });

      markDirty();
      setMenuPickerOpen(false);
    },
    [markDirty, persistWelcome, rotateIntervalSec, t],
  );

  const resizeScreens = (rawCount: number) => {
    markDirty();
    const n = Math.max(1, Math.min(WELCOME_MAX_SCREENS, Math.round(Number(rawCount)) || 1));
    setScreens((prev) => {
      if (n === prev.length) return prev;
      if (n < prev.length) return prev.slice(0, n);
      const next = [...prev];
      while (next.length < n) {
        const last = next[next.length - 1];
        next.push(emptyEditorScreen(last?.layoutPreset ?? "mosaic"));
      }
      return next;
    });
    setActiveScreenIdx((idx) => Math.min(idx, n - 1));
  };

  const addScreen = () => {
    if (screens.length >= WELCOME_MAX_SCREENS) return;
    resizeScreens(screens.length + 1);
    setActiveScreenIdx(screens.length);
  };

  const removeScreen = () => {
    if (screens.length <= 1) return;
    resizeScreens(screens.length - 1);
  };

  const addSlot = () => {
    markDirty();
    const screenIdx = safeActiveIdx;
    setScreens((prev) => {
      const next = [...prev];
      const cur = next[screenIdx] ?? emptyEditorScreen();
      if (cur.imageUrls.length >= WELCOME_MAX_URLS_PER_SCREEN) return prev;
      next[screenIdx] = { ...cur, imageUrls: [...cur.imageUrls, ""] };
      return next;
    });
  };

  const removeSlot = (slotIdx: number) => {
    markDirty();
    const screenIdx = safeActiveIdx;
    setScreens((prev) => {
      const next = [...prev];
      const cur = next[screenIdx] ?? emptyEditorScreen();
      next[screenIdx] = {
        ...cur,
        imageUrls: editorImageSlots(cur.imageUrls.filter((_, i) => i !== slotIdx)),
      };
      return next;
    });
  };

  const onUpload = async (slotIdx: number, file: File | null) => {
    if (!file || !rid || !canEdit) return;
    if (isWelcomeUploadTooLarge(file.size)) {
      setSaveErr(fileTooLargeMessage(t, file.size));
      return;
    }
    const screenIdx = safeActiveIdx;
    setSaveErr(null);
    setSaveOk(null);
    setUploadingKey({ screenIdx, slotIdx });
    const fd = new FormData();
    fd.set("file", file);
    try {
      const r = await fetch(`/api/admin/restaurants/${encodeURIComponent(rid)}/welcome/upload`, {
        method: "POST",
        credentials: "same-origin",
        body: fd,
      });
      const raw = await r.text();
      let j: { ok?: boolean; imageUrl?: string; error?: string } = {};
      if (raw.trim()) {
        try {
          j = JSON.parse(raw) as typeof j;
        } catch {
          setSaveErr(messageFromWelcomeUploadFailure(t, r, raw, file.size));
          return;
        }
      }
      if (!r.ok || !j.ok || !j.imageUrl) {
        setSaveErr(j.error ?? messageFromWelcomeUploadFailure(t, r, raw, file.size));
        return;
      }
      const imageUrl = j.imageUrl;
      let nextScreens: EditorScreen[] | null = null;
      setScreens((prev) => {
        nextScreens = prev.map((s, i) => {
          if (i !== screenIdx) return s;
          const urls = [...s.imageUrls];
          while (urls.length <= slotIdx) urls.push("");
          urls[slotIdx] = imageUrl;
          return { ...s, imageUrls: editorImageSlots(urls) };
        });
        return nextScreens;
      });
      markDirty();
      if (nextScreens) {
        await persistWelcome(screensForSave(nextScreens), rotateIntervalSec, { silent: true });
      }
    } catch {
      setSaveErr(
        isWelcomeUploadTooLarge(file.size)
          ? fileTooLargeMessage(t, file.size)
          : t("admin.welcome.uploadNetworkErr"),
      );
    } finally {
      setUploadingKey(null);
    }
  };

  const onSave = async () => {
    await persistWelcome(screensForSave(screens), rotateIntervalSec);
  };

  const onLayoutChange = (preset: WelcomeLayoutPreset) => {
    markDirty();
    const screenIdx = safeActiveIdx;
    setScreens((prev) => {
      const next = [...prev];
      const cur = next[screenIdx] ?? emptyEditorScreen();
      next[screenIdx] = { ...cur, layoutPreset: preset };
      return next;
    });
  };

  const onIntervalChange = (raw: string) => {
    markDirty();
    setRotateIntervalSec(parseWelcomeRotateIntervalSec(raw));
  };

  if (!pageReady) {
    return (
      <div className={embedded ? undefined : "adminPage"}>
        <p className="textMuted2">{t("admin.welcome.loading")}</p>
      </div>
    );
  }

  const formBusy = saving || uploadingKey != null;
  const Root = embedded ? "div" : "main";
  const layoutRadioName = `wl-${safeActiveIdx}`;

  return (
    <Root className={embedded ? undefined : "adminPage"}>
      {embedded ? null : (
        <>
          <h1 style={{ margin: "0 0 8px", fontSize: "1.5rem" }}>{t("admin.welcome.title")}</h1>
          <p className="textMuted2" style={{ margin: "0 0 12px", maxWidth: 720 }}>
            {t("admin.welcome.intro")}
          </p>
          <p className="textMuted2" style={{ margin: "0 0 20px", maxWidth: 720, lineHeight: 1.55 }}>
            {t("admin.welcome.intro2")}
          </p>
        </>
      )}
      {embedded ? (
        <p className="textMuted2" style={{ margin: "0 0 16px", maxWidth: 720, lineHeight: 1.55 }}>
          {t("admin.welcome.introEmbedded")}
        </p>
      ) : null}

      <div style={{ marginBottom: 16, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="chip" disabled={!rid || healthChecking} onClick={() => void runHealthCheck()}>
          {healthChecking ? t("admin.welcome.healthChecking") : t("admin.welcome.healthCheck")}
        </button>
        {healthCheckedAtIso ? (
          <span className="textMuted2" style={{ fontSize: 12 }}>
            {t("admin.welcome.healthLastCheck", {
              when: new Date(healthCheckedAtIso).toLocaleString(localeTag(locale)),
            })}
          </span>
        ) : null}
      </div>

      {brokenExternalUrls.length > 0 ? (
        <p role="alert" style={{ color: "#fde68a", marginBottom: 16, maxWidth: 720, lineHeight: 1.55 }}>
          {t("admin.welcome.healthBroken", { count: brokenExternalUrls.length })}{" "}
          <span className="textMuted2" style={{ display: "block", marginTop: 6 }}>
            {brokenExternalUrls
              .slice(0, 3)
              .map((x) => x.url)
              .join(" • ")}
            {brokenExternalUrls.length > 3 ? "…" : ""}
          </span>
        </p>
      ) : healthErr ? (
        <p role="alert" style={{ color: "#fecaca", marginBottom: 16, maxWidth: 720 }}>
          {healthErr}
        </p>
      ) : healthCheckedCount != null && healthCheckedAtIso ? (
        <p style={{ color: "#86efac", marginBottom: 16, maxWidth: 720, fontSize: 14 }}>
          {healthCheckedCount === 0
            ? t("admin.welcome.healthNone")
            : t("admin.welcome.healthOk", { count: healthCheckedCount })}
        </p>
      ) : null}

      {loadErr ? (
        <p role="alert" style={{ color: "#fecaca", marginBottom: 16 }}>
          {loadErr}
        </p>
      ) : null}

      {duplicateRowMsgs.length > 0 ? (
        <p role="alert" style={{ color: "#fecaca", marginBottom: 16, maxWidth: 720, lineHeight: 1.55 }}>
          {t("admin.welcome.dupHint", { details: duplicateRowMsgs.join(". ") })}
        </p>
      ) : null}
      {layoutWarnMsg ? (
        <p role="alert" style={{ color: "#fde68a", marginBottom: 16, maxWidth: 720, lineHeight: 1.55 }}>
          {layoutWarnMsg}
        </p>
      ) : null}

      {welcomeLoading ? (
        <p className="textMuted2" style={{ marginBottom: 16 }}>
          {t("admin.welcome.loadingPhotos")}
        </p>
      ) : null}

      {!canEdit && me?.ok && rid ? (
        <p className="textMuted2" style={{ marginBottom: 16 }}>
          {t("admin.welcome.readOnly")}
        </p>
      ) : null}

      <div className="welcomeAdminEditorLayout" style={{ opacity: welcomeLoading ? 0.65 : 1 }}>
        <section style={{ display: "grid", gap: 20, minWidth: 0 }}>
          <div>
            <span style={{ display: "block", fontWeight: 700, marginBottom: 8 }}>{t("admin.welcome.screensTitle")}</span>
            <label style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <span className="textMuted2" style={{ fontSize: 13 }}>
                {t("admin.welcome.screenCount")}
              </span>
              <input
                className="chip"
                type="number"
                min={1}
                max={WELCOME_MAX_SCREENS}
                step={1}
                value={screens.length}
                disabled={!canEdit || formBusy}
                onChange={(e) => resizeScreens(Number(e.target.value))}
                style={{ width: 72, padding: "8px 10px", boxSizing: "border-box" }}
              />
              <button
                type="button"
                className="chip"
                disabled={!canEdit || formBusy || screens.length >= WELCOME_MAX_SCREENS}
                onClick={addScreen}
              >
                {t("admin.welcome.addScreen")}
              </button>
              <button
                type="button"
                className="chip"
                disabled={!canEdit || formBusy || screens.length <= 1}
                onClick={removeScreen}
              >
                {t("admin.welcome.removeScreen")}
              </button>
            </label>
            <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
              {screens.map((_, idx) => (
                <button
                  key={`screen-tab-${idx}`}
                  type="button"
                  className="chip"
                  aria-pressed={idx === safeActiveIdx}
                  disabled={formBusy}
                  onClick={() => setActiveScreenIdx(idx)}
                  style={
                    idx === safeActiveIdx
                      ? { borderColor: "rgba(255,255,255,0.35)", background: "rgba(255,255,255,0.1)" }
                      : undefined
                  }
                >
                  {t("admin.welcome.screenTab", { n: idx + 1 })}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span style={{ display: "block", fontWeight: 700, marginBottom: 8 }}>{t("admin.welcome.intervalTitle")}</span>
            <p className="textMuted2" style={{ margin: "0 0 8px", fontSize: 13, lineHeight: 1.45, maxWidth: 520 }}>
              {t("admin.welcome.intervalHint")}
            </p>
            <label style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <input
                className="chip"
                type="number"
                min={5}
                max={120}
                step={1}
                value={rotateIntervalSec}
                disabled={!canEdit || formBusy}
                onChange={(e) => onIntervalChange(e.target.value)}
                style={{ width: 88, padding: "8px 10px", boxSizing: "border-box" }}
              />
              <span className="textMuted2" style={{ fontSize: 13 }}>
                {t("admin.welcome.intervalUnit")}
              </span>
            </label>
          </div>

          <div>
            <span style={{ display: "block", fontWeight: 700, marginBottom: 8 }}>{t("admin.welcome.layoutTitle")}</span>
            <label style={{ display: "flex", gap: 10, alignItems: "center", cursor: canEdit ? "pointer" : "not-allowed" }}>
              <input
                type="radio"
                name={layoutRadioName}
                checked={activeLayoutPreset === "mosaic"}
                disabled={!canEdit || formBusy}
                onChange={() => onLayoutChange("mosaic")}
              />
              {t("admin.welcome.layout.mosaic")}
            </label>
            <label
              style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, cursor: canEdit ? "pointer" : "not-allowed" }}
            >
              <input
                type="radio"
                name={layoutRadioName}
                checked={activeLayoutPreset === "split_half"}
                disabled={!canEdit || formBusy}
                onChange={() => onLayoutChange("split_half")}
              />
              {t("admin.welcome.layout.splitHalf")}
            </label>
            <label
              style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, cursor: canEdit ? "pointer" : "not-allowed" }}
            >
              <input
                type="radio"
                name={layoutRadioName}
                checked={activeLayoutPreset === "grid_four"}
                disabled={!canEdit || formBusy}
                onChange={() => onLayoutChange("grid_four")}
              />
              {t("admin.welcome.layout.gridFour")}
            </label>
            <label
              style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, cursor: canEdit ? "pointer" : "not-allowed" }}
            >
              <input
                type="radio"
                name={layoutRadioName}
                checked={activeLayoutPreset === "fade"}
                disabled={!canEdit || formBusy}
                onChange={() => onLayoutChange("fade")}
              />
              {t("admin.welcome.layout.fade")}
            </label>
          </div>

          <div>
            <span style={{ display: "block", fontWeight: 700, marginBottom: 8 }}>{t("admin.welcome.screenImagesTitle")}</span>
            {activeImageUrls.every((u) => !String(u ?? "").trim()) ? (
              <p className="textMuted2" style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.45 }}>
                {t("admin.welcome.imagesEmpty")}
              </p>
            ) : null}
            <div style={{ display: "grid", gap: 10 }}>
              {activeImageUrls.map((url, idx) => {
                const linkedItemId = parseWelcomeMenuItemRef(url);
                const isUploading =
                  uploadingKey?.screenIdx === safeActiveIdx && uploadingKey?.slotIdx === idx;
                return (
                  <div
                    key={`slot-${safeActiveIdx}-${idx}`}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      alignItems: "center",
                      padding: "10px 12px",
                      borderRadius: 12,
                      border: "1px solid rgba(255,255,255,0.12)",
                      background: "rgba(255,255,255,0.03)",
                    }}
                  >
                    {linkedItemId != null ? (
                      <div style={{ flex: "1 1 200px", minWidth: 0, fontSize: 14, lineHeight: 1.4 }}>
                        <strong>{menuItemPhotos[linkedItemId]?.name || linkedItemId}</strong>
                        <div className="textMuted2" style={{ fontSize: 12 }}>
                          {menuItemPhotos[linkedItemId]
                            ? t("admin.welcome.menuItemLinked")
                            : t("admin.welcome.menuItemNoPhoto")}
                        </div>
                      </div>
                    ) : (
                      <input
                        className="chip"
                        style={{ padding: "8px 10px", flex: "1 1 200px", minWidth: 0, boxSizing: "border-box" }}
                        value={url}
                        disabled={!canEdit || formBusy}
                        placeholder={t("admin.welcome.urlPlaceholder")}
                        onChange={(e) => setUrlAt(idx, e.target.value)}
                      />
                    )}
                    <FilePickButton
                      className="chip"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={!canEdit || !rid || formBusy}
                      onFile={(f) => void onUpload(idx, f)}
                    >
                      {isUploading ? t("admin.welcome.uploading") : t("admin.welcome.upload")}
                    </FilePickButton>
                    <button
                      type="button"
                      className="chip"
                      disabled={!canEdit || !rid || formBusy}
                      onClick={() => void openMenuPicker(idx)}
                    >
                      {t("admin.welcome.pickFromMenu")}
                    </button>
                    <button type="button" className="chip" disabled={!canEdit || formBusy} onClick={() => removeSlot(idx)}>
                      {t("admin.welcome.removeRow")}
                    </button>
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="chip"
                disabled={!canEdit || activeImageUrls.length >= WELCOME_MAX_URLS_PER_SCREEN || formBusy}
                onClick={addSlot}
              >
                {t("admin.welcome.addRow")}
              </button>
              <button
                type="button"
                className="chip"
                disabled={!canEdit || !rid || formBusy}
                onClick={() => void openMenuPicker(null)}
              >
                {t("admin.welcome.pickFromMenuPhotos")}
              </button>
            </div>
          </div>

          {saveOk ? (
            <p role="status" style={{ color: "#bbf7d0", margin: 0 }}>
              {saveOk}
            </p>
          ) : null}
          {saveErr ? (
            <p role="alert" style={{ color: "#fecaca", margin: 0 }}>
              {saveErr}
            </p>
          ) : null}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btnPrimary" disabled={!canEdit || !rid || formBusy} onClick={() => void onSave()}>
              {saving ? t("admin.welcome.saving") : t("admin.welcome.save")}
            </button>
            <AdminChipLink href="/">{t("admin.welcome.openWelcome")}</AdminChipLink>
          </div>
        </section>

        <WelcomeLivePreview
          brandName={brandName}
          screens={previewScreens}
          rotateIntervalSec={rotateIntervalSec}
        />
      </div>

      {menuPickerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("admin.welcome.pickerAria")}
          onClick={() => setMenuPickerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 70,
            background: "rgba(0,0,0,0.55)",
            display: "grid",
            placeItems: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(980px, 100%)",
              maxHeight: "min(78vh, 820px)",
              overflow: "auto",
              borderRadius: 16,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(16,22,36,0.96)",
              boxShadow: "0 18px 60px rgba(0,0,0,0.55)",
              padding: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>{t("admin.welcome.pickerTitle")}</div>
                <div className="textMuted2" style={{ marginTop: 4, fontSize: 13 }}>
                  {t("admin.welcome.pickerHint", { n: pickerTarget.slotIdx + 1 })}
                </div>
              </div>
              <button type="button" className="chip" onClick={() => setMenuPickerOpen(false)}>
                {t("admin.welcome.pickerClose")}
              </button>
            </div>

            {menuPickerLoading ? <p className="textMuted2" style={{ marginTop: 12 }}>{t("admin.welcome.pickerLoading")}</p> : null}
            {menuPickerErr ? (
              <p role="alert" style={{ color: "#fecaca", marginTop: 12 }}>
                {menuPickerErr}
              </p>
            ) : null}
            {!menuPickerLoading && !menuPickerErr && menuImages.length === 0 ? (
              <p className="textMuted2" style={{ marginTop: 12 }}>
                {t("admin.welcome.pickerEmptyLead")}{" "}
                <a href={rid ? `/admin/restaurants/${encodeURIComponent(rid)}/menu` : "/admin/menu"}>
                  {t("admin.welcome.pickerMenuLink")}
                </a>
                .
              </p>
            ) : null}

            <div
              style={{
                marginTop: 12,
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))",
                gap: 10,
              }}
            >
              {menuImages.map((img) => (
                <button
                  key={`${img.menuItemId}-${img.imageUrl}`}
                  type="button"
                  onClick={() => applyPickedMenuImage(img)}
                  className="chip"
                  style={{
                    padding: 0,
                    overflow: "hidden",
                    borderRadius: 14,
                    border: "1px solid rgba(255,255,255,0.12)",
                    background: "rgba(255,255,255,0.03)",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                  title={img.imageUrl}
                >
                  <MenuItemPhoto
                    imageUrl={img.imageUrl}
                    seedId={img.menuItemId}
                    visible
                    className="menuItemMedia menuItemMedia--thumbPicker"
                  />
                  <div className="textMuted2" style={{ padding: "8px 10px", fontSize: 12 }}>
                    {img.name || img.menuItemId}
                    {img.fromPos ? (
                      <div style={{ marginTop: 2, fontSize: 11, color: "#fcd34d" }}>{t("admin.welcome.pickerFromPos")}</div>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </Root>
  );
}
