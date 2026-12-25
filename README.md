# ⚡ Akční Rohlík

![Akční Rohlík](docs/screenshot.webp)

Osobní appka nad rohlik.cz a kosik.cz pro rychlejší nakupování akčních produktů (obchod se přepíná v hlavičce). Místo nekonečného seznamu
ukáže **jednu kartu na druh potraviny** (Káva, Příkrmy, Sprchové gely, Jogurty…) s nejvíce zlevněným
reprezentantem. Klik otevře „složku“ (overlay jako na iPhonu) se všemi akčními produkty daného druhu –
s obrázkem, akční cenou, původní cenou, slevou a tlačítkem do košíku.

## Spuštění

```bash
npm install
npm run dev              # API (Hono, :3001) + Vite (:5173)
```

Port API jde změnit proměnnou `API_PORT` (čte ji `server/dev.ts` i proxy ve `vite.config.ts`), např. když už jedna instance běží.

Otevři http://localhost:5173. Druhy jsou seskupené do sekcí (accordion: otevřená je nejvýš jedna, po načtení jsou všechny sbalené, ostatní ukazují náhled 6 druhů z různých podskupin) podle hlavní kategorie Rohlíku, v pořadí Rohlíku. Řazení je „jako v regálu“: karty jdou v pořadí uzlů ze stromu kategorií Rohlíku, seskupené do podskupin s mezititulkem (např. všechny jogurty pohromadě, majonézy vedle tatarek); druhy s víc než 12 produkty se dělí o úroveň hlouběji, pokud to stihnou (časový rozpočet 4 s na kategorii kvůli limitu funkce). Produkty ve složce jdou podle názvu bez gramáže a jednotkové ceny, sleva je jen štítek. Lišta nahoře skáče na kategorii. Akce se stahují po hlavních kategoriích (karty naskakují postupně,
celé první načtení ~30–60 s) a cachují se na 6 hodin do `data/` (v gitu ignorováno).
Tlačítko „Obnovit“ vynutí nové stažení.

## Reálné slevy

