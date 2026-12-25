// Konektor Košík.cz – neoficiální API webu (/api/front/…, stejné endpointy jako web, viz README).
import { Session, pool } from '../../http.js'
import type { FetchedPart, Product, Provider, Region, Top } from '../types.js'
import { cmpPath } from '../util.js'

const newSession = () =>
  new Session({
    base: 'https://www.kosik.cz',
    label: 'Kosik',
    errorMessage: (b) => b?.context?.translatedDetail ?? b?.detail,
    concurrency: 6, // jako prohlížeč; strom akcí Košíku potřebuje víc menších požadavků než Rohlík
  })

/** Anonymní session bez místa doručení – jen na našeptávač adres. */
const anon = newSession()

/**
 * Akce i ceny Košíku závisí na místě doručení (cenová zóna + sklad; např. Brno má jinou nabídku než Praha).
 * Web ho drží v session: anonymní token (cookie X-Ksp-Token z configuration/web) + PUT cart/address.
 * Pro každou adresu proto držíme vlastní session; token po čase vyprší, takže ji po SESSION_TTL založíme znovu.
 */
const SESSION_TTL = 20 * 60 * 1000
const sessions = new Map<string, { at: number; ready: Promise<{ api: Session; region: Region }> }>()

const norm = (a: string) => a.trim().replace(/\s+/g, ' ').toLowerCase()

async function openSession(address: string): Promise<{ api: Session; region: Region }> {
  const api = newSession()
  await api.req('/api/front/configuration/web') // založí anonymní session (cookie X-Ksp-Token)
  await api.req('/api/front/cart/address', {
    method: 'PUT',
    // reloadPageInfo posílá web, aby věděl, kam se po změně vrátit; bez něj API vrací 400
    body: JSON.stringify({ address, reloadPageInfo: { type: 'product', categoryUrl: null, productUrl: '/', staticPageUrl: null } }),
  })
  const cfg = await api.req('/api/front/configuration/web')
  const zone = cfg.cart?.priceZone
  if (!zone?.id) throw Object.assign(new Error('Košík nevrátil oblast pro zadanou adresu'), { status: 502 })
  return { api, region: { key: `z${zone.id}-w${cfg.cart?.warehouseId ?? 0}`, label: zone.customerName ?? address } }
}

/** PSČ s mezerou („602 00“) Košík potichu bere jako Prahu – mezeru v PSČ proto odstraníme. */
export const cleanAddress = (a: string) => a.trim().replace(/\s+/g, ' ').replace(/\b(\d{3}) (\d{2})\b/g, '$1$2')

function regionSession(address: string | undefined) {
  if (!address?.trim()) throw Object.assign(new Error('Zadej místo doručení pro Košík'), { status: 400 })
  const k = norm(cleanAddress(address))
  const cur = sessions.get(k)
  if (cur && Date.now() - cur.at < SESSION_TTL) return cur.ready
  const ready = openSession(cleanAddress(address))
  ready.catch(() => sessions.delete(k)) // neplatná adresa / výpadek se necachuje
  sessions.set(k, { at: Date.now(), ready })
  return ready
}

/** Spustí `fn` v session daného místa; při vypršelém tokenu (401) založí session znovu a zkusí to ještě jednou. */
async function withRegion<T>(address: string | undefined, fn: (api: Session) => Promise<T>): Promise<T> {
  try {
    return await fn((await regionSession(address)).api)
  } catch (e: any) {
    if (e?.status !== 401) throw e
    sessions.delete(norm(cleanAddress(address!)))
    return fn((await regionSession(address)).api)
  }
}

/** Druh s víc produkty než tohle se rozdělí o úroveň hlouběji (pokud má podkategorie). */
const DEEPEN_OVER = 12
/** Zahloubení je „nice to have“: po tomto čase (ms od začátku stahování kategorie) se už nedělá. */
const DEEPEN_BUDGET = 2500
/** Stránka produktů – 50 je maximum API (vyšší limit vrací chybu); web používá 10–30. */
const PAGE = 50

interface Node {
  title: string
  total: number
  subCategories: { id: number; name: string; url: string }[]
  items: any[]
  cursor: string | null
}

