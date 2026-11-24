import { useEffect, useRef } from 'react'
import type { CartLine } from './cart'
import { bookmarkletHref } from './bookmarklet'
import { Img } from './Img'
import { kc } from './format'
import type { Store } from './stores'

interface Props {
  store: Store
  lines: CartLine[]
  total: number
  /** Id produktů v aktuálně načtených akcích (null = ještě se načítá → nic neoznačovat). */
  inDeals: Set<number> | null
  onQty: (id: number, qty: number) => void
  onClear: () => void
  onClose: () => void
}

/** Lokální košík: úprava množství + odkaz k přetažení do lišty záložek (bookmarklet, který košík vloží na web obchodu). */
export function CartModal({ store, lines, total, inDeals, onQty, onClear, onClose }: Props) {
  const link = useRef<HTMLAnchorElement>(null)
  // React 19 blokuje javascript: URL v atributu href, proto ho nastavíme přímo na prvku.
  useEffect(() => {
    link.current?.setAttribute('href', bookmarkletHref(location.origin, store))
  }, [store])
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', h)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      removeEventListener('keydown', h)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const gone = inDeals ? lines.filter((l) => !inDeals.has(l.p.id)) : []

  return (
    <div className="fade fixed inset-0 z-[60] flex items-end justify-center bg-black/45 p-3 backdrop-blur-md sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="Košík" onClick={(e) => e.stopPropagation()} className="pop-in flex max-h-[90vh] w-full max-w-lg flex-col rounded-3xl bg-surface p-5 shadow-pop ring-1 ring-line">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="text-lg font-bold">Košík</h2>
          <button onClick={onClear} className="h-8 rounded-full bg-surface-2 px-3.5 text-sm font-semibold transition hover:bg-sale/15 hover:text-sale active:scale-95">Vysypat</button>
          <button onClick={onClose} aria-label="Zavřít" className="ml-auto grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-lg leading-none">×</button>
        </div>

        {gone.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl bg-sale/10 p-3 text-sm">
            <span className="flex-1">
              {gone.length === 1 ? '1 položka teď není' : `${gone.length} položky teď nejsou`} v akci{store.address ? ' pro zvolené místo doručení' : ''} – na {store.host} bude dražší nebo chybět.
            </span>
            <button onClick={() => gone.forEach((l) => onQty(l.p.id, 0))} className="h-8 rounded-full bg-surface px-3 font-semibold text-sale transition active:scale-95">
              Vyhodit
            </button>
          </div>
        )}
        <ul className="-mx-1 min-h-0 flex-1 divide-y divide-line overflow-y-auto px-1">
          {lines.map(({ p, qty }) => {
            const off = !!inDeals && !inDeals.has(p.id)
            return (
            <li key={p.id} className="flex items-center gap-3 py-2">
              <Img src={p.image} className={`h-12 w-12 shrink-0 rounded-lg ${off ? 'opacity-50 grayscale' : ''}`} />
              <div className="min-w-0 flex-1">
                <div className={`line-clamp-2 text-sm font-semibold leading-tight ${off ? 'text-muted' : ''}`}>{p.name}</div>
                <div className="text-xs text-muted">
                  {p.amount} · {off ? <><s>{kc(p.salePrice)}</s> <span className="font-semibold text-sale">není v akci</span></> : kc(p.salePrice)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button onClick={() => onQty(p.id, qty - 1)} aria-label={`Ubrat ${p.name}`} className="h-8 w-8 rounded-full bg-surface-2 font-bold active:scale-90">−</button>
                <span className="w-6 text-center text-sm font-bold">{qty}</span>
                <button onClick={() => onQty(p.id, qty + 1)} disabled={p.maxAmount > 0 && qty >= p.maxAmount} aria-label={`Přidat ${p.name}`} className="h-8 w-8 rounded-full bg-surface-2 font-bold active:scale-90 disabled:opacity-40">+</button>
              </div>
            </li>
            )
          })}
        </ul>

        <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
          <span className="text-sm text-muted">Celkem v akci</span>
          <span className="text-lg font-extrabold">{kc(total)}</span>
        </div>

        <div className="mt-4 rounded-2xl bg-surface-2 p-3.5 text-sm">
          <p className="font-semibold">Jak to dostat do {store.genitive}</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted">
            <li>
              Jednou přetáhni <a ref={link} onClick={(e) => e.preventDefault()} draggable className="inline-block cursor-grab rounded-full bg-accent px-3 py-0.5 font-bold text-accent-ink">{store.bookmark}</a> do lišty záložek.
            </li>
            <li>Otevři <a href={store.site + '/'} target="_blank" rel="noreferrer" className="font-semibold text-accent underline">{store.host}</a>, přihlas se a klikni na tu záložku.</li>
            <li>Povol vyskakovací okno – košík se doplní sám.</li>
          </ol>
        </div>
      </div>
    </div>
  )
}
