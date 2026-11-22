import type { CartLine } from './cart'
import { exportHash, type Store } from './stores'

/** Zpráva, kterou appka (okno otevřené přes #export…) pošle bookmarkletu na webu obchodu. */
export const EXPORT_TYPE = 'fast-rohlik-cart'

export const exportItems = (lines: CartLine[]) => lines.map((x) => ({ id: x.p.id, qty: x.qty, name: x.p.name }))

/**
 * Bookmarklet běží na webu obchodu v přihlášené session. Otevře okno appky (#export…), to mu pošle košík přes postMessage,
 * pak bookmarklet přes stejné API jako web doplní do košíku obchodu chybějící kusy (store.sync).
 * Musí být psaný na jeden řádek se středníky – bookmarky odstraňují zalomení.
 */
const SOURCE = (origin: string, store: Store) =>
  `(async function(A){` +
  `var box=document.createElement('div');` +
  `box.style.cssText='position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);max-width:90vw;background:#111;color:#fff;font:600 15px system-ui,sans-serif;padding:12px 20px;border-radius:999px;box-shadow:0 6px 24px rgba(0,0,0,.4)';` +
  `var say=function(t){box.textContent=t};` +
  `var bye=function(ms){setTimeout(function(){box.remove()},ms)};` +
  `document.body.appendChild(box);` +
  `if(location.hostname.slice(-${store.host.length})!==${JSON.stringify(store.host)}){say(${JSON.stringify(`Spusť to na ${store.host}`)});bye(4000);return}` +
  `say('Načítám košík z Akční appky…');` +
  `var items=await new Promise(function(ok){` +
  `var h=function(e){if(e.origin!==A||!e.data||e.data.type!==${JSON.stringify(EXPORT_TYPE)})return;removeEventListener('message',h);ok(e.data.items)};` +
  `addEventListener('message',h);` +
  `if(!window.open(A+${JSON.stringify(exportHash(store))},'fast-rohlik-export','width=420,height=240')){removeEventListener('message',h);ok(null);return}` +
  `setTimeout(function(){removeEventListener('message',h);ok(null)},15000)});` +
  `if(!items){say('Košík z appky se nenačetl – povol vyskakovací okna.');bye(5000);return}` +
  `if(!items.length){say('Košík v appce je prázdný.');bye(4000);return}` +
  `var done=0,fail=0;` +
  `try{` +
  store.sync +
  `say(fail?'Přidáno '+done+', nepovedlo se '+fail+' (třeba už není skladem).':'Hotovo – '+done+' položek v košíku ✓');` +
  `setTimeout(function(){location.reload()},fail?3500:1200)` +
  `}catch(e){say('Chyba: '+e.message);bye(6000)}` +
  `})(${JSON.stringify(origin)})`

export const bookmarkletHref = (origin: string, store: Store) => 'javascript:' + encodeURIComponent(SOURCE(origin, store))
