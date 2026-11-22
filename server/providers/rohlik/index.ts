import { pool } from '../../http.js'
import type { FetchedPart, Product, Provider, Top } from '../types.js'
import { cmpPath } from '../util.js'
import { categoryNames, productCards, saleProductIds, subcategoryIds } from './api.js'

/** Druh s víc produkty než tohle se rozdělí o úroveň hlouběji (pokud mají podkategorie akce). */
const DEEPEN_OVER = 12
/** Zahloubení je „nice to have“: po tomto čase (ms od začátku stahování kategorie) se už nedělá, ať se vejdeme do limitu funkce. */
const DEEPEN_BUDGET = 4000

async function fetchPart(top: Top): Promise<FetchedPart> {
  // Produkt patří do nejhlubšího uzlu, kde je v akci: kategorie (0) → podkategorie (1) → druh (2),
  // druhy s víc než DEEPEN_OVER produkty se dělí ještě o úroveň níž (3).
  // Pořadí uzlů z API (= pořadí regálů) držíme v `path` (indexy předků), ne podle pořadí dokončení požadavků.
  const started = Date.now()
  const owner = new Map<number, { cat: number; level: number }>()
  const info = new Map<number, { parent: number | null; level: number; path: number[]; l1: number }>()

  async function walk(id: number, parent: number | null, level: number, path: number[]) {
    const all = await saleProductIds(id)
    if (!all.length) return
    const l1 = level <= 1 ? id : info.get(parent!)!.l1
    info.set(id, { parent, level, path, l1 })
    if (level < 2 || (level === 2 && all.length > DEEPEN_OVER && Date.now() - started < DEEPEN_BUDGET)) {
      const subs = await subcategoryIds('normal', id)
      await pool(subs.map((sid, i) => [sid, i] as const), 4, ([sid, i]) => walk(sid, id, level + 1, [...path, i]))
    }
    for (const pid of all) if (!owner.has(pid)) owner.set(pid, { cat: id, level })
  }
  await walk(top.id, null, 0, [])
  const catIds = new Set(info.keys())

  const ids = [...owner.keys()]
  const cards = new Map<number, any>()
  const chunks: number[][] = []
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50))
  await pool(chunks, 4, async (c) => {
    for (const card of await productCards(c)) cards.set(card.productId, card)
  })

  const names = new Map((await categoryNames([...catIds])).map((c) => [c.id, c.name]))
  const groups = new Map<number, FetchedPart['groups'][number]>()
  for (const [pid, o] of owner) {
    const c = cards.get(pid)
    if (!c || c.archived || !c.prices || c.stock?.availabilityStatus === 'UNAVAILABLE') continue
    const p = c.prices
    const original = p.originalPrice ?? 0
    const sale = p.salePrice ?? 0
    if (!sale || !original || original <= sale) continue // jen skutečné akce
    const product: Product = {
      id: pid,
      name: c.name,
      brand: c.brand ?? null,
      image: c.image?.path ?? '',
      amount: c.textualAmount ?? '',
      unit: c.unit ?? '',
      salePrice: sale,
      originalPrice: original,
      discount: 1 - sale / original,
      unitPrice: p.unitPrice ?? 0,
      validTill: p.saleValidTill ?? null,
      badge: p.saleText ?? null,
      maxAmount: c.stock?.maxAvailableAmount ?? 99,
    }
    let g = groups.get(o.cat)
    if (!g) {
      const i = info.get(o.cat)!
      const own = names.get(o.cat) ?? String(o.cat)
      g = {
        id: o.cat,
        name: i.level === 3 ? `${own} · ${names.get(i.parent!) ?? ''}` : own,
        parent: i.level === 0 ? '' : (names.get(i.l1) ?? ''),
        subId: i.l1,
        products: [],
      }
      groups.set(o.cat, g)
    }
    g.products.push(product)
  }
  const list = [...groups.values()].filter((g) => g.products.length)
  list.sort((a, b) => cmpPath(info.get(a.id)!.path, info.get(b.id)!.path))
  return { topName: names.get(top.id) ?? top.name, groups: list }
}

export const rohlik: Provider = {
  id: 'rohlik',
  name: 'Rohlík',
  async tops() {
    const ids = await subcategoryIds('sales')
    const names = new Map((await categoryNames(ids)).map((c) => [c.id, c.name]))
    return ids.map((id) => ({ id, name: names.get(id) ?? '' }))
  },
  fetchPart,
}
