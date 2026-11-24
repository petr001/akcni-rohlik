/**
 * Obchody, mezi kterými appka přepíná. Id odpovídá konektoru na serveru (server/providers/<id>/, /api/<id>/…).
 * Nový obchod = konektor na serveru + záznam tady (texty, adresa webu, jak bookmarklet doplní košík).
 */
export interface Store {
  id: string
  name: string // Rohlík
  genitive: string // (do/z) Rohlíku
  locative: string // (na) Rohlíku
  site: string // origin webu obchodu – sem bookmarklet posílá košík (postMessage) a kontroluje, kde běží
  host: string // přípona hostname, na které má bookmarklet běžet
  bookmark: string // text záložky
  search: (q: string) => string
  /** Akce (a u Košíku i ceny) závisí na místě doručení – appka se zeptá na město/PSČ (modal) a posílá ho serveru. */
  address?: boolean
  /**
   * Tělo bookmarkletu, které běží na webu obchodu (přihlášená session). K dispozici je `items` ([{id, qty, name}])
   * a `say(text)`; musí nastavit `done`/`fail`. Doplní jen chybějící kusy, takže opakované spuštění nic nezdvojí.
   * Píše se na jeden řádek se středníky (bookmarky odstraňují zalomení).
   */
  sync: string
}

export const STORES: Store[] = [
  {
    id: 'rohlik',
    name: 'Rohlík',
    genitive: 'Rohlíku',
    locative: 'Rohlíku',
    site: 'https://www.rohlik.cz',
    host: 'rohlik.cz',
    bookmark: 'Do košíku Rohlíku',
    address: true,
    search: (q) => `https://www.rohlik.cz/hledat?q=${encodeURIComponent(q)}&companyId=1`,
    sync:
      `var cart='/services/frontend-service/v2/cart';` +
      `var cur=await(await fetch(cart,{credentials:'same-origin',headers:{Accept:'application/json'}})).json();` +
      `var have=(cur.data&&cur.data.items)||{};` +
      `for(var i=0;i<items.length;i++){var it=items[i];var need=it.qty-((have[it.id]&&have[it.id].quantity)||0);` +
      `say('Přidávám '+(i+1)+'/'+items.length+': '+it.name);` +
      `if(need<=0){done++;continue}` +
      `var r=await fetch(cart,{method:'POST',credentials:'same-origin',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({actionId:null,productId:it.id,quantity:need,recipeId:null,source:'true:Shopping Lists'})});` +
      `if(r.ok)done++;else fail++}`,
  },
  {
    id: 'kosik',
    name: 'Košík',
    genitive: 'Košíku',
    locative: 'Košíku',
    site: 'https://www.kosik.cz',
    host: 'kosik.cz',
    bookmark: 'Do Košíku.cz',
    address: true,
    search: (q) => `https://www.kosik.cz/vyhledavani?search=${encodeURIComponent(q)}`,
    // Web Košíku nastavuje množství produktu v košíku přes PUT /api/front/cart/product/:id {quantity}.
    // Strukturu odpovědi GET /api/front/cart neznáme přesně, proto v ní hledáme objekty s číselným id a quantity.
    sync:
      `var api='/api/front/';var h={Accept:'application/json','Content-Type':'application/json'};` +
      `var cr=await fetch(api+'cart',{credentials:'include',headers:h});` +
      `if(cr.status===401)throw new Error('nejsi přihlášený na kosik.cz');` +
      `var cur=await cr.json();var have={};` +
      `(function w(o){if(Array.isArray(o)){o.forEach(w);return}if(!o||typeof o!=='object')return;` +
      `if(typeof o.id==='number'&&typeof o.quantity==='number')have[o.id]=Math.max(have[o.id]||0,o.quantity);` +
      `for(var k in o)w(o[k])})(cur);` +
      `for(var i=0;i<items.length;i++){var it=items[i];` +
      `say('Přidávám '+(i+1)+'/'+items.length+': '+it.name);` +
      `if((have[it.id]||0)>=it.qty){done++;continue}` +
      `var r=await fetch(api+'cart/product/'+it.id,{method:'PUT',credentials:'include',headers:h,body:JSON.stringify({quantity:it.qty})});` +
      `if(r.ok)done++;else fail++}`,
  },
]

export const DEFAULT_STORE = STORES[0]
export const storeById = (id: string | null | undefined) => STORES.find((s) => s.id === id)

/** Klíč v localStorage pro data jednoho obchodu; Rohlík drží původní klíče (ať nezmizí uložený košík). */
export const storeKey = (store: Store, key: string) => (store.id === 'rohlik' ? `fast-rohlik:${key}` : `fast-rohlik:${key}:${store.id}`)

/** Okno appky otevřené bookmarkletem; Rohlík má kvůli starým záložkám čisté #export. */
export const exportHash = (store: Store) => (store.id === 'rohlik' ? '#export' : `#export:${store.id}`)
export const storeFromExportHash = (hash: string) =>
  hash === '#export' ? DEFAULT_STORE : hash.startsWith('#export:') ? storeById(hash.slice(8)) : undefined
