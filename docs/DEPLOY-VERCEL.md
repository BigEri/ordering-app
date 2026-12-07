# Nasazení na Vercel (ordering-app)

## Proč po deployi vidíte „Application error“

Úvodní stránka i layout **hned volají databázi** (Prisma). Bez správného nastavení server spadne.

Nejčastější příčiny:

1. Chybí **`DATABASE_URL`** ve Vercel Environment Variables
2. Migrace nebyly spuštěny (`prisma migrate deploy`)
3. Chybí **`APP_AUTH_SECRET`** (admin přihlášení)

---

## Minimální postup

### 1) PostgreSQL (Neon)

1. [neon.tech](https://neon.tech) → nový projekt
2. Zkopírujte **pooled** connection string (pro Vercel / serverless)
3. Uložte si i **direct** URL (pro migrace z PC)

### 2) Vercel → Environment Variables

V projektu: **Settings → Environment Variables** (Production + Preview):

| Proměnná | Hodnota |
|----------|---------|
| `DATABASE_URL` | pooled URL z Neonu |
| `APP_AUTH_SECRET` | dlouhý náhodný řetězec (stejný jako lokálně) |
| `NEXT_PUBLIC_APP_URL` | `https://vase-app.vercel.app` nebo vaše doména |
| `S3_BUCKET` | bucket pro fotky menu a úvodní stránky |
| `S3_ACCESS_KEY_ID` | přístupový klíč (R2 / S3) |
| `S3_SECRET_ACCESS_KEY` | tajný klíč |
| `S3_PUBLIC_URL_BASE` | veřejná URL bucketu (R2 public URL nebo CDN) |
| `S3_REGION` | u R2: `auto` |
| `S3_ENDPOINT` | u R2: `https://<accountid>.r2.cloudflarestorage.com` |
| `S3_FORCE_PATH_STYLE` | u R2: `1` |
| `PUBLIC_RESTAURANT_ID` | UUID ukázkové provozovny Tableflow — **doporučené** při více klientech v DB (viz níže) |

Volitelně doplňte z `.env.example` (Dotykačka, `BOOTSTRAP_TOKEN`, …).

### Více provozoven — výchozí úvodní stránka (`PUBLIC_RESTAURANT_ID`)

Když v databázi budou **klienti i vaše provozovna**, nastavte na produkci:

| Proměnná | Hodnota |
|----------|---------|
| `PUBLIC_RESTAURANT_ID` | UUID **ukázkové** provozovny Tableflow (ne klienta) |

UUID je v adminu v URL detailu provozovny: `/admin/restaurants/<uuid>`.

**Co to řeší:** anonymní návštěvník na `https://app.tableflow.cz` (bez tabletu, bez cookies) vždy uvidí tuto provozovnu — fotky z **Admin → Úvodní stránka**, název, veřejné menu. Klientské restaurace se na holou doménu nepropíší.

**Co to neovlivní:** tablet spárovaný u stolu klienta — ten má prioritu (vazba zařízení) a správně ukazuje menu klienta.

**Doporučení u ukázkové provozovny:**

1. V **Úvodní stránka** použijte neutrální fotky nebo výchozí ilustrace (`/images/…`), ne reálné fotky z provozu klienta.
2. Po změně env na Vercelu proveďte **Redeploy**.
3. Ověřte v **anonymním okně** — měla by se zobrazit jen vybraná provozovna.

Bez `PUBLIC_RESTAURANT_ID` při více řádcích v tabulce `restaurant` anonymní návštěvník nedostane konkrétní provozovnu (generické fotky na úvodu). Při **jediné** provozovně v DB se použije automaticky ta — proto před přidáním klientů nastavte env, nebo mějte v DB vždy aspoň dvě provozovny (ukázka + klient).

### Sentry — sledování chyb (volitelné, free plán)

Aplikace už má `@sentry/nextjs` — stačí DSN na Vercelu:

| Proměnná | Hodnota |
|----------|---------|
| `NEXT_PUBLIC_SENTRY_DSN` | DSN z projektu na [sentry.io](https://sentry.io) (Next.js) |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `production` |
| `SENTRY_DSN` | stejné DSN (volitelně, pro server) |

Po **Redeploy** ověřte v adminu **Zařízení → Stav API** („Sledování chyb je zapnuté“).  
Testovací událost: `POST /api/admin/sentry-test` (přihlášený admin) — v Sentry uvidíte zprávu „test ze administrace“.

Bez DSN se Sentry nespustí — provoz kiosku tím není ovlivněn.

### Obrázky (Cloudflare R2 — stručně)

1. R2 → Create bucket → zapněte **Public access** (nebo custom domain).
2. **Manage R2 API tokens** → token s oprávněním Object Read & Write pro bucket.
3. `S3_PUBLIC_URL_BASE` = veřejná URL z R2 (např. `https://pub-….r2.dev`).
4. Po deployi: `GET /api/health` → `"imageStorage": "s3"`.

Bez S3 env zůstane režim `local` — na Vercelu fotky po redeploy zmizí.

### 3) Migrace databáze (z PC, jednou)

```powershell
cd ordering-app
$env:DATABASE_URL="postgresql://... DIRECT URL z Neonu ..."
npx prisma migrate deploy
```

### 4) Redeploy

Vercel → **Deployments** → poslední deploy → **Redeploy**.

---

## Build na Vercelu

Repozitář používá:

```json
"postinstall": "prisma generate",
"build": "prisma generate && next build"
```

Tím se na Vercelu vygeneruje Prisma Client před `next build`.

### Ignored Build Step (website-only)

Projekt **ordering-app** (`app.tableflow.cz`) má v kořenovém `vercel.json` `ignoreCommand`:

```bash
git diff --quiet HEAD^ HEAD -- . ':!website'
```

Vercel polarita: **exit 0 = skip (Ignored)**, **exit 1 = build**.  
`git diff --quiet` tedy přesně sedí: změna jen ve `website/` → žádný diff mimo `website/` → exit 0 → **build se nespustí**. Změna v app kódu → exit 1 → build běží.

Marketing www (`www.tableflow.cz`) je samostatný Vercel projekt **tableflow**, deploy jen CLI z `website/` — **Git na tableflow nepřipojovat**.

---

## Ověření

- Otevřete URL projektu — měla by se načíst úvodní stránka (ne „Application error“).
- `GET /api/setup/status` — JSON `{ ok: true, ... }` pokud DB funguje.

---

## Staging (test před produkcí)

Cíl: testovat změny **bez** zásahu do živé DB a bez ostrých klientských Dotykaček. Produkce (`main` → `app.tableflow.cz`) se nemění.

| Vrstva | Staging | Production |
|--------|---------|------------|
| Git | větev **`staging`** | `main` |
| Vercel | Preview deploy + **stabilní alias** větve `staging` | Production |
| Neon | **čistá** DB (seed) — **nikdy** klon/live data | produkční DB |
| XPay | sandbox / Nexi test klíč u staging provozovny | ostrý CZK klíč u živé venue |
| Dotykačka | Erikův stávající cloud (test) | vlastní cloud živé venue |
| Tablet | jeden přístroj: Admin → **Nastavení URL** přepnout staging alias ↔ `https://app.tableflow.cz` | výchozí APK URL |

### Vercel Preview env (jen Preview — Production neměnit)

Nastavte **Environment = Preview** (případně jen pro větev `staging`, pokud to UI dovolí):

| Proměnná | Poznámka |
|----------|----------|
| `DATABASE_URL` | pooled URL **staging** Neon DB |
| `DIRECT_URL` nebo `DATABASE_URL_UNPOOLED` | direct URL stejné staging DB (migrace) |
| `APP_AUTH_SECRET` | **nový** náhodný řetězec (ne z produkce) |
| `BOOTSTRAP_TOKEN` | náhodný token (setup / bootstrap) |
| `DOTYKACKA_TOKEN_ENCRYPTION_KEY` | 64 hex znaků (nový klíč pro staging) |
| `NEXT_PUBLIC_APP_URL` | HTTPS alias Preview větve `staging` (po prvním deployi doplňte a Redeploy) |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `staging` |
| `PUBLIC_RESTAURANT_ID` | UUID seednuté staging provozovny |
| `S3_*` | sdílený R2 s produkcí je OK |

**Hard rule:** Preview `DATABASE_URL` **nesmí** být produkční connection string. Build spouští `prisma migrate deploy` — sdílená DB = zásah do live.

### Po deployi větve `staging`

1. Otevřete Preview alias → `/admin` (nebo `/setup` pokud DB ještě nemá admina).
2. Dotykačka: v adminu provozovny **Připojit** (OAuth) — redirect musí sedět na staging `NEXT_PUBLIC_APP_URL`.
3. XPay: u staging provozovny **Prostředí = sandbox** + Nexi test klíč.
4. Smoke: menu v prohlížeči; volitelně tablet s URL staging alias; pak tablet zpět na `app.tableflow.cz`.

Custom doména `staging.tableflow.cz` je později volitelná.

---

## Tablety (Android)

V APK je výchozí **`base_url`** = `https://app.tableflow.cz` (stejně jako `NEXT_PUBLIC_APP_URL`). Staré adresy `*.vercel.app` se při startu APK automaticky přepíší.

Bez nové APK: na tabletu v režimu Admin podržte obrazovku → **Nastavení URL** → `https://app.tableflow.cz` (produkce) nebo Preview alias větve `staging` (test).

**Nahrávání fotek v adminu:** výběr souboru musí v nativní vrstvě WebView obsloužit `WebChromeClient.onShowFileChooser` (jinak tlačítko „Vybrat soubor“ v prohlížeči v APK nic neudělá — v Chrome na PC to funguje). Alternativa bez úpravy APK: vložit **URL obrázku** (HTTPS) místo uploadu ze zařízení.
