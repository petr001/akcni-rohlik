# Plynulé rozbalování sekcí Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sekce se rozbalí a sbalí jedním plynulým pohybem a kliknutý nadpis zůstane na místě.

**Architecture:** Dvojici `Fold` (náhled a karty pod sebou) nahradí jedna komponenta `Swap`: obě podoby sdílejí místo, prolínají se a výška obalu se animuje přes Web Animations API od staré k nové. Funkce `holdInPlace` po dobu animace v každém snímku (`requestAnimationFrame`, tedy po vzorkování animací a před vykreslením) dorovnává scroll.

**Tech Stack:** React 19, TypeScript, Tailwind 4 + `src/index.css`, Vite, oxlint. Žádné nové závislosti.

**Spec:** `docs/superpowers/specs/2026-11-28-plynule-rozbalovani-sekci-design.md`

## Global Constraints

- Délka a křivka zavírání i otevírání: `420 ms`, `cubic-bezier(.4,0,.2,1)`.
- Odchylka polohy kliknutého nadpisu nejvýš `2 px` mimo kraje stránky; na krajích se smí posunout, ale zůstane viditelný. Žádná prázdná výplň.
- Otevřená nejvýš jedna sekce, po načtení vše sbalené. Skok z lišty kategorií, hledání, přepínač „Vše“ a složka se nemění.
- Obsah sekcí zůstává namontovaný, obrázky se nenačítají znovu.
- Při `prefers-reduced-motion: reduce` bez animace, nadpis přesto na místě.
- Necommitovat, dokud o to uživatel nepožádá.
- Projekt nemá testovací framework; testy jsou měření v prohlížeči na http://akcni-rohlik/ (PM2 `rohlik-build` přestaví `dist/` sám, stránku je nutné znovu načíst). Je to uživatelova živá instance.
- Vestavěný prohlížeč umí brzdit `requestAnimationFrame`: měření s méně než 8 snímky je neplatné, zopakovat s viditelným panelem.

## Review Focus

1. Druhé kliknutí během animace: výška pokračuje z aktuální hodnoty bez skoku a drží se naposledy kliknutý nadpis (Task 1 krok 5, Task 2 krok 4).
2. Uživatel během animace scrolluje (kolečko, dotyk, klávesy): appka okamžitě přestane scroll upravovat (Task 2 krok 4).
3. Sekce na začátku nebo konci stránky: nadpis zůstane viditelný (Task 2 krok 4).
4. Napsání a smazání hledání, přibývání sekcí během stahování: žádná zaseknutá výška, nové sekce se při namontování neanimují (Task 1 krok 5).
5. Přepnutí „Vše“ nebo změna šířky okna: po animaci má obal automatickou výšku a obsah se neořízne (Task 1 krok 5).

---

### Task 1: Náhled a karty na jednom místě (`Swap`)

**Files:**
- Create: `src/Swap.tsx`
- Delete: `src/Fold.tsx`
- Modify: `src/App.tsx` (sekce ve `sections.map`, `scrollWhenDone`, import)
- Modify: `src/index.css` (blok `.fold`, blok `prefers-reduced-motion`)

**Interfaces:**
- Produces: `export const SWAP_MS = 420`
- Produces: `export function Swap({ open, id, preview, children }: { open: boolean; id: string; preview?: ReactNode; children: ReactNode })`
- DOM: `div.swap` > `div.swap-pane#${id}-preview` (jen když je `preview`) a `div.swap-pane#${id}-body`; panely mají `data-active` a `inert` na neaktivním. App předává `id={`cat-${sec.id}`}` a `preview` jen když `sec.name`.

- [ ] **Step 1: Měření před změnou**

Na http://akcni-rohlik/ spustit v konzoli stránky (index 2 = třetí sekce):

```js
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const measureSwap = async (i) => {
  const s = document.querySelectorAll('section[id^="cat-"]')[i]
  const btn = s.querySelector('h2 button')
  btn.scrollIntoView({ block: 'center' }); await sleep(800)
  const h = [s.offsetHeight], top = [btn.getBoundingClientRect().top], t0 = performance.now()
  btn.click()
  while (performance.now() - t0 < 900) {
    await new Promise(requestAnimationFrame)
    h.push(s.offsetHeight); top.push(btn.getBoundingClientRect().top)
  }
  const dir = Math.sign(h.at(-1) - h[0])
  return { frames: h.length, monotonic: h.every((v, k) => !k || (v - h[k - 1]) * dir >= -1),
    drift: Math.max(...top.map((t) => Math.abs(t - top[0]))), swaps: s.querySelectorAll('.swap').length }
}
await measureSwap(2)
```

Expected před změnou: `swaps: 0`.

- [ ] **Step 2: Implementovat `Swap` v `src/Swap.tsx`**

V `useLayoutEffect` závislém na `open`; při namontování se neanimuje (předchozí hodnota `open` v refu, bezpečné i pro StrictMode). Výchozí výška: běží-li na obalu animace, aktuální `getBoundingClientRect().height`, jinak `offsetHeight` odcházejícího panelu (bez `preview` 0). Pak starou animaci zrušit a spustit `animate` z výchozí výšky na přirozenou `offsetHeight` obalu, bez `fill`. Při omezeném pohybu animaci jen zrušit.

