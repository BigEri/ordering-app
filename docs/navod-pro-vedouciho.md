# Administrace Tableflow — návod pro vedoucího

**Adresa:** https://app.tableflow.cz/admin  
**Přihlášení:** e-mail a heslo. **Můj účet** (změna hesla) je vlevo dole v menu, pod e-mailem, nad **Odhlásit**.

Po přihlášení jste rovnou v **Menu** své provozovny. Vlevo jsou záložky. Ceny a jídla se berou z **pokladny** (Dotykačka nebo Storyous — podle toho, co je u provozovny zvolené). V Tableflow je jen skrýváte, řadíte, fotíte a překládáte.

---

## Menu

Hlavní stránka. Vidíte stejné menu jako host na tabletu, plus tlačítka úprav.

**Nahoře**
- **Jazyk náhledu** — jak menu vypadá v daném jazyce (samotné překlady se píší jinde).
- **Náhled pro zákazníka** — otevře menu tak, jak ho vidí host. Objednávky z náhledu do pokladny nejdou.
- **Překlady jazyků** — názvy a popisy v EN / KO (viz níže).
- **Obnovit z Dotykačky** nebo **Obnovit ze Storyous** — stáhne aktuální jídla a ceny a obnoví tablety. Použijte po změně v pokladně.

**U kategorie**
- **Skrýt kategorii / Zobrazit kategorii** — celá sekce zmizí nebo se vrátí hostům.

**U jídla (lišta Úpravy)**
- **Skrýt / Zobrazit** — položka zmizí z tabletu, v pokladně zůstane.
- **↑ ↓** — pořadí v kategorii (jen v Tableflow, ne v pokladně).
- **Foto** — nahrát soubor (JPEG/PNG/WebP, max. 5 MB) nebo vložit HTTPS odkaz. Lepší jsou fotky **na šířku** (16:9).

Skrytí jen tady (bez změny v pokladně) se na tabletu projeví po obnovení stránky. Nové ceny z pokladny až po **Obnovit z Dotykačky** nebo **Obnovit ze Storyous**.

---

## Překlady menu

Otevře se z Menu tlačítkem **Překlady jazyků**.

Přepněte jazyk nahoře. V **češtině** většinou nic nevyplňujte — prázdné pole = text z pokladny. Doplňujte hlavně **angličtinu** a **korejštinu**.

**Co se dá vyplnit**
1. **Kategorie** — nadpisy sekcí (Předkrmy, Hlavní jídla…).
2. **Položky** — název, volitelný popis, ingredience („odebrat z jídla“).
3. **Doplňky** — názvy příloh a úprav u jídla (z pokladny).

Změna se uloží, když **odejdete z pole** (klik jinam / Tab), přepnete jazyk, nebo kliknete **Uložit**.

Ingredience: **Interní název** je klíč (stejný ve všech jazycích), **Zobrazení v menu** je text, který vidí host.

---

## Uživatelé

Účty do administrace této provozovny.

**Přidat účet:** e-mail, heslo (min. 8 znaků), role → **Uložit**.
- **Personál** — párování tabletů, obnova menu, běžný provoz.
- **Vedoucí (admin)** — totéž plus úpravy úvodní obrazovky a uživatelů.

**Seznam:** u personálu **Odebrat** (ztratí přístup) nebo **Reset hesla** (nové heslo, min. 8 znaků, pak potvrdit). Jiného vedoucího odebrat nemůžete — to umí jen technik. Sebe taky ne.

Stejný e-mail znovu s novým heslem účet taky obnoví.

Heslo sobě měňte v **Můj účet** (vlevo dole), ne tady.

---

## Zařízení

Tablety u stolů, online/offline, stůl v pokladně, verze aplikace.

**Tlačítka nahoře**
- **Obnovit seznam** — jen aktualizuje tuto stránku, na tablety nic nepošle.
- **Vynutit obnovení všech tabletů** — všechny online tablety se do ~15 s obnoví.
- **Obnovit menu z pokladny** — nové ceny/jídla z pokladny + obnoví tablety.
- **Párování u stolů** — nový tablet (viz další kapitola).

