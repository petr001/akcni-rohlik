import { memo } from 'react'
import type { Product } from './types'
import { kc, pct, till } from './format'
import { Img } from './Img'
import { CartControls } from './CartControls'
import type { RealLabel } from './realDiscount'

const TONE = { good: 'bg-accent-soft text-accent', neutral: 'bg-surface-2 text-muted', bad: 'bg-surface-2 text-warn' }

interface Props {
  p: Product
  inCart: number
  added: boolean
  /** Štítek reálné slevy (jen ve složce); null = nenačtený nebo neznámý, místo pro něj zůstává, ať karta neposkočí. */
  real?: RealLabel | null
  onAdd: (p: Product) => void
  onRemove: (p: Product) => void
}

/** memo: v nákupním seznamu jsou karet stovky a při úpravě seznamu se většina nemění. */
export const ProductCard = memo(function ProductCard({ p, inCart, added, real, onAdd, onRemove }: Props) {
  return (
    <div className="flex flex-col rounded-2xl bg-surface p-2.5 shadow-card">
      <div className="relative">
        <Img src={p.image} className="aspect-square rounded-xl" />
        <span className="absolute left-2 top-2 rounded-full bg-sale px-2 py-0.5 text-xs font-extrabold text-sale-ink shadow">
          {pct(p.discount)}
        </span>
        <CartControls p={p} inCart={inCart} added={added} onAdd={onAdd} onRemove={onRemove} />
      </div>
      <div className="mt-2 line-clamp-2 min-h-[2.5rem] text-sm font-semibold leading-tight">{p.name}</div>
      <div className="text-xs text-muted">{p.amount}</div>
      <div className="mt-auto pt-2">
        <div className="whitespace-nowrap text-lg font-extrabold leading-tight text-sale">{kc(p.salePrice)}</div>
        <div className="whitespace-nowrap text-xs text-muted">
          <s>{kc(p.originalPrice)}</s> {till(p.validTill)}
        </div>
        {real !== undefined && (
          <div className="mt-1.5 min-h-[38px]">
            {real && (
              <span title={real.title} className={`fade inline-block rounded-[10px] px-2 text-[11px] font-bold leading-5 ${TONE[real.tone]}`}>
                {real.text}
              </span>
            )}
            <div className="mt-0.5 min-h-4 text-[11px] font-semibold leading-4">
              {real?.year && (
                <span title={real.year.title} className={`fade ${real.year.best ? 'text-accent' : 'text-muted'}`}>
                  {real.year.text}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
})
