"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { MenuCategoryHoursEditor } from "../../components/admin/MenuCategoryHoursEditor";
import { FilePickButton } from "../../components/FilePickButton";
import { KioskAnchor } from "../../components/kiosk/KioskAnchor";
import { LanguageMenu } from "../../components/LanguageMenu";

import { MenuItemOrderModal } from "../../components/MenuItemOrderModal";
import { MenuItem, MenuItemBadgeMark, type MenuItemData } from "../../components/MenuItem";
import type { DotykackaMenuSection } from "../../lib/dotykacka/dotykackaMenuSections";
import type { RestaurantMenuSource } from "../../lib/menu/restaurantMenuSource";
import { applyMenuOverrides } from "../../lib/menu/applyMenuOverrides";
import { applyMenuItemBadges } from "../../lib/menu/applyMenuItemBadges";
import { applyMenuIngredientOverrides } from "../../lib/menu/applyMenuIngredientOverrides";
import { applyMenuTextOverrides } from "../../lib/menu/applyMenuTextOverrides";
import {
  anyTimedCategoryActive,
  isAlwaysScheduleSave,
  isCategoryVisibleWithExclusiveSchedule,
  type CategoryScheduleSave,
} from "../../lib/menu/categoryHours";
import { menuSectionCategoryKey } from "../../lib/menu/menuSectionKey";
import { EMPTY_MENU_OVERRIDES, menuOverridesFromApiJson, type MenuOverridesPayload } from "../../lib/menu/parseMenuOverrides";
import { MENU_ITEM_BADGE_KEYS, toggleMenuItemBadge, type MenuItemBadgeKey } from "../../lib/menu/menuItemBadges";
import { formatRestaurantLocalHhmm } from "../../lib/restaurantLocalTime";
import type { MenuTextOverridesForLocale } from "../../lib/menu/menuTextOverridesTypes";
import type { MenuIngredientOverridesForLocale } from "../../lib/menu/menuIngredientOverridesTypes";
import { usePosTableFields } from "../../components/DeviceTableProvider";
import { useLanguage } from "../../components/LanguageProvider";
import { useAdminLanguage } from "../../components/admin/AdminLanguageProvider";
import { localeTag } from "../../lib/i18n/messages";
import { useMenuCart, type MenuCartState } from "../../components/MenuCartProvider";
import { useOrders } from "../../components/OrdersProvider";
import { XpayQrDialog, type XpayKioskPayment } from "../../components/XpayQrDialog";
import { requestTableBillSyncBurst } from "../../lib/client/tableBillSync";
import {
  clearWebPrepaidPending,
  loadWebPrepaidPending,
  saveWebPrepaidPending,
  shouldUseWebPrepaidRedirect,
} from "../../lib/client/webPrepaidSession";
import { markStoryousSessionOrder, rememberStoryousOrderId } from "../../lib/client/storyousKioskSession";
import {
  buildDotykackaPosCustomizations,
  makeMenuCartLineKey,
} from "../../lib/menu/dotykackaLine";
import { buildStoryousPosAdditions } from "../../lib/storyous/orderAdditions";
import { buildOrderLineName, menuCartLineToSnapshot, orderLineUnitPriceCzk } from "../../lib/menu/orderLineLabel";
import {
  flushPendingPosQueue,
  hasPendingOrderConfirmed,
  POS_PENDING_ORDER_RESET,
  POS_QUEUE_ORDER_SENT,
  resetPendingOrderConfirmedState,
} from "../../lib/pos/pendingPosQueue";
import { postPosJsonData } from "../../lib/pos/postPosJson";
import { postPosJsonResilient } from "../../lib/pos/postPosJsonResilient";
import { buildDotykackaCustomizationAliasIndex, resolveDotykackaGroupLabel } from "../../lib/menu/dotykackaLabelMerge";
import { publicMenuUrlFromAdmin } from "../../lib/admin/publicMenuPreviewUrl";
import {
  getMenuUiOverridesFromCache,
  loadMenuUiOverrides,
  prefetchMenuUiOverrides,
  resetMenuUiOverridesCache,
  seedAllMenuUiOverridesCache,
  seedMenuUiOverridesCache,
  type MenuUiOverridesBundle,
} from "../../lib/menu/menuUiOverridesCache";
import { useMenuIdleRedirect } from "../../hooks/useMenuIdleRedirect";
import { shouldPauseMenuIdleRedirect } from "../../lib/kiosk/menuIdleRedirect";
import { useBrowserOnline } from "../../components/OnlineBanner";
import { MenuCartSessionSync } from "../../components/MenuCartSessionSync";

type DotykackaLabelOverrides = { groups: Record<string, string>; options: Record<string, string> };

function applyMenuUiBundle(bundle: MenuUiOverridesBundle): {
  text: MenuTextOverridesForLocale;
  ingredients: MenuIngredientOverridesForLocale;
  dotykacka: DotykackaLabelOverrides;
} {
  return {
    text: bundle.text,
    ingredients: { items: bundle.ingredients.items ?? {} },
    dotykacka: bundle.dotykacka,
  };
}

function formatCzk(value: number) {
  return `${value} Kč`;
}

function sectionHeading(sec: DotykackaMenuSection, t: (key: string) => string): string {
  if (sec.labelKey) {
    if (sec.name.trim()) return sec.name;
    return t(`menu.category.${sec.labelKey}`);
  }
  return sec.name;
}

/** Bezpečné `id` pro kotvu a scroll-spy (klíč kategorie z Dotykačky). */
function menuSectionDomId(catKey: string): string {
  const safe = catKey.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `menu-section-${safe}`;
}

type MenuBrowseClientProps = {
  sections: DotykackaMenuSection[];
  loadError: string | null;
  restaurantName: string;
  /** Jednoznačná provozovna pro úpravy / hosty (null jen při více provozovnách bez výběru kontextu). */
  restaurantId: string | null;
  /** `guest` = jen náhled pro zákazníky; `editor` = nástroje úprav (stránka /admin/menu). */
  menuVariant?: "guest" | "editor";
  /** SSR z `/menu` — skryté položky a pořadí bez čekání na `/api/menu/overrides`. */
  initialMenuOverrides?: MenuOverridesPayload;
  /** SSR překlady / ingredience / Dotyka labels — bez druhého vykreslení menu. */
  initialMenuUi?: {
    locale: string;
    text: MenuTextOverridesForLocale;
    ingredients: MenuIngredientOverridesForLocale;
    dotykacka: DotykackaLabelOverrides | null;
  };
  /** SSR prefetch všech jazyků — okamžité přepínání vlajky bez HTTP. */
  initialMenuUiByLocale?: Record<string, MenuUiOverridesBundle>;
  /** Náhled z administrace (`/menu?from=admin`) — zobrazit návrat do admin sekce. */
  adminPreview?: boolean;
  /** Zdroj jídel a cen — Storyous má přednost před Dotykačkou. */
  menuSource?: RestaurantMenuSource | null;
};

function posRefreshCopy(
  source: RestaurantMenuSource | null | undefined,
  tAdminUi: (key: string, vars?: Record<string, string | number>) => string,
) {
  if (source === "storyous") {
    return {
      button: tAdminUi("admin.editor.refresh.storyous"),
      title: tAdminUi("admin.editor.refresh.storyousTitle"),
      fail: tAdminUi("admin.editor.refresh.storyousFail"),
      prefetchFail: (err: string) => tAdminUi("admin.editor.refresh.storyousPrefetchFail", { err }),
    };
  }
  if (source === "dotykacka") {
    return {
      button: tAdminUi("admin.editor.refresh.dotykacka"),
      title: tAdminUi("admin.editor.refresh.dotykackaTitle"),
      fail: tAdminUi("admin.editor.refresh.dotykackaFail"),
      prefetchFail: (err: string) => tAdminUi("admin.editor.refresh.dotykackaPrefetchFail", { err }),
    };
  }
  return {
    button: tAdminUi("admin.editor.refresh.pos"),
    title: tAdminUi("admin.editor.refresh.posTitle"),
    fail: tAdminUi("admin.editor.refresh.posFail"),
    prefetchFail: (err: string) => tAdminUi("admin.editor.refresh.posPrefetchFail", { err }),
  };
}

type EditorStatus = { canEdit: boolean; reason?: string };

function applyDotykackaLabelOverridesToItem(
  item: MenuItemData,
  ov: DotykackaLabelOverrides | null,
  aliasIndex: Map<string, string[]>,
): MenuItemData {
  if (!ov) return item;
  const groups = item.dotykackaCustomizationGroups;
  if (!groups || groups.length === 0) return item;
  const mapped = groups.map((g) => {
    const gid = String(g.customizationId ?? "").trim();
    const resolved = gid ? resolveDotykackaGroupLabel(ov.groups, gid, aliasIndex) : undefined;
    const sectionLabel = resolved ?? g.sectionLabel;
    const options = (g.options ?? []).map((o) => {
      const oid = String(o.productId ?? "").trim();
      const label = oid && ov.options[oid] ? ov.options[oid]! : o.label;
      return label === o.label ? o : { ...o, label };
    });
    const optionsChanged = (g.options ?? []).some((o, i) => options[i] !== o);
    return sectionLabel === g.sectionLabel && !optionsChanged ? g : { ...g, sectionLabel, options };
  });
  const groupsChanged = groups.some((g, i) => mapped[i] !== g);
  return groupsChanged ? { ...item, dotykackaCustomizationGroups: mapped } : item;
}

