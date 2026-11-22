import { cache } from './cache.js'
import type { Group, PartGroup, Provider, Top } from './providers/types.js'

/** Akce jedné hlavní kategorie – stahuje se zvlášť, aby se vešlo do limitu funkce (~10 s). */
export interface Part {
  topId: number
  schema?: number
  topName?: string
  fetchedAt: string
  groups: PartGroup[]
}

export interface Deals {
  provider: string
  fetchedAt: string | null
  total: number
  groups: Group[]
  pending: number[] // hlavní kategorie, které je potřeba (znovu) stáhnout přes /api/:provider/deals/part/:id
}

/** Verze formátu cache – stará cache se stáhne znovu. */
const SCHEMA = 2

const HOUR = 60 * 60 * 1000
const TTL = 6 * HOUR // akce se stahují nejvýš jednou za 6 h
const TOP_TTL = 24 * HOUR // seznam hlavních kategorií

/** Klíč cache konektoru; Rohlík drží původní názvy (part-<id>), ať se po přidání dalších obchodů nestahuje znovu. */
const key = (p: Provider, k: string) => (p.id === 'rohlik' ? k : `${p.id}-${k}`)

export async function topCategories(p: Provider): Promise<Top[]> {
  const k = key(p, 'tops')
  const cached = await cache.get<{ tops: Top[]; at: number }>(k)
  if (cached && Date.now() - cached.at < TOP_TTL) return cached.tops
  const tops = await p.tops()
  await cache.set(k, { tops, at: Date.now() })
  return tops
}

/** Název bez gramáže/balení, ať jsou varianty téhož produktu u sebe. */
const normName = (n: string) =>
  n
    .toLowerCase()
    .replace(/\b(cca|ca)\b/g, '')
    .replace(/\d+(?:[.,]\d+)?\s*(?:[x×]\s*\d+(?:[.,]\d+)?\s*)?(?:kg|g|ml|cl|dl|l|ks|m|cm|mm|%)(?![a-zá-ž])/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Stáhne (přes konektor) a zacachuje akce jedné hlavní kategorie. */
export async function buildPart(p: Provider, top: Top): Promise<Part> {
  const fetched = await p.fetchPart(top)
  const groups: PartGroup[] = fetched.groups
    .filter((g) => g.products.length)
    .map((g, i) => ({
      ...g,
      order: i,
      products: [...g.products].sort((a, b) => normName(a.name).localeCompare(normName(b.name), 'cs') || a.unitPrice - b.unitPrice),
    }))
  const part: Part = { topId: top.id, schema: SCHEMA, topName: fetched.topName, fetchedAt: new Date().toISOString(), groups }
  await cache.set(key(p, `part-${top.id}`), part)
  return part
}

/** Složí akce z cache; hlavní kategorie bez čerstvé cache vrátí v `pending`. */
export async function getDeals(p: Provider, force = false): Promise<Deals> {
  const tops = await topCategories(p)
  const parts: Part[] = []
  const pending: number[] = []
  for (const t of tops) {
    const part = await cache.get<Part>(key(p, `part-${t.id}`))
    if (part?.schema === SCHEMA) parts.push(part) // cache ve starém formátu se nepoužije
    if (force || part?.schema !== SCHEMA || Date.now() - Date.parse(part.fetchedAt) > TTL) pending.push(t.id)
  }
  const order = new Map(tops.map((t, i) => [t.id, i]))
  // Produkt může být ve více hlavních kategoriích → první výskyt (v pořadí obchodu) vyhrává.
  parts.sort((a, b) => order.get(a.topId)! - order.get(b.topId)!)
  const seen = new Set<number>()
  const byId = new Map<number, Group>()
  for (const part of parts)
    for (const raw of part.groups) {
      const g: Group = { ...raw, topId: part.topId, topName: part.topName ?? '', topOrder: order.get(part.topId)! }
      const products = g.products.filter((x) => !seen.has(x.id))
      products.forEach((x) => seen.add(x.id))
      if (!products.length) continue
      const cur = byId.get(g.id)
      if (cur) cur.products.push(...products)
      else byId.set(g.id, { ...g, products })
    }
  const groups = [...byId.values()].sort((a, b) => a.topOrder - b.topOrder || a.order - b.order)
  const times = parts.map((x) => x.fetchedAt).sort()
  return { provider: p.id, fetchedAt: times[0] ?? null, total: seen.size, groups, pending }
}
