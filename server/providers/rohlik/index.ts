import { Session, pool } from '../../http.js'
import type { FetchedPart, Product, Provider, Region, Top } from '../types.js'
import { cmpPath } from '../util.js'
import { autocomplete, categoryNames, confirm, newSession, productCards, saleProductIds, setZone, subcategoryIds, type Suggestion } from './api.js'

/** Anonymní session bez zvoleného místa – jen na našeptávač a ověření adres. */
const anon = newSession()

/**
 * Akce Rohlíku závisí na skladu, který místo obsluhuje (Praha a Plzeň mají jiný sortiment akcí než Brno nebo Ostrava;
 * liší se stovky produktů). Web drží oblast v session (cookie PHPSESSION) a mění ji přes delivery-zone/set.
 * Bez zvolené oblasti Rohlík hádá podle IP – na serveru by tak všichni viděli nabídku pro místo, kde běží server.
 * Držíme proto session pro každý sklad a po SESSION_TTL ji zakládáme znovu, kdyby oblast na straně Rohlíku vypršela.
 */
const SESSION_TTL = 60 * 60 * 1000
const PLACE_TTL = 24 * 60 * 60 * 1000

interface Place {
  name: string // obec, podle které se oblast nastaví (a ukáže v appce)
  latitude: number
  longitude: number
  warehouseId: number
  zoneId?: number
}

const norm = (a: string) => a.trim().replace(/\s+/g, ' ').toLowerCase()
const hint = (s: Suggestion) => s.suggestHint.replace(/,?\s*Česko$/, '')
/** Text návrhu pro appku; při ověření se znovu hledá, takže musí jít zpět najít jako první návrh. */
const label = (s: Suggestion) => [s.suggestText, hint(s)].filter(Boolean).join(', ')

const places = new Map<string, { at: number; ready: Promise<Place> }>()

async function findPlace(address: string): Promise<Place> {
  const { sessionId, suggestions } = await autocomplete(anon, address)
  const s = suggestions.find((x) => norm(label(x)) === norm(address)) ?? suggestions[0]
  if (!s) throw Object.assign(new Error(`Rohlík nezná místo „${address}“`), { status: 400 })
  const c = await confirm(anon, sessionId, s)
  if (!c.warehouseId) throw Object.assign(new Error(`Do místa „${label(s)}“ Rohlík nedováží`), { status: 400 })
  return { name: s.city || s.suggestText, latitude: c.latitude ?? s.latitude, longitude: c.longitude ?? s.longitude, warehouseId: c.warehouseId, zoneId: c.zoneId }
}

function place(address: string | undefined): Promise<Place> {
  if (!address?.trim()) throw Object.assign(new Error('Zadej místo doručení pro Rohlík'), { status: 400 })
  const k = norm(address)
  const cur = places.get(k)
  if (cur && Date.now() - cur.at < PLACE_TTL) return cur.ready
  const ready = findPlace(address.trim())
  ready.catch(() => places.delete(k)) // neplatná adresa / výpadek se necachuje
  places.set(k, { at: Date.now(), ready })
  return ready
}

const sessions = new Map<number, { at: number; ready: Promise<Session> }>()

async function openSession(p: Place): Promise<Session> {
  const api = newSession()
  const wh = await setZone(api, p)
  if (wh !== p.warehouseId) throw Object.assign(new Error('Rohlík nepřepnul nabídku na zvolené místo'), { status: 502 })
  return api
}

async function regionSession(address: string | undefined): Promise<Session> {
  const p = await place(address)
  const cur = sessions.get(p.warehouseId)
  if (cur && Date.now() - cur.at < SESSION_TTL) return cur.ready
  const ready = openSession(p)
  ready.catch(() => sessions.delete(p.warehouseId))
  sessions.set(p.warehouseId, { at: Date.now(), ready })
  return ready
}

const region = (p: Place): Region => ({ key: `w${p.warehouseId}`, label: p.name })

/** Druh s víc produkty než tohle se rozdělí o úroveň hlouběji (pokud mají podkategorie akce). */
const DEEPEN_OVER = 12
/** Zahloubení je „nice to have“: po tomto čase (ms od začátku stahování kategorie) se už nedělá, ať se vejdeme do limitu funkce. */
const DEEPEN_BUDGET = 4000

const fetchPart = async (top: Top, address?: string) => fetchPartIn(await regionSession(address), top)

async function fetchPartIn(api: Session, top: Top): Promise<FetchedPart> {
  // Produkt patří do nejhlubšího uzlu, kde je v akci: kategorie (0) → podkategorie (1) → druh (2),
  // druhy s víc než DEEPEN_OVER produkty se dělí ještě o úroveň níž (3).
  // Pořadí uzlů z API (= pořadí regálů) držíme v `path` (indexy předků), ne podle pořadí dokončení požadavků.
  const started = Date.now()
  const owner = new Map<number, { cat: number; level: number }>()
  const info = new Map<number, { parent: number | null; level: number; path: number[]; l1: number }>()

  async function walk(id: number, parent: number | null, level: number, path: number[]) {
    const all = await saleProductIds(api, id)
    if (!all.length) return
    const l1 = level <= 1 ? id : info.get(parent!)!.l1
    info.set(id, { parent, level, path, l1 })
    if (level < 2 || (level === 2 && all.length > DEEPEN_OVER && Date.now() - started < DEEPEN_BUDGET)) {
      const subs = await subcategoryIds(api, 'normal', id)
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
    for (const card of await productCards(api, c)) cards.set(card.productId, card)
  })

  const names = new Map((await categoryNames(api, [...catIds])).map((c) => [c.id, c.name]))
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
      path: `/${pid}`,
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
  site: 'https://www.rohlik.cz',
  address: {
    async suggest(q) {
      if (q.trim().length < 2) return []
      const labels = (await autocomplete(anon, q.trim())).suggestions.map(label)
      return [...new Set(labels)].slice(0, 8)
    },
    async resolve(address) {
      return region(await place(address))
    },
  },
  async tops(address) {
    const api = await regionSession(address)
    const ids = await subcategoryIds(api, 'sales')
    const names = new Map((await categoryNames(api, ids)).map((c) => [c.id, c.name]))
    return ids.map((id) => ({ id, name: names.get(id) ?? '' }))
  },
  fetchPart,
}