/** První stránka akcí (slug „akce/…“): podkategorie, počet a prvních pár produktů. */
async function firstPage(api: Session, slug: string): Promise<Node> {
  const r = await api.req(`/api/front/page/products?slug=${encodeURIComponent(slug)}`)
  const items: any[] = r.products?.items ?? []
  return { title: r.title ?? '', total: r.products?.totalCount ?? items.length, subCategories: r.subCategories ?? [], items, cursor: r.products?.cursor ?? null }
}

/** Dostránkuje produkty uzlu přes cursor (POST /products/more). */
async function allItems(api: Session, n: Node): Promise<any[]> {
  const items = [...n.items]
  let cursor = n.cursor
  while (cursor && items.length < n.total) {
    const m = await api.req('/api/front/products/more', { method: 'POST', body: JSON.stringify({ cursor, limit: PAGE }) })
    const got: any[] = m.products ?? []
    if (!got.length) break
    items.push(...got)
    cursor = m.cursor ?? null
  }
  return items
}

const num = (n: number) => new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 }).format(n)

/** „Akce platí do 24. 11.“ → 2026-11-24 (rok odhadneme: akce končí v nejbližších měsících). */
export function parseTill(label: string | null | undefined, now = new Date()): string | null {
  const m = label?.match(/(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(\d{4}))?/)
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2])
  let year = m[3] ? Number(m[3]) : now.getFullYear()
  if (!m[3] && month < now.getMonth() + 1 - 6) year++ // přelom roku: v prosinci „do 5. 1.“ = příští rok
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function toProduct(x: any): Product | null {
  const sale = x.price ?? 0
  const original = x.recommendedPrice ?? 0
  if (!sale || !original || original <= sale) return null // jen skutečné akce
  if (Array.isArray(x.availability) && !x.availability.some((a: any) => a.quantity > 0)) return null
  // Vyprodané produkty („Vyprodáno“ na webu) mají maxInCart 0 – do košíku je vložit nejde.
  const max = x.limitInCart ?? x.maxInCart
  if (max === 0) return null
  const q = x.productQuantity
  return {
    id: x.id,
    path: x.url ?? '',
    name: x.name,
    brand: x.brand?.name ?? null,
    image: (x.image ?? '').replace('WIDTHxHEIGHT', '300x300'),
    amount: q ? `${q.prefix ? q.prefix + ' ' : ''}${num(q.value)} ${q.unit}` : x.unit === 'kg' ? 'cena za kg' : '',
    unit: x.unit ?? '',
    salePrice: sale,
    originalPrice: original,
    discount: 1 - sale / original,
    unitPrice: x.pricePerUnit?.price ?? 0,
    validTill: parseTill(x.actionLabel),
    badge: null,
    maxAmount: max ?? 99,
  }
}

const fetchPart = (top: Top, address?: string) => withRegion(address, (api) => fetchPartIn(api, top))