export function MenuBrowseClient({
  sections,
  loadError,
  restaurantName,
  restaurantId,
  menuVariant = "guest",
  initialMenuOverrides,
  initialMenuUi,
  initialMenuUiByLocale,
  adminPreview = false,
  menuSource = null,
}: MenuBrowseClientProps) {
  const { cart, setCart } = useMenuCart();
  const cartHasItems = Object.keys(cart).length > 0;
  const pauseIdleRedirect = shouldPauseMenuIdleRedirect({
    adminPreview,
    menuVariant,
    cartHasItems,
  });
  useMenuIdleRedirect({ pause: pauseIdleRedirect });
  const router = useRouter();
  const online = useBrowserOnline();
  const {
    posTableFields,
    tableId,
    tableLabel: tableLabelDisplay,
    pairingCode,
    pairingExpiresAtIso,
    needsPairing,
    webPrepaidGuest,
    setGuestTable,
    restaurantName: boundRestaurantName,
    requirePrepaidOrder,
  } = usePosTableFields();
  const displayRestaurantName = (!adminPreview && boundRestaurantName?.trim()) || restaurantName;
  const { locale, t, availableLocales } = useLanguage();
  const { t: tAdminUi, locale: adminLocale } = useAdminLanguage();
  const menuLocale = (locale === "cs" || locale === "en" || locale === "ko" ? locale : "cs") as "cs" | "en" | "ko";
  const [added, setAdded] = React.useState<string | null>(null);
  // Pravý sloupec košíku držíme otevřený, ať je pořád vidět, co se bude objednávat.
  const [cartOpen, setCartOpen] = React.useState(true);
  const [orderConfirmedOpen, setOrderConfirmedOpen] = React.useState(false);
  const [orderPosErrorKey, setOrderPosErrorKey] = React.useState<string | null>(null);
  /** Doplňující text ze serveru (např. chyba Dotykačky), zobrazí se pod překladem `orderPosErrorKey`. */
  const [orderPosErrorDetail, setOrderPosErrorDetail] = React.useState<string | null>(null);
  const [orderConfirmLoading, setOrderConfirmLoading] = React.useState(false);
  const [cartPendingModal, setCartPendingModal] = React.useState<MenuCartState | null>(null);
  const [customizeItem, setCustomizeItem] = React.useState<MenuItemData | null>(null);
  const [prepaidTipPct, setPrepaidTipPct] = React.useState<0 | 5 | 10 | 15>(0);
  const [prepaidPayment, setPrepaidPayment] = React.useState<XpayKioskPayment | null>(null);
  const [guestTableDraft, setGuestTableDraft] = React.useState("");
  const prepaidClientRequestIdRef = React.useRef<string | null>(null);
  const orderPosErrRef = React.useRef<string | null>(null);
  const hasPendingOrderRef = React.useRef(false);
  const cartRef = React.useRef<HTMLElement | null>(null);
  const { addOrder } = useOrders();
  const prepaidCheckout = Boolean(requirePrepaidOrder && !adminPreview);

  const [overrides, setOverrides] = React.useState<MenuOverridesPayload>(() =>
    initialMenuOverrides ?? EMPTY_MENU_OVERRIDES,
  );
  const overridesRestaurantRef = React.useRef(restaurantId);
  const hiddenSet = React.useMemo(() => new Set<string>(overrides.hiddenItemIds ?? []), [overrides.hiddenItemIds]);
  const hiddenCategorySet = React.useMemo(
    () => new Set<string>(overrides.hiddenCategoryKeys ?? []),
    [overrides.hiddenCategoryKeys],
  );
  const [textOverrides, setTextOverrides] = React.useState<MenuTextOverridesForLocale>(
    () => initialMenuUi?.text ?? { items: {}, categories: {} },
  );
  const [ingredientOverrides, setIngredientOverrides] = React.useState<MenuIngredientOverridesForLocale>(
    () => initialMenuUi?.ingredients ?? { items: {} },
  );
  const [dotykackaLabelOverrides, setDotykackaLabelOverrides] = React.useState<DotykackaLabelOverrides | null>(
    () => initialMenuUi?.dotykacka ?? null,
  );
  const initialMenuUiLocale = initialMenuUi?.locale ?? null;
  /** První paint má SSR data — další přepnutí jazyka (i zpět na výchozí) vždy fetchneme. */
  const usedInitialMenuUiRef = React.useRef(false);
  const menuUiCacheRestaurantRef = React.useRef<string | null>(null);
  const dotykackaCustomizationAliasIndex = React.useMemo(
    () => buildDotykackaCustomizationAliasIndex(sections),
    [sections],
  );
  const [editorStatus, setEditorStatus] = React.useState<EditorStatus | null>(null);
  const [photoModal, setPhotoModal] = React.useState<MenuItemData | null>(null);
  const [photoUrlDraft, setPhotoUrlDraft] = React.useState("");
  const [photoSaving, setPhotoSaving] = React.useState(false);
  const [photoUploading, setPhotoUploading] = React.useState(false);
  const [photoUploadErr, setPhotoUploadErr] = React.useState<string | null>(null);
  const [menuEditorErr, setMenuEditorErr] = React.useState<string | null>(null);
  const [dotykackaRefreshLoading, setDotykackaRefreshLoading] = React.useState(false);
  const [dotykackaRefreshMsg, setDotykackaRefreshMsg] = React.useState<string | null>(null);
  const [menuImagesHealthErr, setMenuImagesHealthErr] = React.useState<string | null>(null);
  const [brokenMenuImageUrls, setBrokenMenuImageUrls] = React.useState<Array<{ url: string; status?: number; reason?: string }>>([]);
  const [menuImagesHealthCheckedAtIso, setMenuImagesHealthCheckedAtIso] = React.useState<string | null>(null);
  const [menuImagesHealthCheckedCount, setMenuImagesHealthCheckedCount] = React.useState<number | null>(null);
  const [orderSavingKey, setOrderSavingKey] = React.useState<string | null>(null);
  const [activeCategoryKey, setActiveCategoryKey] = React.useState<string | null>(null);
  /** Null do mountu — host SSR ukáže všechny časové sekce (stejný DOM), pak tick schová mimo okno. */
  const [nowHhmm, setNowHhmm] = React.useState<string | null>(null);

  React.useEffect(() => {
    const tick = () => setNowHhmm(formatRestaurantLocalHhmm());
    tick();
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, []);

  React.useEffect(() => {
    if (!restaurantId) return;
    // `/menu` already fetched overrides on the server; avoid a duplicate no-store request on first paint.
    if (initialMenuOverrides) return;
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`/api/menu/overrides?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
        const j = (await r.json()) as {
          ok?: boolean;
          images?: Record<string, string>;
          orderByCategory?: Record<string, string[]>;
          hiddenItemIds?: string[];
          hiddenCategoryKeys?: string[];
          categoryHours?: unknown;
          alwaysVisibleCategoryKeys?: unknown;
          itemBadges?: unknown;
        };
        if (cancelled || !r.ok || !j.ok) return;
        setOverrides(menuOverridesFromApiJson(j));
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [restaurantId, initialMenuOverrides]);

  React.useEffect(() => {
    if (overridesRestaurantRef.current === restaurantId) return;
    overridesRestaurantRef.current = restaurantId;
    setOverrides(initialMenuOverrides ?? EMPTY_MENU_OVERRIDES);
  }, [restaurantId, initialMenuOverrides]);

  React.useEffect(() => {
    if (!restaurantId) {
      menuUiCacheRestaurantRef.current = null;
      usedInitialMenuUiRef.current = false;
      resetMenuUiOverridesCache(null);
      setTextOverrides({ items: {}, categories: {} });
      setIngredientOverrides({ items: {} });
      setDotykackaLabelOverrides(null);
      return;
    }
    if (menuUiCacheRestaurantRef.current !== restaurantId) {
      menuUiCacheRestaurantRef.current = restaurantId;
      usedInitialMenuUiRef.current = false;
      resetMenuUiOverridesCache(restaurantId);
    }
    if (initialMenuUiByLocale && Object.keys(initialMenuUiByLocale).length > 0) {
      seedAllMenuUiOverridesCache(restaurantId, initialMenuUiByLocale);
    } else if (initialMenuUi && initialMenuUiLocale) {
      seedMenuUiOverridesCache(restaurantId, initialMenuUiLocale, {
        text: initialMenuUi.text,
        ingredients: initialMenuUi.ingredients,
        dotykacka: initialMenuUi.dotykacka ?? { groups: {}, options: {} },
      });
    }
  }, [restaurantId, initialMenuUi, initialMenuUiLocale, initialMenuUiByLocale]);

  React.useEffect(() => {
    if (!restaurantId) return;
    const codes = availableLocales.map((l) => l.code);
    const timer = window.setTimeout(() => {
      prefetchMenuUiOverrides(codes);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [availableLocales, restaurantId]);

  React.useEffect(() => {
    if (!restaurantId) return;

    if (initialMenuUi && menuLocale === initialMenuUiLocale && !usedInitialMenuUiRef.current) {
      usedInitialMenuUiRef.current = true;
      return;
    }

    const cached = getMenuUiOverridesFromCache(menuLocale);
    if (cached) {
      const applied = applyMenuUiBundle(cached);
      setTextOverrides(applied.text);
      setIngredientOverrides(applied.ingredients);
      setDotykackaLabelOverrides(applied.dotykacka);
      return;
    }

    let cancelled = false;
    void (async () => {
      const bundle = await loadMenuUiOverrides(menuLocale);
      if (cancelled || !bundle) return;
      const applied = applyMenuUiBundle(bundle);
      setTextOverrides(applied.text);
      setIngredientOverrides(applied.ingredients);
      setDotykackaLabelOverrides(applied.dotykacka);
    })();
    return () => {
      cancelled = true;
    };
  }, [menuLocale, restaurantId, initialMenuUi, initialMenuUiLocale]);

  React.useEffect(() => {
    if (menuVariant !== "editor" || !restaurantId) {
      setEditorStatus(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const r = await fetch(`/api/admin/menu/editor-status?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
        const j = (await r.json()) as { ok?: boolean; canEdit?: boolean; reason?: string };
        if (cancelled) return;
        if (!r.ok) {
          setEditorStatus({ canEdit: false });
          return;
        }
        setEditorStatus({ canEdit: Boolean(j.canEdit), reason: j.reason });
      } catch {
        if (!cancelled) setEditorStatus({ canEdit: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [menuVariant, restaurantId]);

  const canEditMenu = menuVariant === "editor" && Boolean(restaurantId && editorStatus?.canEdit);

  const posRefresh = posRefreshCopy(menuSource, tAdminUi);

  const onRefreshDotykackaMenu = React.useCallback(async () => {
    if (!restaurantId || dotykackaRefreshLoading) return;
    setDotykackaRefreshMsg(null);
    setMenuEditorErr(null);
    setDotykackaRefreshLoading(true);
    const copy = posRefreshCopy(menuSource, tAdminUi);
    try {
      const r = await fetch("/api/admin/menu/refresh-from-dotykacka", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ bumpDevices: true, restaurantId }),
      });
      const j = (await r.json()) as {
        ok?: boolean;
        error?: string;
        sectionCount?: number;
        devicesNotified?: number;
        menuPrefetchOk?: boolean;
        menuPrefetchError?: string;
      };
      if (!r.ok || !j.ok) {
        setMenuEditorErr(j.error ?? copy.fail);
        return;
      }
      if (j.menuPrefetchOk === false) {
        setDotykackaRefreshMsg(copy.prefetchFail(j.menuPrefetchError ?? "?"));
      } else {
        const sec = typeof j.sectionCount === "number" ? j.sectionCount : "?";
        const dev = typeof j.devicesNotified === "number" ? j.devicesNotified : 0;
        setDotykackaRefreshMsg(
          tAdminUi("admin.editor.refreshOk", { sections: String(sec), devices: String(dev) }),
        );
      }
      router.refresh();
    } catch {
      setMenuEditorErr(copy.fail);
    } finally {
      setDotykackaRefreshLoading(false);
    }
  }, [restaurantId, dotykackaRefreshLoading, router, menuSource, tAdminUi]);

  React.useEffect(() => {
    if (menuVariant !== "editor" || !restaurantId || !editorStatus) return;
    if (!editorStatus.canEdit) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      void (async () => {
      setMenuImagesHealthErr(null);
      try {
        const r = await fetch(`/api/admin/menu/images-health?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
        const j = (await r.json()) as {
          ok?: boolean;
          broken?: Array<{ url?: string; status?: number; reason?: string }>;
          checkedCount?: number;
          error?: string;
        };
        if (cancelled) return;
        if (!r.ok || !j.ok) {
          setMenuImagesHealthErr(j.error ?? tAdminUi("admin.editor.imagesHealthErr"));
          setBrokenMenuImageUrls([]);
          setMenuImagesHealthCheckedAtIso(new Date().toISOString());
          setMenuImagesHealthCheckedCount(null);
          return;
        }
        const broken = Array.isArray(j.broken)
          ? j.broken
              .map((x) => ({ url: String(x.url ?? ""), status: x.status, reason: x.reason }))
              .filter((x) => x.url)
          : [];
        setBrokenMenuImageUrls(broken);
        setMenuImagesHealthCheckedAtIso(new Date().toISOString());
        setMenuImagesHealthCheckedCount(typeof j.checkedCount === "number" ? j.checkedCount : null);
      } catch {
        if (cancelled) return;
        setMenuImagesHealthErr(tAdminUi("admin.editor.imagesHealthNetworkErr"));
        setBrokenMenuImageUrls([]);
        setMenuImagesHealthCheckedAtIso(new Date().toISOString());
        setMenuImagesHealthCheckedCount(null);
      }
    })();
    }, 6000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [menuVariant, restaurantId, editorStatus, tAdminUi]);

  const displaySections = React.useMemo(() => {
    const base = !restaurantId ? sections : applyMenuOverrides(sections, overrides.images, overrides.orderByCategory);
    if (!restaurantId) return base;
    const withText = applyMenuTextOverrides(base, textOverrides);
    const withIngredients = applyMenuIngredientOverrides(withText, ingredientOverrides);
    const withBadges = applyMenuItemBadges(withIngredients, overrides.itemBadges);
    const hoursMap = overrides.categoryHours ?? {};
    const alwaysKeys = new Set(overrides.alwaysVisibleCategoryKeys ?? []);
    const filterHours = (rows: typeof withBadges) => {
      if (!nowHhmm) return rows;
      return rows.filter((sec) =>
        isCategoryVisibleWithExclusiveSchedule(menuSectionCategoryKey(sec), hoursMap, alwaysKeys, nowHhmm),
      );
    };
    const shouldHide = menuVariant !== "editor" || !canEditMenu;
    if (!shouldHide) return withBadges;
    // Host: skryté kategorie už SSR odřízl; po mountu schováme sekce mimo denní okno.
    if (menuVariant === "guest") return filterHours(withBadges);
    const hideHidden = (rows: typeof withBadges) => {
      if (hiddenSet.size === 0 && hiddenCategorySet.size === 0) return rows;
      return rows
        .filter((sec) => !hiddenCategorySet.has(menuSectionCategoryKey(sec)))
        .map((sec) => ({ ...sec, items: sec.items.filter((it) => !hiddenSet.has(it.id)) }))
        .filter((sec) => sec.items.length > 0);
    };
    return filterHours(hideHidden(withBadges));
  }, [
    sections,
    restaurantId,
    overrides,
    textOverrides,
    ingredientOverrides,
    menuVariant,
    canEditMenu,
    hiddenSet,
    hiddenCategorySet,
    nowHhmm,
  ]);

  const setHidden = React.useCallback(
    async (menuItemId: string, hidden: boolean) => {
      if (!restaurantId || !canEditMenu) return;
      setMenuEditorErr(null);
      // Optimistic.
      setOverrides((o) => {
        const prev = new Set<string>(Array.isArray(o.hiddenItemIds) ? o.hiddenItemIds : []);
        if (hidden) prev.add(menuItemId);
        else prev.delete(menuItemId);
        return { ...o, hiddenItemIds: [...prev] };
      });
      try {
        const r = await fetch("/api/admin/menu/item-visibility", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ restaurantId, menuItemId, hidden }),
        });
        const j = (await r.json()) as { ok?: boolean; error?: string };
        if (!r.ok || !j.ok) {
          setMenuEditorErr(j.error ?? tAdminUi("admin.editor.visibilitySaveFailed"));
          // Re-sync from server.
          const rr = await fetch(`/api/menu/overrides?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
          const jo = (await rr.json()) as { ok?: boolean; images?: Record<string, string>; orderByCategory?: Record<string, string[]>; hiddenItemIds?: string[]; hiddenCategoryKeys?: string[]; categoryHours?: unknown };
          if (rr.ok && jo.ok) {
            setOverrides(menuOverridesFromApiJson(jo));
          }
        }
      } catch {
        setMenuEditorErr(tAdminUi("admin.editor.saveNetworkErr"));
      }
    },
    [restaurantId, canEditMenu, tAdminUi],
  );

  const setItemBadge = React.useCallback(
    async (menuItemId: string, badge: MenuItemBadgeKey, enabled: boolean) => {
      if (!restaurantId || !canEditMenu) return;
      setMenuEditorErr(null);
      setOverrides((o) => {
        const nextList = toggleMenuItemBadge(o.itemBadges?.[menuItemId], badge, enabled);
        const itemBadges = { ...(o.itemBadges ?? {}) };
        if (nextList.length) itemBadges[menuItemId] = nextList;
        else delete itemBadges[menuItemId];
        return { ...o, itemBadges };
      });
      try {
        const r = await fetch("/api/admin/menu/item-badges", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ restaurantId, menuItemId, badge, enabled }),
        });
        const j = (await r.json()) as { ok?: boolean; error?: string };
        if (!r.ok || !j.ok) {
          setMenuEditorErr(j.error ?? tAdminUi("admin.editor.badgeSaveFailed"));
          const rr = await fetch(`/api/menu/overrides?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
          const jo = (await rr.json()) as { ok?: boolean; itemBadges?: unknown };
          if (rr.ok && jo.ok) setOverrides(menuOverridesFromApiJson(jo));
        }
      } catch {
        setMenuEditorErr(tAdminUi("admin.editor.saveNetworkErr"));
      }
    },
    [restaurantId, canEditMenu, tAdminUi],
  );

  const setCategoryHidden = React.useCallback(
    async (categoryKey: string, hidden: boolean) => {
      if (!restaurantId || !canEditMenu) return;
      setMenuEditorErr(null);
      setOverrides((o) => {
        const prev = new Set<string>(Array.isArray(o.hiddenCategoryKeys) ? o.hiddenCategoryKeys : []);
        if (hidden) prev.add(categoryKey);
        else prev.delete(categoryKey);
        return { ...o, hiddenCategoryKeys: [...prev] };
      });
      try {
        const r = await fetch("/api/admin/menu/category-visibility", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ restaurantId, categoryKey, hidden }),
        });
        const j = (await r.json()) as { ok?: boolean; error?: string };
        if (!r.ok || !j.ok) {
          setMenuEditorErr(j.error ?? tAdminUi("admin.editor.categoryVisibilitySaveFailed"));
          const rr = await fetch(`/api/menu/overrides?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
          const jo = (await rr.json()) as { ok?: boolean; images?: Record<string, string>; orderByCategory?: Record<string, string[]>; hiddenItemIds?: string[]; hiddenCategoryKeys?: string[]; categoryHours?: unknown };
          if (rr.ok && jo.ok) {
            setOverrides(menuOverridesFromApiJson(jo));
          }
        }
      } catch {
        setMenuEditorErr(tAdminUi("admin.editor.saveNetworkErr"));
      }
    },
    [restaurantId, canEditMenu, tAdminUi],
  );

  const setCategoryHours = React.useCallback(
    async (categoryKey: string, next: CategoryScheduleSave) => {
      if (!restaurantId || !canEditMenu) return;
      setMenuEditorErr(null);
      const always = isAlwaysScheduleSave(next);
      const windowHours = next && "visibleFrom" in next ? next : null;
      setOverrides((o) => {
        const categoryHours = { ...o.categoryHours };
        const alwaysKeys = new Set(o.alwaysVisibleCategoryKeys ?? []);
        if (always) {
          delete categoryHours[categoryKey];
          alwaysKeys.add(categoryKey);
        } else if (windowHours) {
          alwaysKeys.delete(categoryKey);
          categoryHours[categoryKey] = windowHours;
        } else {
          delete categoryHours[categoryKey];
          alwaysKeys.delete(categoryKey);
        }
        return { ...o, categoryHours, alwaysVisibleCategoryKeys: [...alwaysKeys] };
      });
      try {
        const r = await fetch("/api/admin/menu/category-hours", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            restaurantId,
            categoryKey,
            always,
            visibleFrom: windowHours?.visibleFrom ?? "",
            visibleUntil: windowHours?.visibleUntil ?? "",
          }),
        });
        const j = (await r.json()) as { ok?: boolean; error?: string };
        if (!r.ok || !j.ok) {
          setMenuEditorErr(j.error ?? tAdminUi("admin.editor.hoursSaveFailed"));
          const rr = await fetch(`/api/menu/overrides?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
          const jo = (await rr.json()) as { ok?: boolean; images?: Record<string, string>; orderByCategory?: Record<string, string[]>; hiddenItemIds?: string[]; hiddenCategoryKeys?: string[]; categoryHours?: unknown };
          if (rr.ok && jo.ok) setOverrides(menuOverridesFromApiJson(jo));
        }
      } catch {
        setMenuEditorErr(tAdminUi("admin.editor.hoursNetworkErr"));
      }
    },
    [restaurantId, canEditMenu, tAdminUi],
  );

  const categoryKeys = React.useMemo(
    () => displaySections.map((s) => menuSectionCategoryKey(s)),
    [displaySections],
  );

  const scrollToCategory = React.useCallback((catKey: string) => {
    const el = document.getElementById(menuSectionDomId(catKey));
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveCategoryKey(catKey);
  }, []);

  React.useEffect(() => {
    if (categoryKeys.length === 0) {
      setActiveCategoryKey(null);
      return;
    }
    setActiveCategoryKey((prev) => (prev && categoryKeys.includes(prev) ? prev : categoryKeys[0]!));
  }, [categoryKeys]);

  React.useEffect(() => {
    if (categoryKeys.length === 0) return;
    const onScroll = () => {
      const anchorY = window.scrollY + 112;
      let current = categoryKeys[0]!;
      for (const k of categoryKeys) {
        const el = document.getElementById(menuSectionDomId(k));
        if (!el) continue;
        const top = el.getBoundingClientRect().top + window.scrollY;
        if (top <= anchorY) current = k;
      }
      setActiveCategoryKey((prev) => (prev === current ? prev : current));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [categoryKeys]);

  const persistOrder = React.useCallback(
    async (categoryKey: string, orderedMenuItemIds: string[]) => {
      if (!restaurantId) return false;
      setOrderSavingKey(categoryKey);
      setMenuEditorErr(null);
      try {
        const r = await fetch("/api/admin/menu/item-order", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ restaurantId, categoryKey, orderedMenuItemIds }),
        });
        const j = (await r.json()) as { ok?: boolean };
        if (!r.ok || !j.ok) {
          setMenuEditorErr(tAdminUi("admin.editor.orderSaveFailed"));
          return false;
        }
        return true;
      } catch {
        setMenuEditorErr(tAdminUi("admin.editor.orderNetworkErr"));
        return false;
      } finally {
        setOrderSavingKey(null);
      }
    },
    [restaurantId, tAdminUi],
  );

  const moveItem = React.useCallback(
    async (categoryKey: string, itemId: string, dir: -1 | 1) => {
      if (menuVariant !== "editor" || !canEditMenu) return;
      const sec = displaySections.find((s) => menuSectionCategoryKey(s) === categoryKey);
      if (!sec) return;
      const idx = sec.items.findIndex((i) => i.id === itemId);
      const j = idx + dir;
      if (idx < 0 || j < 0 || j >= sec.items.length) return;
      const nextItems = [...sec.items];
      const t = nextItems[idx]!;
      nextItems[idx] = nextItems[j]!;
      nextItems[j] = t;
      const orderedMenuItemIds = nextItems.map((i) => i.id);
      setOverrides((o) => ({
        ...o,
        orderByCategory: { ...o.orderByCategory, [categoryKey]: orderedMenuItemIds },
      }));
      const ok = await persistOrder(categoryKey, orderedMenuItemIds);
      if (!ok && restaurantId) {
        try {
          const r = await fetch(`/api/menu/overrides?restaurantId=${encodeURIComponent(restaurantId)}`, { cache: "no-store" });
          const jso = (await r.json()) as { ok?: boolean; images?: Record<string, string>; orderByCategory?: Record<string, string[]>; hiddenItemIds?: string[]; hiddenCategoryKeys?: string[]; categoryHours?: unknown };
          if (r.ok && jso.ok) {
            setOverrides(menuOverridesFromApiJson(jso));
          }
        } catch {
          /* ignore */
        }
      }
    },
    [menuVariant, canEditMenu, displaySections, persistOrder, restaurantId],
  );

  const savePhotoUrl = React.useCallback(async () => {
    if (!restaurantId || !photoModal) return;
    const trimmed = photoUrlDraft.trim();
    const imageUrl = trimmed === "" ? null : trimmed;
    setPhotoSaving(true);
    setMenuEditorErr(null);
    try {
      const r = await fetch("/api/admin/menu/item-image", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ restaurantId, menuItemId: photoModal.id, imageUrl }),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) {
        setMenuEditorErr(j.error ?? tAdminUi("admin.editor.photoSaveFailed"));
        return;
      }
      setOverrides((o) => {
        const images = { ...o.images };
        if (imageUrl == null) delete images[photoModal.id];
        else images[photoModal.id] = imageUrl;
        return { ...o, images };
      });
      setPhotoModal(null);
    } catch {
      setMenuEditorErr(tAdminUi("admin.editor.photoSaveNetworkErr"));
    } finally {
      setPhotoSaving(false);
    }
  }, [restaurantId, photoModal, photoUrlDraft, tAdminUi]);

  const deletePhoto = React.useCallback(async () => {
    if (!restaurantId || !photoModal) return;
    setPhotoSaving(true);
    setMenuEditorErr(null);
    try {
      const r = await fetch("/api/admin/menu/item-image", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ restaurantId, menuItemId: photoModal.id, imageUrl: null }),
      });
      const j = (await r.json()) as { ok?: boolean };
      if (!r.ok || !j.ok) {
        setMenuEditorErr(tAdminUi("admin.editor.photoDeleteFailed"));
        return;
      }
      setOverrides((o) => {
        const images = { ...o.images };
        delete images[photoModal.id];
        return { ...o, images };
      });
      setPhotoModal(null);
    } catch {
      setMenuEditorErr(tAdminUi("admin.editor.photoDeleteNetworkErr"));
    } finally {
      setPhotoSaving(false);
    }
  }, [restaurantId, photoModal, tAdminUi]);

  const uploadMenuPhotoFile = React.useCallback(
    async (file: File) => {
      if (!restaurantId || !photoModal) return;
      setPhotoUploading(true);
      setMenuEditorErr(null);
      setPhotoUploadErr(null);
      try {
        const fd = new FormData();
        fd.set("restaurantId", restaurantId);
        fd.set("menuItemId", photoModal.id);
        fd.set("file", file);
        const r = await fetch("/api/admin/menu/item-image/upload", {
          method: "POST",
          body: fd,
          credentials: "same-origin",
        });
        const j = (await r.json()) as { ok?: boolean; imageUrl?: string; error?: string };
        if (!r.ok || !j.ok || !j.imageUrl) {
          const msg = j.error ?? tAdminUi("admin.editor.photoUploadFailed");
          setMenuEditorErr(msg);
          setPhotoUploadErr(msg);
          return;
        }
        setOverrides((o) => ({ ...o, images: { ...o.images, [photoModal.id]: j.imageUrl! } }));
        setPhotoUrlDraft(j.imageUrl);
        setPhotoUploadErr(null);
        setPhotoModal(null);
      } catch {
        const msg = tAdminUi("admin.editor.photoUploadNetworkErr");
        setMenuEditorErr(msg);
        setPhotoUploadErr(msg);
      } finally {
        setPhotoUploading(false);
      }
    },
    [restaurantId, photoModal, tAdminUi],
  );

  React.useEffect(() => {
    orderPosErrRef.current = orderPosErrorKey;
  }, [orderPosErrorKey]);

  const applyPendingOrderReset = React.useCallback(() => {
    hasPendingOrderRef.current = false;
    setOrderPosErrorKey(null);
    setOrderPosErrorDetail(null);
    setCartPendingModal(null);
  }, []);

  React.useEffect(() => {
    const onReset = () => applyPendingOrderReset();
    window.addEventListener(POS_PENDING_ORDER_RESET, onReset);
    return () => window.removeEventListener(POS_PENDING_ORDER_RESET, onReset);
  }, [applyPendingOrderReset]);

  React.useEffect(() => {
    let cancelled = false;
    void hasPendingOrderConfirmed().then((v) => {
      if (!cancelled) hasPendingOrderRef.current = v;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const applyCart = React.useCallback(
    (action: React.SetStateAction<MenuCartState>, opts?: { skipPendingGuard?: boolean }) => {
      if (opts?.skipPendingGuard) {
        setCart(action);
        return;
      }
      setCart((prev) => {
        const next = typeof action === "function" ? (action as (p: MenuCartState) => MenuCartState)(prev) : action;
        if (JSON.stringify(prev) === JSON.stringify(next)) return prev;

        const guard = hasPendingOrderRef.current;
        if (!guard) return next;

        setCartPendingModal(next);
        return prev;
      });
    },
    [setCart],
  );

  const cartEntries = React.useMemo(() => Object.entries(cart), [cart]);
  const hasCart = cartEntries.length > 0;

  const cartTotal = React.useMemo(
    () =>
      cartEntries.reduce(
        (sum, [, l]) => sum + l.qty * orderLineUnitPriceCzk(menuCartLineToSnapshot(l)),
        0,
      ),
    [cartEntries],
  );

  const prepaidTipAmount = React.useMemo(
    () => (prepaidTipPct > 0 ? Math.round((cartTotal * prepaidTipPct) / 100) : 0),
    [cartTotal, prepaidTipPct],
  );
  const prepaidPayTotal = cartTotal + prepaidTipAmount;

  const cartBadgeCount = React.useMemo(
    () => cartEntries.reduce((sum, [, l]) => sum + l.qty, 0),
    [cartEntries],
  );

  const newClientRequestId = React.useCallback(() => {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
      }
    } catch {
      /* ignore */
    }
    return `prepaid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }, []);

  const addToCartDirect = React.useCallback(
    (
      item: MenuItemData,
      opts?: { dotykackaPicks?: Record<string, string[]>; excludedIngredients?: string[] },
    ) => {
      const picks = opts?.dotykackaPicks;
      const excluded = opts?.excludedIngredients ?? [];
      const key = makeMenuCartLineKey(item.id, picks, excluded);
      setAdded(item.id);
      window.setTimeout(() => setAdded(null), 400);
      applyCart((prev) => {
        const existing = prev[key];
        return {
          ...prev,
          [key]: {
            item,
            excludedIngredients: existing?.excludedIngredients ?? excluded,
            selectedAddonIds: existing?.selectedAddonIds ?? [],
            dotykackaPicks:
              existing?.dotykackaPicks ??
              (picks && Object.keys(picks).length > 0 ? picks : undefined),
            qty: (existing?.qty ?? 0) + 1,
          },
        };
      });
      setCartOpen(true);
    },
    [applyCart],
  );

  const openMenuItem = React.useCallback(
    (item: MenuItemData) => {
      setCustomizeItem(
        applyDotykackaLabelOverridesToItem(item, dotykackaLabelOverrides, dotykackaCustomizationAliasIndex),
      );
    },
    [dotykackaCustomizationAliasIndex, dotykackaLabelOverrides],
  );

  const confirmOrder = React.useCallback(async () => {
    if (cartEntries.length === 0) return;

    setOrderPosErrorKey(null);
    setOrderPosErrorDetail(null);

    const linesBase = cartEntries.map(([, l]) => {
      const snap = menuCartLineToSnapshot(l);
      return {
        l,
        unitPriceCzk: orderLineUnitPriceCzk(snap),
      };
    });

    const linesStore = linesBase.map(({ l, unitPriceCzk }) => {
      const snap = menuCartLineToSnapshot(l);
      return {
        name: buildOrderLineName(snap, locale),
        qty: l.qty,
        unitPriceCzk,
        snapshot: snap,
      };
    });

    const totalCzk = linesStore.reduce((sum, line) => sum + line.qty * line.unitPriceCzk, 0);

    if (adminPreview) {
      addOrder({ lines: linesStore, totalCzk });
      applyCart(() => ({}), { skipPendingGuard: true });
      setCartOpen(false);
      setOrderConfirmedOpen(true);
      return;
    }

    const fields = posTableFields();
    const tableIdStr = String(fields.tableId ?? "").trim();
    if (!tableIdStr || !/^\d+$/.test(tableIdStr)) {
      setOrderPosErrorKey(webPrepaidGuest ? "menu.prepaid.needTable" : "pos.error.tableId");
      return;
    }

    const linesPos = linesBase.map(({ l, unitPriceCzk }) => {
      const snap = menuCartLineToSnapshot(l);
      const dk = buildDotykackaPosCustomizations(l.item, l.dotykackaPicks);
      const stAdd = buildStoryousPosAdditions(l.item, l.dotykackaPicks);
      return {
        name: buildOrderLineName(snap, "cs"),
        qty: l.qty,
        unitPriceCzk,
        menuItemId: l.item.id,
        ...(dk.length > 0 ? { dotykackaCustomizations: dk } : {}),
        ...(stAdd.length > 0 ? { storyousAdditions: stAdd } : {}),
      };
    });

    if (linesPos.some((x) => !x.menuItemId || typeof x.menuItemId !== "string" || !x.menuItemId.trim())) {
      setOrderPosErrorKey("pos.error.order");
      setOrderPosErrorDetail(null);
      return;
    }

    const totalCzkPos = linesPos.reduce((sum, line) => sum + line.qty * line.unitPriceCzk, 0);

    // Platba předem: nevolat order-confirmed / pendingPosQueue — až po XPay paid.
    if (prepaidCheckout) {
      setOrderConfirmLoading(true);
      try {
        if (!prepaidClientRequestIdRef.current) {
          prepaidClientRequestIdRef.current = newClientRequestId();
        }
        const tipPct = prepaidTipPct;
        const tipAmount = tipPct > 0 ? Math.round((totalCzkPos * tipPct) / 100) : 0;
        const xr = await postPosJsonData<XpayKioskPayment>("/api/pos/xpay/create-prepaid-link", {
          ...fields,
          ...(restaurantId ? { restaurantId } : {}),
          lines: linesPos,
          totalCzk: totalCzkPos,
          tipPct,
          tipAmount,
          locale,
          clientRequestId: prepaidClientRequestIdRef.current,
          uiSnapshot: { lines: linesStore.map(({ name, qty, unitPriceCzk }) => ({ name, qty, unitPriceCzk })), totalCzk: totalCzkPos },
        });
        if (xr.ok && xr.data.paymentId && xr.data.payUrl) {
          const payment = { ...xr.data, prepaid: true };
          if (shouldUseWebPrepaidRedirect()) {
            saveWebPrepaidPending({
              paymentId: payment.paymentId,
              payUrl: payment.payUrl,
              amountCzk: payment.amountCzk,
              tipAmountCzk: payment.tipAmountCzk,
              deviceId: String(fields.deviceId ?? ""),
              tableId: tableIdStr,
              tableLabel: typeof fields.tableLabel === "string" ? fields.tableLabel : undefined,
              restaurantId: restaurantId || null,
              clientRequestId: prepaidClientRequestIdRef.current,
              prepaidUiSnapshot: payment.prepaidUiSnapshot ?? null,
            });
            window.location.assign(payment.payUrl);
            return;
          }
          setPrepaidPayment(payment);
          setCartOpen(true);
          return;
        }
        if (xr.ok) {
          setOrderPosErrorKey("pos.error.prepaid");
          setOrderPosErrorDetail(null);
          return;
        }
        if (xr.kind === "network") {
          setOrderPosErrorKey("pos.error.network");
          setOrderPosErrorDetail(null);
          return;
        }
        setOrderPosErrorKey("pos.error.prepaid");
        setOrderPosErrorDetail(xr.detail ?? null);
      } finally {
        setOrderConfirmLoading(false);
      }
      return;
    }

    // Objednávka už čeká ve frontě — znovu poslat tu samou (stejné clientRequestId), ne druhou kopii.
    if (await hasPendingOrderConfirmed()) {
      setOrderConfirmLoading(true);
      try {
        await flushPendingPosQueue();
      } finally {
        setOrderConfirmLoading(false);
      }
      if (await hasPendingOrderConfirmed()) {
        hasPendingOrderRef.current = true;
        setOrderPosErrorKey("pos.error.orderQueued");
        setOrderPosErrorDetail(null);
      }
      return;
    }

    setOrderConfirmLoading(true);
    try {
      const r = await postPosJsonResilient(
        "/api/pos/order-confirmed",
        {
          ...fields,
          ...(restaurantId ? { restaurantId } : {}),
          lines: linesPos,
          totalCzk: totalCzkPos,
        },
        { clientOrderSnapshot: { lines: linesStore, totalCzk: totalCzkPos } },
      );

      if (r.ok) {
        markStoryousSessionOrder();
        if (r.storyousOrderId) rememberStoryousOrderId(r.storyousOrderId);
        addOrder({
          lines: linesStore,
          totalCzk: totalCzkPos,
          ...(r.storyousOrderId ? { storyousOrderId: r.storyousOrderId } : {}),
        });
        await resetPendingOrderConfirmedState();
        applyCart(() => ({}), { skipPendingGuard: true });
        setCartOpen(false);
        setOrderConfirmedOpen(true);
        requestTableBillSyncBurst();
        return;
      }
      if (r.kind === "queued") {
        hasPendingOrderRef.current = true;
        setOrderPosErrorKey("pos.error.orderQueued");
        setOrderPosErrorDetail(null);
        return;
      }
      if (r.kind === "network") {
        setOrderPosErrorKey("pos.error.order");
        setOrderPosErrorDetail(null);
        return;
      }
      setOrderPosErrorKey("pos.error.order");
      setOrderPosErrorDetail(r.kind === "http" && r.detail ? r.detail : null);
    } finally {
      setOrderConfirmLoading(false);
    }
  }, [
    adminPreview,
    applyCart,
    cartEntries,
    addOrder,
    locale,
    posTableFields,
    restaurantId,
    prepaidCheckout,
    prepaidTipPct,
    newClientRequestId,
    webPrepaidGuest,
  ]);

  const onPrepaidFulfilled = React.useCallback(
    (payment: XpayKioskPayment) => {
      const snap = payment.prepaidUiSnapshot;
      const lines =
        snap?.lines?.map((l) => ({ name: l.name, qty: l.qty, unitPriceCzk: l.unitPriceCzk })) ??
        [];
      const totalCzk = snap?.totalCzk ?? Math.max(0, payment.amountCzk - (payment.tipAmountCzk ?? 0));
      if (lines.length > 0) {
        addOrder({ lines, totalCzk });
      }
      prepaidClientRequestIdRef.current = null;
      clearWebPrepaidPending();
      setPrepaidPayment(null);
      applyCart(() => ({}), { skipPendingGuard: true });
      setCartOpen(false);
      setOrderConfirmedOpen(true);
      setOrderPosErrorKey(null);
      setOrderPosErrorDetail(null);
      requestTableBillSyncBurst();
    },
    [addOrder, applyCart],
  );

  React.useEffect(() => {
    const onQueueSent = (e: Event) => {
      const d = (e as CustomEvent<{
        lines: { name: string; qty: number; unitPriceCzk: number }[];
        totalCzk: number;
        storyousOrderId?: string;
      }>).detail;
      if (!d?.lines) return;
      addOrder({
        lines: d.lines,
        totalCzk: d.totalCzk,
        ...(d.storyousOrderId ? { storyousOrderId: d.storyousOrderId } : {}),
      });
      markStoryousSessionOrder();
      if (d.storyousOrderId) rememberStoryousOrderId(d.storyousOrderId);
      applyPendingOrderReset();
      applyCart(() => ({}), { skipPendingGuard: true });
      setCartOpen(true);
      setOrderConfirmedOpen(true);
      requestTableBillSyncBurst();
    };
    window.addEventListener(POS_QUEUE_ORDER_SENT, onQueueSent as EventListener);
    return () => window.removeEventListener(POS_QUEUE_ORDER_SENT, onQueueSent as EventListener);
  }, [addOrder, applyCart, applyPendingOrderReset]);

  React.useEffect(() => {
    if (cartEntries.length === 0) {
      setOrderPosErrorKey(null);
      setOrderPosErrorDetail(null);
    }
  }, [cartEntries.length]);

  React.useEffect(() => {
    if (!orderConfirmedOpen) return;
    const t = window.setTimeout(() => setOrderConfirmedOpen(false), 5000);
    return () => window.clearTimeout(t);
  }, [orderConfirmedOpen]);

  React.useEffect(() => {
    if (!hasCart) setCartOpen(true);
  }, [hasCart]);

  React.useEffect(() => {
    // už nezavíráme klikem mimo – košík je permanentní sidebar
    return;
  }, [cartOpen]);

  const menuCartSessionSync =
    restaurantId && menuVariant === "guest" && !adminPreview ? (
      <MenuCartSessionSync restaurantId={restaurantId} enabled />
    ) : null;

  React.useEffect(() => {
    if (adminPreview || menuVariant !== "guest" || !prepaidCheckout) return;
    const pending = loadWebPrepaidPending();
    if (!pending?.paymentId) return;
    if (pending.tableId && /^\d+$/.test(pending.tableId)) {
      setGuestTable(pending.tableId, pending.tableLabel);
    }
    if (pending.clientRequestId) {
      prepaidClientRequestIdRef.current = pending.clientRequestId;
    }
    setPrepaidPayment({
      paymentId: pending.paymentId,
      payUrl: pending.payUrl,
      qrDataUrl: null,
      amountCzk: pending.amountCzk,
      tipAmountCzk: pending.tipAmountCzk,
      prepaid: true,
      prepaidUiSnapshot: pending.prepaidUiSnapshot ?? null,
      status: "pending",
    });
  }, [adminPreview, menuVariant, prepaidCheckout, setGuestTable]);

  if (menuVariant === "guest" && needsPairing && !webPrepaidGuest && !adminPreview) {
    return (
      <>
        {menuCartSessionSync}
      <main style={{ maxWidth: 720, margin: "36px auto", padding: "0 20px" }}>
        <h1 style={{ fontSize: "1.35rem", marginBottom: 8 }}>{displayRestaurantName}</h1>
        <p style={{ lineHeight: 1.55, opacity: 0.9, marginBottom: 18 }}>
          Tablet ještě není spárovaný se stolem. Pro zobrazení menu ho nejdřív propojte v administraci.
        </p>

        <section
          role="status"
          style={{
            padding: "14px 16px",
            borderRadius: 14,
            border: "1px solid rgba(96,165,250,0.35)",
            background: "linear-gradient(135deg, rgba(59,130,246,0.15), rgba(99,102,241,0.12))",
          }}
        >
          <strong style={{ display: "block", marginBottom: 8 }}>Párovací kód</strong>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
            <code
              style={{
                fontSize: "1.4em",
                fontWeight: 800,
                letterSpacing: "0.14em",
                padding: "6px 10px",
                borderRadius: 10,
                background: "rgba(0,0,0,0.25)",
              }}
            >
              {pairingCode ?? "—"}
            </code>
            {pairingExpiresAtIso ? (
              <span style={{ opacity: 0.85, fontSize: 13 }}>
                Platnost do {new Date(pairingExpiresAtIso).toLocaleString("cs-CZ")}
              </span>
            ) : null}
          </div>
          <p style={{ margin: "12px 0 0", lineHeight: 1.5, opacity: 0.9 }}>
            Personál: přihlaste se do administrace a otevřete <strong>Zařízení → Párování u stolů</strong>.
          </p>
          <div style={{ marginTop: 10 }}>
            <KioskAnchor href="/admin/login" style={{ textDecoration: "underline", fontWeight: 600 }}>
              Přihlásit se (personál) →
            </KioskAnchor>
          </div>
        </section>
      </main>
      </>
    );
  }

  const showCategoryNav = categoryKeys.length > 0;
  const gridClass = showCategoryNav ? " menuPageGrid--withCategoryNav" : " menuPageGrid--twoCol";

  return (
    <main
      className={`menuPage menuPageGrid${gridClass}${adminPreview ? " menuPageGrid--adminPreview" : ""}${online ? "" : " menuPage--offline"}`}
    >
      {menuCartSessionSync}
      {showCategoryNav ? (
        <nav className="menuPageNavCol sideNav" aria-label={t("menu.sideNav.aria")}>
          <div className="sideNavHeader">
            <span className="sideNavKicker">{t("menu.sideNav.sub")}</span>
          </div>
          <div className="sideNavList">
            {displaySections.map((sec) => {
              const catKey = menuSectionCategoryKey(sec);
              const label = sectionHeading(sec, t);
              const active = activeCategoryKey === catKey;
              return (
                <button
                  key={catKey}
                  type="button"
                  className={`sideNavBtn${active ? " sideNavBtnActive" : ""}`}
                  onClick={() => scrollToCategory(catKey)}
                >
                  <span className="sideNavLabel">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
      <div className="menuPageCenterCol">
        <header className="menuPageHero">
          {menuVariant === "guest" && adminPreview ? (
            <div style={{ marginBottom: 12, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <KioskAnchor
                href={
                  restaurantId
                    ? `/admin/restaurants/${encodeURIComponent(restaurantId)}/menu`
                    : "/admin/menu"
                }
                className="chip"
                style={{ textDecoration: "none", display: "inline-flex" }}
              >
                {tAdminUi("admin.editor.previewBack")}
              </KioskAnchor>
              <span className="menuPageMetaChip" style={{ fontSize: 13 }}>
                {tAdminUi("admin.editor.previewBarHint")}
              </span>
            </div>
          ) : null}
          <div className="menuPageTitleRow">
            <h1 className="menuPageTitle">{displayRestaurantName}</h1>
            {tableLabelDisplay ? <span className="menuPageMetaChip">{tableLabelDisplay}</span> : null}
          </div>
          <p className="menuPageIntro">{t("menu.intro")}</p>
          {webPrepaidGuest && prepaidCheckout ? (
            <div
              className="menuPrepaidTablePick"
              style={{
                marginTop: 14,
                padding: "12px 14px",
                borderRadius: 12,
                border: "1px solid rgba(255,255,255,0.12)",
                background: "rgba(0,0,0,0.18)",
                display: "grid",
                gap: 8,
                maxWidth: 420,
              }}
            >
              <strong style={{ fontSize: 14 }}>{t("menu.prepaid.tableTitle")}</strong>
              <p className="textMuted2" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
                {t("menu.prepaid.tableHint")}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={guestTableDraft || (tableId && /^\d+$/.test(tableId) ? tableId : "")}
                  onChange={(e) => setGuestTableDraft(e.target.value.replace(/\D/g, "").slice(0, 8))}
                  placeholder={t("menu.prepaid.tablePlaceholder")}
                  aria-label={t("menu.prepaid.tableTitle")}
                  style={{
                    flex: "1 1 120px",
                    minWidth: 100,
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: "1px solid rgba(255,255,255,0.2)",
                    background: "rgba(0,0,0,0.25)",
                    color: "inherit",
                    fontSize: 16,
                  }}
                />
                <button
                  type="button"
                  className="chip"
                  style={{ cursor: "pointer" }}
                  onClick={() => {
                    const next = (guestTableDraft || tableId).trim();
                    if (!/^\d+$/.test(next)) {
                      setOrderPosErrorKey("menu.prepaid.needTable");
                      return;
                    }
                    setGuestTable(next);
                    setGuestTableDraft(next);
                    setOrderPosErrorKey(null);
                  }}
                >
                  {t("menu.prepaid.tableSave")}
                </button>
              </div>
            </div>
          ) : null}

          {menuVariant === "editor" ? (
            <p className="menuEditorHint" role="note">
              {tAdminUi("admin.editor.hint")}
              <span className="textMuted2" style={{ display: "block", marginTop: 6 }}>
                {tAdminUi("admin.editor.hintTip")}
              </span>
            </p>
          ) : null}

          {menuVariant === "editor" && editorStatus?.canEdit ? (
            brokenMenuImageUrls.length > 0 ? (
              <p className="menuEditorHint menuEditorHint--warn" role="alert">
                {tAdminUi("admin.editor.imagesBroken", { count: brokenMenuImageUrls.length })}{" "}
                <span className="textMuted2" style={{ display: "block", marginTop: 6 }}>
                  {brokenMenuImageUrls
                    .slice(0, 3)
                    .map((x) => x.url)
                    .join(" • ")}
                  {brokenMenuImageUrls.length > 3 ? "…" : ""}
                </span>
              </p>
            ) : menuImagesHealthErr ? (
              <p className="menuEditorHint menuEditorHint--warn" role="alert">
                {menuImagesHealthErr}
              </p>
            ) : (
              <p className="menuEditorHint" role="status" style={{ color: "#86efac" }}>
                {menuImagesHealthCheckedCount === 0
                  ? tAdminUi("admin.editor.imagesHealthNone")
                  : typeof menuImagesHealthCheckedCount === "number"
                    ? tAdminUi("admin.editor.imagesHealthOk", { count: menuImagesHealthCheckedCount })
                    : tAdminUi("admin.editor.imagesHealthOkNoCount")}
                {menuImagesHealthCheckedAtIso ? (
                  <span className="textMuted2" style={{ display: "block", marginTop: 6 }}>
                    {tAdminUi("admin.editor.imagesCheckedAt", {
                      when: new Date(menuImagesHealthCheckedAtIso).toLocaleString(localeTag(adminLocale)),
                    })}
                  </span>
                ) : null}
              </p>
            )
          ) : null}

          {menuVariant === "editor" && !restaurantId ? (
            <p className="menuEditorHint menuEditorHint--muted" role="status">
              {tAdminUi("admin.editor.needSetup")}
            </p>
          ) : null}

          {menuVariant === "editor" && restaurantId && editorStatus && !editorStatus.canEdit && editorStatus.reason === "active_mismatch" ? (
            <p className="menuEditorHint menuEditorHint--warn" role="status">
              {tAdminUi("admin.editor.activeMismatch")}
            </p>
          ) : null}

          {menuVariant === "editor" && restaurantId && editorStatus && !editorStatus.canEdit && editorStatus.reason === "no_active" ? (
            <p className="menuEditorHint menuEditorHint--warn" role="status">
              {tAdminUi("admin.editor.noActive")}
            </p>
          ) : null}

          {menuVariant === "editor" && restaurantId && editorStatus && !editorStatus.canEdit && editorStatus.reason === "no_membership" ? (
            <p className="menuEditorHint menuEditorHint--warn" role="status">
              {tAdminUi("admin.editor.noMembership")}
            </p>
          ) : null}

          {menuVariant === "editor" && restaurantId && editorStatus && !editorStatus.canEdit && editorStatus.reason === "unauthorized" ? (
            <p className="menuEditorHint">
              <KioskAnchor href="/admin/login">{tAdminUi("admin.editor.unauthorizedLink")}</KioskAnchor>
            </p>
          ) : null}

          {menuVariant === "editor" ? (
            <div className="menuEditorBar">
              <span className="menuEditorLangLabel">{tAdminUi("admin.editor.previewLang")}</span>
              <LanguageMenu />
              {canEditMenu ? (
                <>
                  <KioskAnchor href={publicMenuUrlFromAdmin(restaurantId ? { rid: restaurantId } : undefined)} className="chip" style={{ textDecoration: "none" }}>
                    {tAdminUi("admin.editor.previewCustomer")}
                  </KioskAnchor>
                  <KioskAnchor
                    href={
                      restaurantId
                        ? `/admin/restaurants/${encodeURIComponent(restaurantId)}/menu/translations`
                        : "/admin/menu/translations"
                    }
                    className="chip"
                    style={{ textDecoration: "none" }}
                  >
                    {tAdminUi("admin.editor.translationsLink")}
                  </KioskAnchor>
                  <button
                    type="button"
                    className="chip"
                    disabled={dotykackaRefreshLoading}
                    onClick={() => void onRefreshDotykackaMenu()}
                    title={posRefresh.title}
                  >
                    {dotykackaRefreshLoading ? tAdminUi("admin.editor.refreshing") : posRefresh.button}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}

          {menuVariant === "editor" && dotykackaRefreshMsg ? (
            <p role="status" className="menuEditorHint" style={{ color: "#bbf7d0" }}>
              {dotykackaRefreshMsg}
            </p>
          ) : null}

          {menuVariant === "editor" && menuEditorErr ? (
            <p role="alert" className="menuEditorErrLine">
              {menuEditorErr}
            </p>
          ) : null}
        </header>

        {loadError ? (
          <p role="alert" style={{ color: "#fecaca", padding: "0 24px 8px" }}>
            {loadError}
          </p>
        ) : null}

        {menuVariant === "guest" && needsPairing && pairingCode && !adminPreview ? (
          <aside
            role="status"
            className="menuPairingBanner"
            style={{
              margin: "0 24px 16px",
              padding: "12px 16px",
              borderRadius: 12,
              background: "linear-gradient(135deg, rgba(59,130,246,0.15), rgba(99,102,241,0.12))",
              border: "1px solid rgba(96,165,250,0.35)",
              fontSize: 15,
              lineHeight: 1.45,
            }}
          >
            <strong style={{ display: "block", marginBottom: 6 }}>Párování tabletu</strong>
            <span style={{ opacity: 0.95 }}>
              Na telefonu nebo v administraci zadejte kód{" "}
              <code
                style={{
                  fontSize: "1.15em",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  padding: "2px 8px",
                  borderRadius: 6,
                  background: "rgba(0,0,0,0.25)",
                }}
              >
                {pairingCode}
              </code>
              {pairingExpiresAtIso ? (
                <span style={{ opacity: 0.85, display: "block", marginTop: 6, fontSize: 13 }}>
                  Platnost kódu do {new Date(pairingExpiresAtIso).toLocaleString("cs-CZ")}.
                </span>
              ) : null}
            </span>
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
              <KioskAnchor href="/admin/devices/pair-kiosk" style={{ textDecoration: "underline", fontWeight: 600 }}>
                Pro obsluhu: párování u stolů →
              </KioskAnchor>
            </div>
          </aside>
        ) : null}

        <section className="menuPageMainCol" style={{ padding: "0 24px 24px" }}>
          {displaySections.map((sec) => {
            const catKey = menuSectionCategoryKey(sec);
            const catHidden = hiddenCategorySet.has(catKey);
            const hoursNow = nowHhmm ?? formatRestaurantLocalHhmm();
            const guestHiddenByHours =
              menuVariant === "editor" &&
              nowHhmm != null &&
              !isCategoryVisibleWithExclusiveSchedule(
                catKey,
                overrides.categoryHours,
                new Set(overrides.alwaysVisibleCategoryKeys ?? []),
                hoursNow,
              );
            return (
              <div
                id={menuSectionDomId(catKey)}
                key={`${sec.sortOrder}-${sec.categoryId ?? sec.labelKey ?? "sec"}`}
                className="menuPageCategorySection"
              >
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ display: "grid", gap: 4 }}>
                    <h2 className="menuPageCategoryTitle" style={{ margin: 0 }}>
                      {sectionHeading(sec, t)}
                    </h2>
                    {menuVariant === "editor" && canEditMenu && catHidden ? (
                      <div style={{ fontSize: 12, color: "rgba(251,191,36,0.95)", fontWeight: 700 }}>
                        {tAdminUi("admin.editor.categoryHidden")}
                      </div>
                    ) : null}
                    {menuVariant === "editor" && canEditMenu ? (
                      <MenuCategoryHoursEditor
                        categoryKey={catKey}
                        hours={overrides.categoryHours?.[catKey]}
                        alwaysVisible={(overrides.alwaysVisibleCategoryKeys ?? []).includes(catKey)}
                        nowHhmm={nowHhmm ?? formatRestaurantLocalHhmm()}
                        timedMenuActive={anyTimedCategoryActive(
                          overrides.categoryHours,
                          nowHhmm ?? formatRestaurantLocalHhmm(),
                        )}
                        onSave={(next) => setCategoryHours(catKey, next)}
                      />
                    ) : null}
                  </div>
                  {menuVariant === "editor" && canEditMenu ? (
                    <button
                      type="button"
                      className="chip"
                      onClick={() => void setCategoryHidden(catKey, !catHidden)}
                      style={catHidden ? { borderColor: "rgba(251,191,36,0.55)" } : undefined}
                      title={catHidden ? tAdminUi("admin.editor.showCategoryTitle") : tAdminUi("admin.editor.hideCategoryTitle")}
                    >
                      {catHidden ? tAdminUi("admin.editor.showCategory") : tAdminUi("admin.editor.hideCategory")}
                    </button>
                  ) : null}
                </div>
                <div className="menuItemGrid menuItemGrid--cols2" style={guestHiddenByHours ? { opacity: 0.55 } : undefined}>
                  {sec.items.map((item, itemIdx) =>
                    menuVariant === "editor" && canEditMenu ? (
                      <div key={`${sec.categoryId ?? sec.labelKey ?? "s"}-${item.id}`} className="menuItemAdminWrap">
                        <div
                          className="menuItemAdminTools"
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          <span className="menuItemAdminToolsLabel">{tAdminUi("admin.editor.itemTools")}</span>
                          <button
                            type="button"
                            className="chip menuItemAdminToolBtn"
                            title={hiddenSet.has(item.id) ? tAdminUi("admin.editor.showItemTitle") : tAdminUi("admin.editor.hideItemTitle")}
                            onClick={() => void setHidden(item.id, !hiddenSet.has(item.id))}
                            style={hiddenSet.has(item.id) ? { borderColor: "rgba(251,191,36,0.55)" } : undefined}
                          >
                            {hiddenSet.has(item.id) ? tAdminUi("admin.editor.showItem") : tAdminUi("admin.editor.hideItem")}
                          </button>
                          <button
                            type="button"
                            className="chip menuItemAdminToolBtn"
                            disabled={orderSavingKey === catKey || itemIdx === 0}
                            title={tAdminUi("admin.editor.moveUpTitle")}
                            onClick={() => void moveItem(catKey, item.id, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="chip menuItemAdminToolBtn"
                            disabled={orderSavingKey === catKey || itemIdx >= sec.items.length - 1}
                            title={tAdminUi("admin.editor.moveDownTitle")}
                            onClick={() => void moveItem(catKey, item.id, 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="chip menuItemAdminToolBtn"
                            onClick={() => {
                              setPhotoModal(item);
                              setPhotoUrlDraft(item.imageUrl ?? "");
                              setPhotoUploadErr(null);
                            }}
                          >
                            {tAdminUi("admin.editor.photoBtn")}
                          </button>
                          <span className="menuItemAdminToolsLabel">{tAdminUi("admin.editor.badgesLabel")}</span>
                          {MENU_ITEM_BADGE_KEYS.map((badge) => {
                            const on = Boolean(item.badges?.includes(badge));
                            const label = tAdminUi(`admin.editor.badge.${badge}`);
                            return (
                              <button
                                key={badge}
                                type="button"
                                className={`chip menuItemAdminToolBtn menuItemAdminBadgeBtn${on ? ` menuItemAdminBadgeBtn--on menuItemAdminBadgeBtn--${badge}` : ""}`}
                                title={on ? tAdminUi("admin.editor.badgeOffTitle", { name: label }) : tAdminUi("admin.editor.badgeOnTitle", { name: label })}
                                aria-pressed={on}
                                onClick={() => void setItemBadge(item.id, badge, !on)}
                              >
                                <MenuItemBadgeMark badge={badge} locale={menuLocale} labeled={false} />
                                {label}
                              </button>
                            );
                          })}
                        </div>
                        <div style={hiddenSet.has(item.id) ? { opacity: 0.55 } : undefined}>
                          {hiddenSet.has(item.id) ? (
                            <div style={{ fontSize: 12, margin: "0 0 6px", color: "rgba(251,191,36,0.95)", fontWeight: 700 }}>
                              {tAdminUi("admin.editor.itemHidden")}
                            </div>
                          ) : null}
                          <MenuItem
                            item={item}
                            guestTablet
                            locale={menuLocale}
                            mediaPriority={itemIdx < 6}
                            onOpenDetails={openMenuItem}
                          />
                        </div>
                      </div>
                    ) : (
                      <MenuItem
                        key={`${sec.categoryId ?? sec.labelKey ?? "s"}-${item.id}`}
                        item={item}
                        guestTablet
                        locale={menuLocale}
                        mediaPriority={itemIdx < 6}
                        onOpenDetails={openMenuItem}
                      />
                    ),
                  )}
                </div>
              </div>
            );
          })}
        </section>
      </div>

      <aside
        aria-label={t("menu.order.aria")}
        ref={(el) => {
          cartRef.current = el;
        }}
        className={`menuCartDock menuPageCartCol${cartOpen ? " menuCartDock--open" : " menuCartDock--collapsed"}`}
        style={
          added
            ? {
                animation: "cart-shake 0.35s ease-out",
              }
            : undefined
        }
      >
        {cartOpen ? (
          <header className="menuCartDockHeader">
            <strong>{t("menu.order.title")}</strong>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="chip"
                onClick={(e) => {
                  e.stopPropagation();
                  applyCart(() => ({}));
                }}
                style={{ cursor: "pointer" }}
              >
                {t("menu.order.clear")}
              </button>
            </div>
          </header>
        ) : (
          <div aria-label={t("menu.order.openAria")} className="menuCartDockCollapsed">
            <div className="menuCartDockCollapsedHead">
              <span aria-hidden="true" className="menuCartDockIcon">
                🤵
              </span>
              <span className="menuCartDockCollapsedTitle">{t("menu.order.title")}</span>
            </div>
            {cartEntries.length > 0 ? (
              <ul className="menuCartDockPreview" aria-label={t("menu.order.previewAria")}>
                {cartEntries.slice(0, 4).map(([lineKey, line]) => (
                  <li
                    key={lineKey}
                    className="menuCartDockPreviewLine"
                    title={buildOrderLineName(menuCartLineToSnapshot(line), locale)}
                  >
                    {buildOrderLineName(menuCartLineToSnapshot(line), locale)}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="menuCartDockCollapsedStats">
              <span className="menuCartDockBadge">{cartBadgeCount}</span>
              <span className="menuCartDockCollapsedTotal">{cartTotal} Kč</span>
            </div>
            <p className="menuCartDockHint">{t("menu.order.tapToReview")}</p>
          </div>
        )}

        {cartOpen ? (
          <>
            <div style={{ display: "grid", gap: 8, maxHeight: "52vh", overflow: "auto", paddingRight: 2 }}>
              {cartEntries.map(([lineKey, l]) => (
                <div
                  key={lineKey}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    padding: 12,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <div>
                    <strong>{buildOrderLineName(menuCartLineToSnapshot(l), locale)}</strong>
                    <div className="textMuted2" style={{ fontSize: 13 }}>
                      {formatCzk(orderLineUnitPriceCzk(menuCartLineToSnapshot(l)))} / ks
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      className="chip"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyCart((prev) => {
                          const next = { ...prev };
                          const cur = next[lineKey];
                          if (!cur) return prev;
                          if (cur.qty <= 1) delete next[lineKey];
                          else next[lineKey] = { ...cur, qty: cur.qty - 1 };
                          return next;
                        });
                      }}
                    >
                      −
                    </button>
                    <span className="tabular-nums">{l.qty}</span>
                    <button
                      type="button"
                      className="chip"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyCart((prev) => {
                          const next = { ...prev };
                          const cur = next[lineKey];
                          if (!cur) return prev;
                          next[lineKey] = { ...cur, qty: cur.qty + 1 };
                          return next;
                        });
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <footer style={{ borderTop: "1px solid var(--border)", paddingTop: 12, marginTop: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
                <strong>{t("menu.order.total")}</strong>
                <strong className="tabular-nums">{formatCzk(cartTotal)}</strong>
              </div>
              {prepaidCheckout ? (
                <div className="billTipBlock" style={{ marginBottom: 12 }}>
                  <p className="textMuted2" style={{ margin: "0 0 8px", fontSize: 13, lineHeight: 1.45 }}>
                    {shouldUseWebPrepaidRedirect() ? t("menu.prepaid.payHintWeb") : t("menu.prepaid.payHint")}
                  </p>
                  <span className="billTipLabel" id="prepaid-tip-label">
                    {t("bill.tip")}
                  </span>
                  <div className="billTipChips" role="group" aria-labelledby="prepaid-tip-label">
                    {([0, 5, 10, 15] as const).map((pct) => {
                      const amount = Math.round((cartTotal * pct) / 100);
                      return (
                        <button
                          key={pct}
                          type="button"
                          className={`chip billTipChip ${prepaidTipPct === pct ? "chipActive billTipChip--active" : ""}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPrepaidTipPct(pct);
                          }}
                          style={{ cursor: "pointer" }}
                        >
                          <span>{pct} %</span>
                          <span className="billTipChipAmount">{formatCzk(amount)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {prepaidTipAmount > 0 ? (
                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
                      <span className="textMuted">{t("menu.prepaid.payTotal")}</span>
                      <strong className="tabular-nums">{formatCzk(prepaidPayTotal)}</strong>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {orderPosErrorKey ? (
                <p
                  role="alert"
                  style={{
                    color: orderPosErrorKey === "pos.error.orderQueued" ? "#fde68a" : "#fecaca",
                    fontSize: 14,
                    marginBottom: 8,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {t(orderPosErrorKey)}
                  {adminPreview && orderPosErrorDetail ? (
                    <>
                      <br />
                      <span className="textMuted2" style={{ fontSize: 13 }}>
                        {orderPosErrorDetail}
                      </span>
                    </>
                  ) : null}
                </p>
              ) : null}
              {adminPreview ? (
                <p className="textMuted2" style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.45 }}>
                  {tAdminUi("admin.editor.previewCartNote")}
                </p>
              ) : null}
              <button
                type="button"
                className="btnPrimary"
                disabled={cartEntries.length === 0 || orderConfirmLoading || Boolean(prepaidPayment)}
                onClick={(e) => {
                  e.stopPropagation();
                  void confirmOrder();
                }}
                style={{ width: "100%", cursor: "pointer" }}
                title={adminPreview ? tAdminUi("admin.editor.previewConfirmTitle") : undefined}
              >
                {orderConfirmLoading
                  ? "…"
                  : prepaidCheckout
                    ? t("menu.prepaid.confirmPay")
                    : t("menu.order.confirm")}
              </button>
            </footer>
          </>
        ) : null}
      </aside>

      {prepaidPayment ? (
        <XpayQrDialog
          payment={prepaidPayment}
          tableFields={posTableFields()}
          onClose={() => {
            setPrepaidPayment(null);
            // Nový pokus dostane nové clientRequestId (starý pending se zruší při create).
            prepaidClientRequestIdRef.current = null;
            void postPosJsonData("/api/pos/xpay/cancel", {
              ...posTableFields(),
              paymentId: prepaidPayment.paymentId,
            });
          }}
          onPrepaidFulfilled={onPrepaidFulfilled}
        />
      ) : null}

      {orderConfirmedOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("menu.confirmed.aria")}
          onClick={() => setOrderConfirmedOpen(false)}
          className="modalOverlay modalOverlay--60"
        >
          <div onClick={(e) => e.stopPropagation()} className="modalCard">
            <strong className="modalTitle">{t("menu.confirmed.title")}</strong>
            <p className="textMuted" style={{ margin: 0 }}>
              {t("menu.confirmed.body")}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="chip"
                onClick={() => setOrderConfirmedOpen(false)}
                style={{ cursor: "pointer" }}
              >
                {t("menu.confirmed.close")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {customizeItem ? (
        <MenuItemOrderModal
          item={customizeItem}
          open
          onClose={() => setCustomizeItem(null)}
          onConfirm={(result) => {
            addToCartDirect(customizeItem, {
              dotykackaPicks: result.dotykackaPicks,
              excludedIngredients: result.excludedIngredients,
            });
            setCustomizeItem(null);
          }}
          t={t}
          locale={menuLocale}
        />
      ) : null}

      {cartPendingModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("menu.cart.pendingWarningTitle")}
          onClick={() => setCartPendingModal(null)}
          className="modalOverlay modalOverlay--60"
        >
          <div onClick={(e) => e.stopPropagation()} className="modalCard">
            <strong className="modalTitle">{t("menu.cart.pendingWarningTitle")}</strong>
            <p className="textMuted" style={{ margin: 0 }}>
              {t("menu.cart.pendingWarningBody")}
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 12 }}>
              <button type="button" className="chip" onClick={() => setCartPendingModal(null)} style={{ cursor: "pointer" }}>
                {t("menu.cart.pendingCancel")}
              </button>
              <button
                type="button"
                className="btnPrimary"
                onClick={() => {
                  void (async () => {
                    await resetPendingOrderConfirmedState();
                    const next = cartPendingModal;
                    if (next) setCart(next);
                  })();
                }}
                style={{ cursor: "pointer" }}
              >
                {t("menu.cart.pendingConfirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {menuVariant === "editor" && photoModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tAdminUi("admin.editor.photoModalAria")}
          onClick={() => setPhotoModal(null)}
          className="modalOverlay modalOverlay--60"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="modalCard"
            style={{ maxWidth: 480 }}
          >
            <strong className="modalTitle">{tAdminUi("admin.editor.photoModalTitle", { name: photoModal.name })}</strong>
            <p className="textMuted2" style={{ margin: "8px 0 12px", fontSize: 13 }}>
              {tAdminUi("admin.editor.photoModalHint")}
            </p>
            <p className="textMuted2" style={{ margin: "0 0 12px", fontSize: 13 }}>
              {tAdminUi("admin.editor.photoModalLandscape")}
            </p>
            <p className="textMuted2" style={{ margin: "0 0 12px", fontSize: 13 }}>
              {tAdminUi("admin.editor.photoModalMax")}
            </p>
            <p className="textMuted2" style={{ margin: "0 0 12px", fontSize: 13 }}>
              {tAdminUi("admin.editor.photoModalPriority")}
            </p>
            <div style={{ marginBottom: 12 }}>
              <FilePickButton
                className="chip"
                accept="image/jpeg,image/png,image/webp,image/gif"
                disabled={photoSaving || photoUploading || !restaurantId}
                onFile={(f) => void uploadMenuPhotoFile(f)}
              >
                {photoUploading ? tAdminUi("admin.editor.photoUploading") : tAdminUi("admin.editor.photoPickFile")}
              </FilePickButton>
            </div>
            {photoUploadErr ? (
              <p role="alert" style={{ margin: "0 0 12px", color: "#fecaca", fontSize: 14 }}>
                {photoUploadErr}
              </p>
            ) : null}
            <label style={{ display: "grid", gap: 6 }}>
              <span>{tAdminUi("admin.editor.photoUrlLabel")}</span>
              <input
                className="chip"
                value={photoUrlDraft}
                onChange={(e) => setPhotoUrlDraft(e.target.value)}
                placeholder={tAdminUi("admin.editor.photoUrlPlaceholder")}
                style={{ padding: "10px 12px", width: "100%", boxSizing: "border-box" }}
                autoComplete="off"
                disabled={photoUploading}
              />
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16, justifyContent: "flex-end" }}>
              <button
                type="button"
                className="chip"
                onClick={() => setPhotoModal(null)}
                disabled={photoUploading}
                style={{ cursor: "pointer" }}
              >
                {tAdminUi("admin.editor.photoCancel")}
              </button>
              <button
                type="button"
                className="chip"
                disabled={photoSaving || photoUploading}
                onClick={() => void deletePhoto()}
                style={{ cursor: "pointer" }}
              >
                {tAdminUi("admin.editor.photoDelete")}
              </button>
              <button
                type="button"
                className="btnPrimary"
                disabled={photoSaving || photoUploading}
                onClick={() => void savePhotoUrl()}
                style={{ cursor: "pointer" }}
              >
                {photoSaving ? "…" : tAdminUi("admin.editor.photoSave")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
