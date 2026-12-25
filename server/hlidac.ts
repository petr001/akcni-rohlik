import { cache } from './cache.js'
import { pool } from './http.js'
import type { Provider } from './providers/types.js'

// Reálná sleva z Hlídače shopů (nezdokumentované API jejich rozšíření, data se tam mění jednou denně).
// API bere produkty po jednom, proto se ptáme jen na produkty z otevřené složky a výsledky držíme v cache.

/** Ceny podle Hlídače shopů; metodika: https://www.hlidacshopu.cz/metodika/ */
export interface RealDiscount {
  price: number // poslední cena, kterou Hlídač zná – appka ji porovná se svou (ceny se liší podle místa doručení)
  real: number // reálná sleva (0.2 = −20 %), záporná = před akcí bylo levněji
  min: number | null // nejnižší cena za 30 dní před akcí; null = sleva se počítá z běžné ceny
  common: number | null // nejčastější cena za 90 dní
  year: YearHistory | null // null = historie je kratší než MIN_DAYS
}

/** Poslední rok před současnou cenou. */
export interface YearHistory {
  days: number // kolik dní historie Hlídač má (nejvýš 365)
  min: number // nejnižší cena
  max: number // nejvyšší cena
  times: number // kolikrát byl levnější než teď; postupné zlevňování v kuse je jedna akce
  last: string | null // poslední den, kdy byl levnější (YYYY-MM-DD)
}

type Entry = { at: number; v: RealDiscount | null } // null = Hlídač produkt nezná

const TTL = 6 * 60 * 60 * 1000
const TIMEOUT = 4000
/** Z kratší historie by „nejlepší cena za rok“ byla zavádějící. */
const MIN_DAYS = 180
/** Haléřové rozdíly (4,606 × 4,61 Kč) nejsou jiná cena. */
const EPS = 0.011
/** Kolik produktů jde poslat v jednom požadavku. */
export const MAX_PATHS = 24

const stores = new Map<string, Promise<Map<string, Entry>>>()
const cacheKey = (p: Provider) => `hlidac-${p.id}`

function load(p: Provider) {
  let s = stores.get(p.id)
  if (!s) {
    s = cache.get<Record<string, Entry>>(cacheKey(p)).then((o) => new Map(Object.entries(o ?? {})))
    stores.set(p.id, s)
  }
  return s
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)

/** Shrne denní ceny (od nejstarší); dny se současnou cenou na konci se nepočítají, to je akce, kterou hodnotíme. */
export function yearHistory(rows: any, now: number): YearHistory | null {
  const days: { x: string; y: number }[] = Array.isArray(rows) ? rows.filter((r) => num(r?.y)) : []
  let end = days.length
  while (end > 0 && Math.abs(days[end - 1].y - now) <= EPS) end--
  if (days.length < MIN_DAYS || !end) return null
  const h: YearHistory = { days: days.length, min: Infinity, max: 0, times: 0, last: null }
  let below = false
  for (const { x, y } of days.slice(0, end)) {
    h.min = Math.min(h.min, y)
    h.max = Math.max(h.max, y)
    const lower = y < now - EPS
    if (lower && !below) h.times++
    if (lower) h.last = String(x).slice(0, 10)
    below = lower
  }
  return h
}

/** Vytáhne z odpovědi jen to, co štítek potřebuje; neúplná data = jako by produkt neznal. */
export function parseDetail(body: any): RealDiscount | null {
  const m = body?.metadata
  const price = num(m?.currentPrice)
  const real = num(m?.realDiscount)
  if (!price || real === null) return null
  return { price, real, min: m.type === 'eu-minimum' ? num(m.minPrice) : null, common: num(m.commonPrice) || null, year: yearHistory(body.data?.currentPrice, price) }
}

async function fetchOne(url: string): Promise<RealDiscount | null> {
  const r = await fetch(`https://api.hlidacshopu.cz/v2/detail?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(TIMEOUT) })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`Hlídač shopů ${r.status}`)
  return parseDetail(await r.json())
}

/** Reálné slevy podle cesty produktu na webu obchodu. Při výpadku Hlídače produkty ve výsledku chybí. */
export async function realDiscounts(p: Provider, paths: string[]): Promise<Record<string, RealDiscount | null>> {
  const known = await load(p)
  const fresh = (e?: Entry) => !!e && Date.now() - e.at < TTL && (!e.v || 'year' in e.v) // bez `year` = uložila starší verze
  const missing = [...new Set(paths)].filter((x) => !fresh(known.get(x)))
  let down = false // po první chybě zbytek dávky nezkoušíme, ať výpadek nezdržuje a Hlídač nezatěžujeme
  await pool(missing, 4, async (path) => {
    if (down) return
    try {
      known.set(path, { at: Date.now(), v: await fetchOne(p.site + path) })
    } catch (e) {
      down = true
      console.warn('Reálné slevy:', (e as Error).message)
    }
  })
  if (missing.length) {
    for (const [k, e] of known) if (!fresh(e)) known.delete(k)
    await cache.set(cacheKey(p), Object.fromEntries(known))
  }
  return Object.fromEntries(paths.flatMap((x) => (known.has(x) ? [[x, known.get(x)!.v]] : [])))
}
