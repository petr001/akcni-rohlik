import { useCallback, useEffect, useState } from 'react'
import type { Product } from './types'
import { storeKey, type Store } from './stores'

export interface CartLine {
  p: Product
  qty: number
}

const read = (key: string): CartLine[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/**
 * Košík žije jen v prohlížeči (localStorage), zvlášť pro každý obchod; na web obchodu ho přenese bookmarklet.
 * Při změně obchodu se komponenta přemontuje (key v App), takže `store` se během života hooku nemění.
 */
export function useCart(store: Store) {
  const KEY = storeKey(store, 'cart')
  const [lines, setLines] = useState<CartLine[]>(() => read(KEY))

  const update = useCallback((fn: (l: CartLine[]) => CartLine[]) => {
    setLines((cur) => {
      const next = fn(cur)
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  }, [KEY])

  // Změna košíku v jiném okně/kartě appky.
  useEffect(() => {
    const h = (e: StorageEvent) => e.key === KEY && setLines(read(KEY))
    addEventListener('storage', h)
    return () => removeEventListener('storage', h)
  }, [KEY])

  const cap = (p: Product, qty: number) => Math.max(0, p.maxAmount > 0 ? Math.min(qty, p.maxAmount) : qty)

  const add = useCallback(
    (p: Product, qty = 1) =>
      update((l) => {
        const cur = l.find((x) => x.p.id === p.id)
        // Cena a akce se mohou mezi načteními změnit → držíme čerstvější data produktu.
        return cur ? l.map((x) => (x === cur ? { p, qty: cap(p, x.qty + qty) } : x)) : [...l, { p, qty: cap(p, qty) }]
      }),
    [update],
  )
  const setQty = useCallback(
    (id: number, qty: number) => update((l) => l.flatMap((x) => (x.p.id !== id ? [x] : cap(x.p, qty) > 0 ? [{ ...x, qty: cap(x.p, qty) }] : []))),
    [update],
  )
  const clear = useCallback(() => update(() => []), [update])
  /** Po načtení akcí: položkám, které v akci jsou, dosadí aktuální cenu a data (jinak by držely stav z doby přidání). */
  const refresh = useCallback(
    (current: Map<number, Product>) =>
      update((l) => {
        let changed = false
        const next = l.map((x) => {
          const p = current.get(x.p.id)
          if (!p || JSON.stringify(p) === JSON.stringify(x.p)) return x
          changed = true
          return { p, qty: cap(p, x.qty) }
        })
        return changed ? next : l
      }),
    [update],
  )

  return {
    lines,
    add,
    setQty,
    clear,
    refresh,
    count: lines.reduce((a, x) => a + x.qty, 0),
    total: lines.reduce((a, x) => a + x.qty * x.p.salePrice, 0),
    quantities: Object.fromEntries(lines.map((x) => [x.p.id, x.qty])) as Record<string, number>,
  }
}