**U každého tabletu**
- **Upravit stůl** — přesunout tablet na jiný stůl z pokladny.
- **Aktualizovat APK** — nová verze aplikace na tabletu (potvrdit dialog). Tablet musí být online. Aktualizace jde jen z Tableflow (Zařízení).
- **Vynutit obnovení** — zaseklý tablet / divné menu. Musí mít internet.
- **Odstranit zařízení** — tablet zmizí ze seznamu; u stolu ho znovu spárujte.

Nahoře je **Stav API** — zelená hláška u pokladny = objednávky můžou chodit. Žlutá = propojení není hotové (záložka **Dotykačka** nebo **Storyous**).

---

## Párování tabletu

Ze **Zařízení** → **Párování u stolů**, nebo z QR na tabletu.

1. Na tabletu je 6místný kód (vyprší — zadejte vždy aktuální).
2. Kód opsat sem.
3. Vybrat **stůl z pokladny** (ne jen název z plánku — jde o stůl v pokladně).
4. **Spárovat tablet**.
5. Na tabletu počkat, nebo znovu otevřít menu.

Když seznam stolů chybí, není hotové propojení v záložce **Dotykačka** nebo **Storyous**.

---

## Úvodní obrazovka

Fotky a rozložení první obrazovky tabletu (výběr jazyka). Vpravo je živý náhled.

**Rozložení:** mozaika · dvě poloviny · čtyři čtvrtiny · jedna plocha (střídání fotek).

**Obrázky** (max. 6, max. 10 MB)
- **Nahrát** — soubor z počítače (uloží se hned).
- **Vybrat z menu** — už nahrané fotky jídel.
- nebo vložit HTTPS odkaz a kliknout **Uložit**.

Pořadí řádků = pořadí střídání. Každý řádek jiná fotka. **Otevřít welcome** ukáže výsledek v novém okně.

---

## Dotykačka

Propojení s pokladnou Dotykačka. Záložka je jen u provozovny s Dotykačkou.

1. **Připojit Dotykačku (OAuth)** — přihlášení k účtu Dotypos.
2. Vybrat **pobočku** ze seznamu (ne Cloud ID — to je účet, pobočka je konkrétní provozovna).
3. Vyplnit, pokud používáte přivolání / účet (bez toho tlačítka na tabletu neodešlou nic):
   - produkt **Přivolání obsluhy** (položka 0 Kč v Dotyce, jde na účet stolu hosta)
   - produkt **Žádost o platbu** (stejný princip)
   - stůl **Tableflow obsluha** — teď se nepoužívá (volání jdou na účet hosta)
4. **Uložit pobočku a mapu**.

**Odpojit / Zapnout** — dočasně vypne odesílání do Dotyky. **Mapa produktů** a **API base** neměňte, pokud k tomu nemáte pokyn od technika.

Stav nahoře: **aktivní** = v pořádku. Červená chyba = znovu OAuth, nebo volat technika.

---

## XPay (Dotypay)

Platba kartou na tabletu. Záložka je jen u provozovny s Dotykačkou (u Storyous chybí — tam se kartou na tabletu neplatí). Host naskenuje QR a zaplatí na svém telefonu (Visa, Mastercard, Apple Pay, Google Pay). Hotovost a mix dál volají obsluhu.

1. Vložit **API klíč** z Dotypay back office.
2. **Prostředí:** **Sandbox** je test (peníze se nestrhnou). **Produkce** je ostrá platba v korunách.
3. **Uložit**.

**Zapnout XPay / Vypnout XPay** — vypnutí schová platbu kartou na tabletu. Stav **aktivní** = host může platit. **nenapojeno** = chybí klíč. **Obnovit stav** jen znovu načte tuto stránku.

**Platba předem** — volitelný režim jen u Dotykačky + aktivního XPay. Host nejdřív zaplatí kartou (na **tabletu** QR → platba na telefonu; na **veřejném webu** přímo platební stránka), teprve po úspěšné platbě jde objednávka do pokladny a kuchyně. Bez zaplacení se v Dotykačce nic neobjeví. Na webu host zadá číslo stolu (nebo otevře odkaz s `?table=`). Spropitné u checkoutu je povolené; hotovost ne — **přivolání obsluhy** zůstává. Další kola objednávek zůstávají prepaid, dokud režim v adminu nevypnete. Když po kartě pokladna neodpoví, Tableflow zkouší znovu a zapíše chybu do auditu (automatický refund není). Nezaplacený QR / webová platba Tableflow po ~5 minutách zruší (špička); platební odkaz u Nexi má stejné TTL jako běžná platba stolu (hodiny), ať stránka nehlásí „expired“. Vypnutí = klasický tok (objednávka hned, platba později).

