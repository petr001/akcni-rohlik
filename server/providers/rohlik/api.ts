// Tenký klient neoficiálního REST API webu rohlik.cz (reverse engineering, viz README).
import { Session } from '../../http.js'

export const anon = new Session({
  base: 'https://www.rohlik.cz',
  label: 'Rohlik',
  errorMessage: (b) => b?.messages?.[0]?.content,
})

export interface Category {
  id: number
  name: string
  slug: string
}

export async function subcategoryIds(type: 'normal' | 'sales', id?: number): Promise<number[]> {
  const r = await anon.req(`/api/v1/categories/${type}${id ? `/${id}` : ''}/subcategories`)
  return r.categoryIds ?? []
}

export async function categoryNames(ids: number[]): Promise<Category[]> {
  const out: Category[] = []
  for (let i = 0; i < ids.length; i += 20) {
    const q = ids.slice(i, i + 20).map((x) => `categories=${x}`).join('&')
    const r = await anon.req<any[]>(`/api/v1/categories?${q}&type=normal`)
    for (const c of r) out.push({ id: c.categoryId, name: c.name, slug: c.slug })
  }
  return out
}

/** ID všech produktů v akci v dané kategorii (bez id = celý Rohlík). */
export async function saleProductIds(categoryId?: number): Promise<number[]> {
  const ids: number[] = []
  for (let page = 0; page < 60; page++) {
    const r = await anon.req(
      `/api/v1/categories/sales${categoryId ? `/${categoryId}` : ''}/products?page=${page}&size=100&sort=recommended&filter=&excludeProductIds=`,
    )
    const got: number[] = r.productIds ?? []
    ids.push(...got)
    if (got.length < 100) break
  }
  return ids
}

export async function productCards(ids: number[]): Promise<any[]> {
  const out: any[] = []
  for (let i = 0; i < ids.length; i += 50) {
    const q = ids.slice(i, i + 50).map((x) => `products=${x}`).join('&')
    const r = await anon.req<any[]>(`/api/v1/products/card?${q}&categoryType=sales`)
    out.push(...r)
  }
  return out
}