- [ ] **Step 3: Styly v `src/index.css`**

Blok `.fold` nahradit tímto a do `@media (prefers-reduced-motion: reduce)` přidat `.swap-pane { transition: none !important }`:

```css
/* Sbalitelná sekce: náhled a karty sdílejí místo, výšku obalu animuje Swap.tsx. */
.swap { position: relative; overflow: hidden }
.swap-pane { position: absolute; inset: 0 0 auto; visibility: hidden; opacity: 0; transition: opacity .2s ease, visibility 0s .42s }
.swap-pane[data-active="true"] { position: relative; visibility: visible; opacity: 1; transition: opacity .3s ease .08s }
```

- [ ] **Step 4: Zapojit v `src/App.tsx`**

Obě `Fold` nahradit jedním `Swap`, smazat `src/Fold.tsx`. `scrollWhenDone` už nemůže čekat na `transitionend`: v dalším snímku vzít `getAnimations()` prvku `.swap` v cílové sekci, scrollovat po dokončení všech (žádná animace = hned), pojistka 800 ms zůstává, zrušená animace nesmí vyhodit neošetřenou chybu.

- [ ] **Step 5: Ověřit**

Run: `npm run build && npm run lint` — Expected: build projde; lint jen 2 dosavadní varování v `App.tsx`.

Po obnovení stránky:
- `measureSwap(2)`: `frames >= 8`, `monotonic: true`, `swaps: 1`; podruhé (zavírání) také.
- Kliknout na sekci 2 a po 150 ms na sekci 2 znovu: sousední snímky se neliší skokem na krajní výšku; po 900 ms `getAnimations()` prázdné a `style.height` obalu `''`.
- Napsat a smazat hledání; přepnout „Vše“; změnit šířku na mobilní: u každého `.swap` je po 900 ms `offsetHeight` rovno `offsetHeight` aktivního panelu.
- Klik na čip kategorie (otevřené i sbalené sekce): horní hrana sekce skončí pod hlavičkou.

### Task 2: Nadpis zůstane na místě (`holdInPlace`)

**Files:**
- Create: `src/holdInPlace.ts`
- Modify: `src/App.tsx` (`toggle`, komentáře u `toggle` a `scrollWhenDone`)

**Interfaces:**
- Consumes: `SWAP_MS` ze `src/Swap.tsx`
- Produces: `export function holdInPlace(el: HTMLElement, ms: number): void`

- [ ] **Step 1: Test před změnou**

Funkcí `measureSwap` (Task 1, Step 1): `measureSwap(2)`, počkat 1 s, `measureSwap(3)`. Expected: druhé měření `drift` > 100 (FAIL).

- [ ] **Step 2: Implementovat `holdInPlace`**

Zapamatovat `el.getBoundingClientRect().top` při volání (před změnou stavu). V každém snímku `window.scrollBy({ top: rozdíl, behavior: 'instant' })`. Skončit po prvním dorovnání, kdy uplynulo víc než `ms + 100`. Skončit hned při `wheel`, `touchstart`, `pointerdown` nebo `keydown` na `window` (passive posluchače, po skončení odebrat). Nové volání ukončí předchozí.

- [ ] **Step 3: Zapojit do `toggle(id)`**

Zavolat `holdInPlace` na prvek `cat-${id}` s `SWAP_MS` před `setOpenSection`. Pokrývá nadpis i „+N dalších“. `jump` ho nevolá. Komentáře „otevření sekce stránku neposouvá“ a „jediné místo, kde se scrolluje“ upravit podle nového chování.

- [ ] **Step 4: Ověřit**

Run: `npm run build && npm run lint` — Expected: jako v Task 1.

Po obnovení stránky, na desktopové i mobilní šířce:
- Otevřít 2, měřit 3 (nad kliknutou se zavírá velká), pak měřit 2 (pod ní) a znovu 2 (zavření): `frames >= 8`, `drift <= 2`.
- Vypnout „Vše“, kliknout na „+N dalších“: nadpis sekce `drift <= 2`.
- Kliknout na sekci 3 a po 100 ms na sekci 4 (`btn.click()` s předchozím `window.dispatchEvent(new PointerEvent('pointerdown'))`): nadpis 4 `drift <= 2` od druhého kliknutí.
- Po kliknutí za 100 ms `window.dispatchEvent(new WheelEvent('wheel'))` a `scrollBy(0, 50)`: `scrollY` appka dál nemění.
- První a poslední sekce stránky: nadpis po animaci uvnitř okna.
- Omezený pohyb (před kliknutím přepsat `window.matchMedia` tak, aby pro `reduce` vracel `matches: true`): žádná animace na `.swap`, `drift <= 2`.

- [ ] **Step 5: Ověřit živou instanci**

Run: `pm2 jlist` (vše `online`), `curl -s http://akcni-rohlik/api/stores` (JSON s obchody). V konzoli stránky žádné chyby; přepnutí na Košík a jedno rozbalení sekce funguje.
