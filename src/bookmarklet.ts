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
/**
 * Když se něco nevložilo: místo pomíjivé hlášky dialog se seznamem nevložených položek (každá s odkazem na hledání
 * náhrady). Stránka se obnoví (ať je vidět nový košík) až po zavření dialogu. Jména jdou jen přes textContent.
 */
const REPORT = (store: Store) =>
  `box.remove();` +
  `var el=function(t,css,txt){var n=document.createElement(t);n.style.cssText=css;if(txt)n.textContent=txt;return n};` +
  `var ov=el('div','position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.4 system-ui,sans-serif');` +
  `var pn=el('div','background:#fff;color:#111;border-radius:20px;padding:20px 22px;max-width:440px;width:100%;max-height:85vh;display:flex;flex-direction:column;box-shadow:0 10px 40px rgba(0,0,0,.35)');` +
  `pn.setAttribute('role','dialog');` +
  `pn.appendChild(el('div','font-weight:700;font-size:18px;margin-bottom:4px',fail===1?'1 položka se nepřidala':fail+(fail<5?' položky se nepřidaly':' položek se nepřidalo')));` +
  `pn.appendChild(el('div','color:#666;font-size:14px;margin-bottom:12px','Přidáno '+done+' z '+items.length+'. Tyhle nejspíš nejsou skladem:'));` +
  `var ul=el('ul','list-style:none;margin:0;padding:0;overflow-y:auto;min-height:0');` +
  `bad.forEach(function(nm){var li=el('li','display:flex;align-items:center;gap:12px;padding:8px 0;border-top:1px solid #eee');` +
  `li.appendChild(el('span','flex:1;font-weight:600',nm));` +
  `var a=el('a','flex-shrink:0;color:#0a7d3c;font-weight:600;font-size:14px;text-decoration:underline','Najít náhradu');` +
  `a.href=${JSON.stringify(store.search('@@Q@@'))}.replace('%40%40Q%40%40',encodeURIComponent(nm));a.target='_blank';a.rel='noreferrer';` +
  `li.appendChild(a);ul.appendChild(li)});` +
  `pn.appendChild(ul);` +
  `var bt=el('button','margin-top:16px;align-self:flex-end;border:0;border-radius:999px;background:#111;color:#fff;font:600 15px system-ui,sans-serif;padding:10px 22px;cursor:pointer','Zavřít');` +
  `pn.appendChild(bt);ov.appendChild(pn);document.body.appendChild(ov);bt.focus();` +
  `var close=function(){removeEventListener('keydown',esc);ov.remove();location.reload()};` +
  `var esc=function(e){if(e.key==='Escape')close()};addEventListener('keydown',esc);` +
  `bt.onclick=close;ov.onclick=function(e){if(e.target===ov)close()};`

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
  `var done=0,fail=0,bad=[];` +
  `try{` +
  store.sync +
  `if(!fail){say('Hotovo – '+done+' položek v košíku ✓');setTimeout(function(){location.reload()},1200);return}` +
  REPORT(store) +
  `}catch(e){say('Chyba: '+e.message);bye(6000)}` +
  `})(${JSON.stringify(origin)})`

export const bookmarkletHref = (origin: string, store: Store) => 'javascript:' + encodeURIComponent(SOURCE(origin, store))
