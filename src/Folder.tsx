import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Group, Product } from './types'
import { ProductCard } from './ProductCard'
import { norm } from './format'
import { realLabel, useRealDiscounts } from './realDiscount'

interface Props {
  storeId: string
  group: Group
  query: string
  origin: DOMRect | null
  quantities: Record<string, number>
  addedId: number | null
  onAdd: (p: Product) => void
  onRemove: (p: Product) => void
  onClose: () => void
}

/** „Složka“ jako na iPhonu: roste z místa karty, pozadí se rozmaže. */
export function Folder({ storeId, group, query, origin, quantities, addedId, onAdd, onRemove, onClose }: Props) {
  const [closing, setClosing] = useState(false)
  const close = useCallback(() => {
    setClosing(true)
    setTimeout(onClose, 260)
  }, [onClose])

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('keydown', h)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      removeEventListener('keydown', h)
      document.body.style.overflow = prev
    }
  }, [close])

  // stejné hledání jako v seznamu: shoduje-li se název druhu, zůstanou všechny produkty, jinak jen odpovídající
  const q = norm(query.trim())
  const products =
    q && !norm(group.name + ' ' + group.parent + ' ' + group.topName).includes(q)
      ? group.products.filter((p) => norm(p.name).includes(q))
      : group.products

  const found = useRealDiscounts(storeId, products)
  // stálé objekty štítků, ať se při přidání do košíku nepřekreslují všechny karty (ProductCard je memo)
  const labels = useMemo(() => new Map(group.products.map((p) => [p.id, realLabel(p, found[p.path ?? ''])])), [group, found])

  const dx = origin ? origin.left + origin.width / 2 - innerWidth / 2 : 0
  const dy = origin ? origin.top + origin.height / 2 - innerHeight / 2 : 24

  return (
    <div
      className={`${closing ? 'fade-out' : 'fade'} fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-3 backdrop-blur-md`}
      onClick={close}
    >
      <div
        role="dialog"
        aria-label={group.name}
        style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as React.CSSProperties}
        className={`${closing ? 'folder-out' : 'folder-in'} flex max-h-[88vh] w-full max-w-[1280px] flex-col rounded-[2rem] bg-bg shadow-pop ring-1 ring-line`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-6 pb-2 pt-5">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">{group.name}</h2>
            <p className="text-sm text-muted">
              {group.parent && `${group.parent} · `}
              {products.length === group.products.length ? products.length : `${products.length} z ${group.products.length}`} v akci
              {' · '}
              <a href="https://www.hlidacshopu.cz/metodika/" target="_blank" rel="noreferrer" className="hover:underline">
                reálná sleva podle Hlídače shopů
              </a>
            </p>
          </div>
          <button onClick={close} className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-lg transition active:scale-90" aria-label="Zavřít">
            ✕
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 overflow-y-auto overscroll-contain p-4 pt-2 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
          {products.map((p) => (
            <ProductCard key={p.id} p={p} inCart={quantities[p.id] ?? 0} added={addedId === p.id} real={labels.get(p.id) ?? null} onAdd={onAdd} onRemove={onRemove} />
          ))}
        </div>
      </div>
    </div>
  )
}