Po otevření složky se u produktů ukáže štítek podle historie cen z [Hlídače shopů](https://www.hlidacshopu.cz/metodika/):
*Reálně −25 %*, *Běžná cena*, *Nedávno stejná cena*, *Nedávno levnější – 25 Kč* (nejnižší cena za 30 dní před akcí) nebo *Dražší než obvykle* (ceny jsou v bublině).
Hlídač počítá slevu z nejnižší ceny za 30 dní před akcí, jinak z nejčastější ceny za 90 dní. Štítek chybí, když produkt nezná
nebo má jinou cenu než appka (ceny závisí na místě doručení).

Druhý řádek srovnává cenu s posledním rokem: *Nejlepší cena za rok*, nebo *Bývá i za 22,90 Kč · 5× za rok* (nejnižší cena
a kolikrát byl produkt levnější než teď; zlevňování v kuse je jedna akce). Při historii kratší než 180 dní se neukáže.

`POST /api/<obchod>/real-discounts {paths}` (`server/hlidac.ts`) se ptá `https://api.hlidacshopu.cz/v2/detail?url=` jen na
produkty z otevřené složky, nejvýš 4 souběžně, a výsledky drží 6 h v `data/hlidac-<obchod>.json`. API není zdokumentované
a může se změnit; při výpadku štítky jen chybí.

## Nákupní seznam

Tlačítko „Nákupní seznam“ (nebo `#seznam` v URL) přepne na textové pole, kam vložíš nákupní seznam. Každá položka
(řádek, nebo části oddělené čárkou / „ a “; odrážky a „2x“/„3 ks“ se odstraní, počet kusů se pamatuje) se napáruje
**jen na produkty v akci**, které už appka má – bez dalších požadavků na Rohlík (`src/listMatch.ts`):

- bez diakritiky a s hrubým českým „stemmingem“ (*Sulanky* = *Šulánky*, *Cukety* = *Cuketa*, *Baterie aaa* najde *Varta … AAA baterie*),
- vyhrává produkt, kde je slovo „hlavou“ názvu (*Rajčata oválná*, *Bramborové šulánky*) nebo sedí na druh z Rohlíku;
  příchutě (*čokoláda s pomerančem*, *pomerančová limonáda*) jsou jen „možná“,
- víceznačná slova (vyskytují se ve ≥3 hlavních kategoriích, např. *pomeranč*) se řídí sousedy na stejném řádku:
  u „pomeranče, mandarinky“ najdou mandarinky ovoce, takže Mirinda Pomeranč se pro pomeranče nabídne jen jako „možná“
  a položka je „v akci není“ s odkazem na hledání na rohlik.cz.

Kliknutím na „Použít tenhle“ se volba pro danou položku zapamatuje (v `localStorage`, stejně jako text seznamu).
„Přidat do košíku vše nalezené“ přidá nejlepší shody postupně (s počtem kusů ze seznamu).

## Obchody (konektory)

Přepínač v hlavičce volí obchod; volba se pamatuje v `localStorage`. Košík a zapamatované volby nákupního seznamu
jsou po obchodech (text seznamu je společný), akce se cachují zvlášť (`data/rohlik-*.json`, `data/kosik-*.json`).
Obchod s nabídkou podle adresy implementuje v konektoru `address` (`suggest`, `resolve` → region) a API pak dostává `?address=`.

- **Rohlík** – `server/providers/rohlik/`, viz níže. **Akce se liší podle skladu, který místo obsluhuje** (Praha a Plzeň,
  Brno, Hradec a Liberec, Budějovice, Ostrava a Olomouc mají každý jiný sortiment akcí – rozdíl jsou stovky produktů;
  akční ceny jsou skoro stejné). Bez zvoleného místa Rohlík hádá podle IP, takže by všichni viděli nabídku pro místo
  serveru – appka se proto ptá na město nebo PSČ stejně jako u Košíku. Místo se ověří přes našeptávač webu
  (`GET /api/v3/address/autocomplete?query=` → `POST /api/v4/address/autocomplete/confirm` s hlavičkou
  `X-Custom-SessionId` → `warehouseId`), server pak pro každý sklad drží anonymní session přepnutou přes
  `POST /services/frontend-service/delivery-zone/set` (stačí obec a souřadnice, adresa se neukládá) a cachuje akce
  zvlášť podle skladu (`data/rohlik-w<sklad>-part-*.json`).
- **Košík** – `server/providers/kosik/`. **Akce a ceny se liší podle místa doručení** (cenová zóna + sklad; např. Brno má
  jiné akce než Praha), proto se appka při prvním přepnutí na Košík zeptá na město nebo PSČ (modal s našeptávačem,
  změna přes 📍 v hlavičce, uloženo v `localStorage`). Server pro každé místo založí anonymní session jako web
  (`configuration/web` → cookie `X-Ksp-Token`, pak `PUT cart/address {address}`) a cachuje akce zvlášť podle zóny
  (`data/kosik-z<zóna>-w<sklad>-part-*.json`). Položky košíku appky, které v aktuální nabídce nejsou, okno košíku označí.
  Neoficiální API webu (`https://www.kosik.cz/api/front/…`), bez přihlášení:
  `page/products?slug=akce/<kategorie>/…` vrací podkategorie, počet a prvních 10 produktů s akční i původní cenou,
  další stránky jsou přes `POST products/more {cursor, limit}`. Hlavní kategorie = podkategorie stránky akcí, které jsou
  i v hlavním menu (`menu/main`, bez Lékárny Dr. Max). Strom akcí obsahuje i průřezové podkategorie (XXL balení, BIO,
  Doplňte si špajz, Mikuláš a Vánoce…), proto se produkt mezi sourozenci přiřadí tomu, který se s ostatními překrývá
  nejméně, a v něm dál do nejhlubšího uzlu. Největší kategorie (Trvanlivé) se stahuje ~10 s.

**Nový obchod:** složka `server/providers/<id>/` s objektem typu `Provider` (`server/providers/types.ts`: `site` = kořen webu, `tops()` =
hlavní kategorie, `fetchPart(top)` = druhy s produkty), registrace v `server/providers/index.ts` a záznam v `src/stores.ts`
(texty, adresa webu, kód bookmarkletu pro doplnění košíku). Cache, API (`/api/<id>/deals`) i frontend jsou společné.

## Proměnné prostředí (`.env`, necommituj)

| Proměnná | Význam |
| --- | --- |
| `APP_PASSWORD` | volitelné; když je nastavené, `/api/*` vyžaduje HTTP Basic s tímto heslem |

## Košík a přenos do obchodu

Appka se k účtu v obchodě **nepřihlašuje** (funguje i přihlášení přes Facebook). Tlačítko u produktu ho přidá do
lokálního košíku (`localStorage`, `src/cart.ts`), který je vidět v horní liště; po kliknutí se otevře okno s úpravou množství.

Do skutečného košíku ho přenese **bookmarklet** (`src/bookmarklet.ts`, kód pro jednotlivé obchody v `src/stores.ts`),
pro každý obchod vlastní:

1. V okně košíku přetáhni „Do košíku Rohlíku“ / „Do Košíku.cz“ do lišty záložek (jednou).
2. Na webu obchodu (přihlášený) klikni na tu záložku a povol vyskakovací okno.
3. Bookmarklet otevře appku s `#export` (Rohlík) nebo `#export:kosik`, ta mu přes `postMessage` pošle košík a okno zavře.
   Pak bookmarklet zavolá stejný endpoint jako web a doplní jen chybějící kusy – opakované spuštění nic nezdvojí.
   Rohlík: `POST /services/frontend-service/v2/cart`. Košík: `GET /api/front/cart` a `PUT /api/front/cart/product/:id {quantity}`
   (nastaví množství; vyzkoušené jen proti kódu webu, ne na skutečném účtu).

Session obchodu zůstává jen v prohlížeči, backend o ní nic neví. Bookmarklet má adresu appky zapečenou z místa, kde ho uložíš
(`location.origin`), takže ho ulož z adresy, na které appku používáš.

## Jak to funguje

- `server/app.ts` – jediná Hono app (`/api/:obchod/deals`, `/api/:obchod/deals/part/:id`, `/api/stores`) + místo pro `APP_PASSWORD`. Servíruje ji `server/dev.ts`.
- `server/cache.ts` – adaptér cache (lokálně soubory v `data/`).
- `server/deals.ts` – na obchodu nezávislé jádro: cache po hlavních kategoriích (6 h), skládání a řazení produktů.
- `server/http.ts` – společný HTTP klient (cookies, omezení souběhu, opakování při 429).
- `server/providers/rohlik/api.ts` – klient neoficiálního REST API webu rohlik.cz (stejné endpointy jako web:
  `/api/v1/categories/sales/...`, `/api/v1/products/card`, `/services/frontend-service/v2/cart` – ten volá jen bookmarklet).
  Seznam akcí je veřejný.
- `server/providers/rohlik/index.ts` – po hlavních kategoriích (každá samostatný krátký požadavek) projde strom kategorií do 3. úrovně (kategorie → podkategorie → druh),
  každý produkt zařadí do nejhlubší kategorie, kde je v akci. „Druh“ je tedy kategorie z Rohlíku
  (např. *Káva*, *Prací gely*), ne vlastní klasifikace – občas je hrubší (např. *Příkrmy*)
  nebo obecnější (*Bílá* pod *Víno*). Zobrazuje se i nadřazená kategorie.
- `src/` – React + Tailwind frontend, Vite proxuje `/api` na backend.

## Upozornění

API obchodů není oficiální a může se kdykoli změnit. Podmínky Rohlíku povolují využití jen k lepšímu nakupování
na rohlik.cz; jiné použití vyžaduje jejich písemný souhlas. Používej appku jen osobně na vlastním účtu,
nešiř ji a nezatěžuj Rohlík (backend omezuje souběh a cachuje).
