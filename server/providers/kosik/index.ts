// Konektor Košík.cz – neoficiální API webu (/api/front/…, stejné endpointy jako web, viz README).
import { Session, pool } from '../../http.js'
import type { FetchedPart, Product, Provider, Top } from '../types.js'
import { cmpPath } from '../util.js'

const api = new Session({
  base: 'https://www.kosik.cz',
  label: 'Kosik',
  errorMessage: (b) => b?.context?.translatedDetail ?? b?.detail,
  concurrency: 6, // jako prohlížeč; strom akcí Košíku potřebuje víc menších požadavků než Rohlík
})

/** Druh s víc produkty než tohle se rozdělí o úroveň hlouběji (pokud má podkategorie). */
const DEEPEN_OVER = 12
/** Zahloubení je „nice to have“: po tomto čase (ms od začátku stahování kategorie) se už nedělá. */
const DEEPEN_BUDGET = 2500
/** Stránka produktů (víc API nedovolí bez zbytečných požadavků; web používá 10–30). */
const PAGE = 100

interface Node {
  title: string
  total: number
  subCategories: { id: number; name: string; url: string }[]
  items: any[]
  cursor: string | null
}

/** První stránka akcí (slug „akce/…“): podkategorie, počet a prvních pár produktů. */
async function firstPage(slug: string): Promise<Node> {
  const r = await api.req(`/api/front/page/products?slug=${encodeURIComponent(slug)}`)
  const items: any[] = r.products?.items ?? []
  return { title: r.title ?? '', total: r.products?.totalCount ?? items.length, subCategories: r.subCategories ?? [], items, cursor: r.products?.cursor ?? null }
}

/** Dostránkuje produkty uzlu přes cursor (POST /products/more). */
async function allItems(n: Node): Promise<any[]> {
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
  const q = x.productQuantity
  return {
    id: x.id,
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
    maxAmount: x.limitInCart ?? x.maxInCart ?? 99,
  }
}

async function fetchPart(top: Top): Promise<FetchedPart> {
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
    const n = await firstPage(slug)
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
      for (const x of await allItems(n)) {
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
  async tops() {
    // Akce mají mezi podkategoriemi i kampaně (Pivní festival, Naše značky…) – bereme jen ty, které jsou v hlavním menu
    // a patří Košíku (vendorId 1; Lékárna Dr. Max má vlastní košík). Pořadí podle stránky akcí (sezónní Vánoce jsou na konci).
    const [akce, menu] = await Promise.all([api.req('/api/front/page/products?slug=akce'), api.req('/api/front/menu/main')])
    const main = new Set<number>((menu.categories ?? []).filter((c: any) => c.vendorId === 1).map((c: any) => c.id))
    return (akce.subCategories ?? [])
      .filter((s: any) => main.has(s.id))
      .map((s: any) => ({ id: s.id, name: s.name, ref: String(s.url).replace(/^\//, '') }))
  },
  fetchPart,
}