Sandbox z veřejné dokumentace Nexi je v eurech: Tableflow otevře platební stránku v eurech (částka z účtu se přepočte) a účet v Dotykačce uzavře v Kč. Ostrý český klíč z Dotypay ukáže stejnou stránku v korunách. Klíč do produkce nedávejte, dokud nemáte jít naostro.

---

## Storyous

Propojení s pokladnou Storyous. Záložka je jen u provozovny se Storyous.

1. Na serveru musí být **STORYOUS_CLIENT_ID** a **STORYOUS_CLIENT_SECRET** (to doplňuje technik).
2. Vyplnit **Merchant ID**, načíst provozovny a vybrat **Place ID**.
3. **Ověřit a uložit**.

Tablety se pářují ke stolům ze Storyous. Objednávky, přílohy a štítky jdou do pokladny.

**Jeden stůl = jeden účet.** Má-li stůl v pokladně otevřený účet, další objednávky z tabletu se přidají do něj (i když ho založila obsluha). Nový účet vznikne jen u prázdného stolu.

**Účet na tabletu odpovídá pokladně** — včetně položek naťukaných obsluhou, storen a změn cen. Žádost o účet u prázdného stolu do pokladny nejde; host uvidí „Na účtu zatím nic nemáte“.

Přivolání obsluhy a žádost o účet se ve Storyous zaúčtují jako **položka 0 Kč s poznámkou** — účet se tím nezavře a host je na tabletu nevidí. Kartou na tabletu se u Storyous neplatí; obsluha účtuje v pokladně. Jakmile obsluha účet uzavře, tablet se vynuluje a vrátí na úvod: po zaplacení ukáže **Zaplaceno**, jinak **Účet vystaven**.

V pokladně musí existovat **variabilní položka za 0 Kč**, jinak přivolání obsluhy a žádost o účet z tabletu neodejdou.

**Odpojit / Zapnout** — dočasně vypne odesílání do Storyous.

---

## Můj účet

Jen **změna vlastního hesla**: staré → nové (min. 8 znaků, dvakrát) → **Uložit nové heslo**.

---

## Veřejné menu ↗

Odkaz vlevo. Menu v prohlížeči, jak ho vidí host (bez tabletu). Hodí se na kontrolu fotek a překladů. Objednávka z náhledu adminu na stůl nejde. Když je u provozovny zapnutá **platba předem**, host může na veřejném webu (úvod → jazyk → menu) zadat stůl, zaplatit kartou a teprve potom jde objednávka do Dotykačky.

---

## Rychlá pomoc

| Co potřebujete | Kam | Co kliknout |
|----------------|-----|-------------|
| Nový tablet u stolu | Zařízení → Párování | **Spárovat tablet** |
| Staré ceny z pokladny | Menu | **Obnovit z Dotykačky** nebo **Obnovit ze Storyous** |
| Staré ceny na všech tabletech | Zařízení | **Obnovit menu z pokladny** |
| Platba kartou (jen Dotykačka) | XPay (Dotypay) | API klíč, **Sandbox** nebo **Produkce**, **Uložit** |
| Zaseklý tablet | Zařízení | u tabletu **Vynutit obnovení** |
| Schovat jídlo jen na tabletu | Menu | u jídla **Skrýt** |
| Fotka jídla | Menu | u jídla **Foto** |
| Anglický / korejský název | Menu → Překlady | vyplnit pole, odejít z něj |
| Účet pro obsluhu | Uživatelé | role Personál → **Uložit** |
| Nová verze appky na tabletu | Zařízení | **Aktualizovat APK** |

**Volat technika:** párování opakovaně selhává, pokladna hlásí chybu, nejde více tabletů najednou, nebo si nejste jistí u OAuth, Merchant ID nebo API klíče k platbě kartou.
