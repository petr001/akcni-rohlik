// Tenký klient neoficiálního REST API webu rohlik.cz (reverse engineering, viz README).
import { Session } from '../../http.js'

export const newSession = () =>
  new Session({
    base: 'https://www.rohlik.cz',
    label: 'Rohlik',
    errorMessage: (b) => b?.messages?.[0]?.content,
  })

export interface Category {
  id: number
  name: string
  slug: string
}

export async function subcategoryIds(api: Session, type: 'normal' | 'sales', id?: number): Promise<number[]> {
  const r = await api.req(`/api/v1/categories/${type}${id ? `/${id}` : ''}/subcategories`)
  return r.categoryIds ?? []
}

export async function categoryNames(api: Session, ids: number[]): Promise<Category[]> {
  const out: Category[] = []
  for (let i = 0; i < ids.length; i += 20) {
    const q = ids.slice(i, i + 20).map((x) => `categories=${x}`).join('&')
    const r = await api.req<any[]>(`/api/v1/categories?${q}&type=normal`)
    for (const c of r) out.push({ id: c.categoryId, name: c.name, slug: c.slug })
  }
  return out
}

/** ID všech produktů v akci v dané kategorii (bez id = celý Rohlík). */
export async function saleProductIds(api: Session, categoryId?: number): Promise<number[]> {
  const ids: number[] = []
  for (let page = 0; page < 60; page++) {
    const r = await api.req(
      `/api/v1/categories/sales${categoryId ? `/${categoryId}` : ''}/products?page=${page}&size=100&sort=recommended&filter=&excludeProductIds=`,
    )
    const got: number[] = r.productIds ?? []
    ids.push(...got)
    if (got.length < 100) break
  }
  return ids
}

export async function productCards(api: Session, ids: number[]): Promise<any[]> {
  const out: any[] = []
  for (let i = 0; i < ids.length; i += 50) {
    const q = ids.slice(i, i + 50).map((x) => `products=${x}`).join('&')
    const r = await api.req<any[]>(`/api/v1/products/card?${q}&categoryType=sales`)
    out.push(...r)
  }
  return out
}

/** Návrh adresy z našeptávače Rohlíku (Seznam). `unspecificAddress` = jen obec/ulice bez čísla. */
export interface Suggestion {
  suggestText: string
  suggestHint: string
  city: string
  latitude: number
  longitude: number
  unspecificAddress: boolean
  [k: string]: unknown
}

export async function autocomplete(api: Session, q: string): Promise<{ sessionId: string; suggestions: Suggestion[] }> {
  const r = await api.req(`/api/v3/address/autocomplete?query=${encodeURIComponent(q)}`)
  return { sessionId: r.sessionId, suggestions: r.suggestions ?? [] }
}

/** Potvrzení návrhu → sklad a zóna, které místo obsluhují (bez `warehouseId` sem Rohlík nedováží). */
export async function confirm(api: Session, sessionId: string, s: Suggestion) {
  return api.req<{ id?: number; displayAddress: string; latitude: number; longitude: number; warehouseId?: number; zoneId?: number }>(
    '/api/v4/address/autocomplete/confirm',
    { method: 'POST', body: JSON.stringify(s), headers: { 'X-Custom-SessionId': sessionId } },
  )
}

/**
 * Přepne nabídku session na oblast místa (stejně jako „změnit oblast doručení“ na webu – stačí obec, adresa se neukládá).
 * Vrací sklad, ze kterého pak session dostává akce.
 */
export async function setZone(api: Session, place: { name: string; latitude: number; longitude: number; warehouseId: number; zoneId?: number }) {
  const r = await api.req('/services/frontend-service/delivery-zone/set', {
    method: 'POST',
    headers: { 'X-Origin': 'WEB' },
    body: JSON.stringify({
      fullAddress: place.name,
      city: place.name,
      streetWithNumber: '',
      postalCode: '',
      latitude: place.latitude,
      longitude: place.longitude,
      coordinates: { latitude: place.latitude, longitude: place.longitude },
      warehouseId: place.warehouseId,
      zoneId: place.zoneId,
      isGeocodeResult: true,
      unspecificAddress: true,
    }),
  })
  return r?.store?.storeId as number | undefined
}
