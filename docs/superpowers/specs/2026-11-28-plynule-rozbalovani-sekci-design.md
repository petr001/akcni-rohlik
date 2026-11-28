# Plynulé rozbalování sekcí

## Záměr
Přechod mezi sbalenou a rozbalenou sekcí je dnes těžkopádný. Má působit plynule.

Dnešní stav:
- Při zavírání sekce nad kliknutou ujede kliknutý nadpis (změřeno z 366 px na −184 px, mimo obrazovku).
- Náhled se zmenšuje a mřížka karet pod ním roste jako dva samostatné bloky.

## Cíle
- Kliknutý nadpis zůstane po celou animaci na stejném místě obrazovky.
- Náhled se promění v karty (a zpět) jedním pohybem na jednom místě.
- Zavírání předchozí sekce i otevírání nové zůstanou animované a běží současně.

## Co se nemění
- Otevřená je nejvýš jedna sekce; po načtení jsou všechny sbalené.
- Skok z lišty kategorií (otevře sekci a pak na ni doscrolluje).
- Hledání, přepínač „Vše“, detail druhu (složka).
- Obsah sekcí zůstává namontovaný, obrázky se nenačítají znovu.

## Přístupy
- A. Animovat jen kliknutou sekci, předchozí zavřít okamžitě: nejméně pohybu, ale obsah nad nadpisem může skočit.
- **B. Animovat obě a průběžně dorovnávat scroll (vybráno):** nic neskočí; nad i pod nadpisem se hýbe zároveň a na telefonu hrozí cukání.
- C. View Transitions: jediný přepočet rozložení, ale působí jako prolnutí a starší prohlížeče neanimují.

## Návrh
**Dorovnání scrollu.** Po kliknutí na nadpis nebo na „+N dalších“ si appka zapamatuje polohu nadpisu a po dobu animace v každém snímku posouvá stránku o rozdíl, dřív než se snímek vykreslí. Dorovnávání skončí s animací. Skončí hned, jakmile uživatel sám začne scrollovat (kolečko, dotyk, klávesy) nebo klikne na jinou sekci či kategorii. Je to vědomá výjimka z dosavadního pravidla, že kliknutí na nadpis stránkou nehýbe: nově hýbe scrollem jen proto, aby se nadpis nehnul.

**Jeden pohyb.** Náhled a karty sdílejí jedno místo. Výška se mění jedním směrem od staré k nové. Starý obsah zmizí hned a nový se krátce rozsvítí, nikdy nejsou vidět přes sebe. Zavírání a otevírání mají stejnou délku a křivku: 0,24 s, `cubic-bezier(.2,.8,.2,1)` (upraveno po vyzkoušení; původních 0,42 s s prolnutím působilo pomale a rozmazaně).

**Omezený pohyb.** Při `prefers-reduced-motion` se sekce přepnou bez animace a nadpis přesto zůstane na místě.

**Kraje stránky.** Když stránka není dost vysoká na dorovnání (úplný začátek nebo konec), nadpis se smí posunout, ale zůstane viditelný. Žádná prázdná výplň se nepřidává.

## Ověření
- Na http://akcni-rohlik/ změřit polohu nadpisu během animace (odchylka nejvýš 2 px mimo kraje stránky), na desktopové i mobilní šířce.
- `npm run build` a `npm run lint` bez chyb, konzole bez chyb, PM2 procesy online.
- Chování na skutečném telefonu (iOS Safari) v prohlížeči na počítači ověřit nejde; zkusí uživatel.

## Ponecháno na implementaci
Konkrétní technika animace výšky a dorovnání scrollu.