async function fetchPartIn(api: Session, top: Top): Promise<FetchedPart> {
  // Strom akcí Košíku: hlavní kategorie (0) → podkategorie (1, např. Sýry) → druh (2, Plátkové) → (3, Eidam).
  // Mezi podkategoriemi jsou i průřezové (XXL balení, BIO, Bez laktózy, Doplňte si špajz, Mikuláš a Vánoce…), takže
  // stejný produkt bývá ve více sourozencích. Rozdělujeme shora dolů: produkt jde do sourozence, který se s ostatními
  // překrývá nejméně (skutečná kategorie typu „Sýry“ má většinu produktů jen u sebe, „XXL balení“ skoro žádné),
  // a v něm dál do nejhlubšího uzlu. Nadřazené uzly se dostránkovávají, jen když jejich děti nepokryjí všechny produkty.
  const started = Date.now()
  interface TreeNode { id: number; name: string; level: number; path: number[]; children: TreeNode[]; all: Set<number> }
  const products = new Map<number, Product>()
  const visited = new Set<number>()

  async function walk(id: number, slug: string, name: string, level: number, path: number[]): Promise<TreeNode | null> {
    if (visited.has(id)) return null
    visited.add(id)
    const n = await firstPage(api, slug)
    if (!n.total) return null
    const node: TreeNode = { id, name: name || n.title, level, path, children: [], all: new Set() }
    const deepen = level < 2 || (level === 2 && n.total > DEEPEN_OVER && Date.now() - started < DEEPEN_BUDGET)
    if (deepen && n.subCategories.length) {
      const kids: (TreeNode | null)[] = []
      await pool(n.subCategories.map((s, i) => [s, i] as const), 6, async ([s, i]) => {
        kids[i] = await walk(s.id, s.url.replace(/^\//, ''), s.name, level + 1, [...path, i])
      })
      node.children = kids.filter((k): k is TreeNode => !!k)
      for (const k of node.children) for (const pid of k.all) node.all.add(pid)
    }
    // Děti pokryly všechno → produkty uzlu není potřeba stahovat (ušetří desítky požadavků u velkých kategorií).
    if (node.all.size < n.total || !n.items.every((x) => node.all.has(x.id))) {
      for (const x of await allItems(api, n)) {
        node.all.add(x.id)
        const p = toProduct(x)
        if (p) products.set(p.id, p)
      }
    }
    return node
  }

  const root = await walk(top.id, top.ref!, top.name, 0, [])
  const owner = new Map<number, { node: TreeNode; l1: TreeNode | null; parent: TreeNode | null }>()
  function assign(node: TreeNode, pids: Iterable<number>, l1: TreeNode | null, parent: TreeNode | null) {
    // překryv sourozence = podíl jeho produktů, které jsou i v jiném sourozenci
    const count = new Map<number, number>()
    for (const k of node.children) for (const pid of k.all) count.set(pid, (count.get(pid) ?? 0) + 1)
    const overlap = new Map(node.children.map((k) => [k, [...k.all].filter((pid) => count.get(pid)! > 1).length / k.all.size]))
    const kids = [...node.children].sort((a, b) => overlap.get(a)! - overlap.get(b)! || cmpPath(a.path, b.path))
    const share = new Map<TreeNode, number[]>()
    for (const pid of pids) {
      const k = kids.find((c) => c.all.has(pid))
      if (k) share.set(k, [...(share.get(k) ?? []), pid])
      else owner.set(pid, { node, l1, parent })
    }
    for (const [k, list] of share) assign(k, list, node.level === 0 ? k : l1, node)
  }
  if (root) assign(root, root.all, null, null)

  const groups = new Map<TreeNode, FetchedPart['groups'][number]>()
  for (const [pid, o] of owner) {
    const p = products.get(pid)
    if (!p) continue // není ve skutečné akci / není skladem
    let g = groups.get(o.node)
    if (!g) {
      const { node } = o
      g = {
        id: node.id,
        name: node.level === 3 && o.parent ? `${node.name} · ${o.parent.name}` : node.name,
        parent: o.l1 && o.l1 !== node ? o.l1.name : node.level === 1 ? node.name : '',
        subId: (o.l1 ?? node).id,
        products: [],
      }
      groups.set(o.node, g)
    }
    g.products.push(p)
  }
  const list = [...groups.entries()].sort(([a], [b]) => cmpPath(a.path, b.path)).map(([, g]) => g)
  return { topName: top.name, groups: list }
}

export const kosik: Provider = {
  id: 'kosik',
  name: 'Košík',
  site: 'https://www.kosik.cz',
  address: {
    async suggest(q) {
      if (q.trim().length < 2) return []
      const r = await anon.req(`/api/front/address/v2/autocomplete?address=${encodeURIComponent(q.trim())}&limit=8`)
      return (r.suggestions ?? []).map((x: any) => String(x.address))
    },
    async resolve(address) {
      return (await regionSession(address)).region
    },
  },
  tops: (address) => withRegion(address, async (api) => {
    // Akce mají mezi podkategoriemi i kampaně (Pivní festival, Naše značky…) – bereme jen ty, které jsou v hlavním menu
    // a patří Košíku (vendorId 1; Lékárna Dr. Max má vlastní košík). Pořadí podle stránky akcí (sezónní Vánoce jsou na konci).
    const [akce, menu] = await Promise.all([api.req('/api/front/page/products?slug=akce'), api.req('/api/front/menu/main')])
    const main = new Set<number>((menu.categories ?? []).filter((c: any) => c.vendorId === 1).map((c: any) => c.id))
    return (akce.subCategories ?? [])
      .filter((s: any) => main.has(s.id))
      .map((s: any) => ({ id: s.id, name: s.name, ref: String(s.url).replace(/^\//, '') }))
  }),
  fetchPart,
}
