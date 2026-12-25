import { useEffect, useState } from 'react'
import { kc, pct } from './format'
import type { Product, RealDiscount } from './types'

/** Nejvýš tolik produktů bere server v jednom požadavku (MAX_PATHS v server/hlidac.ts). */
const CHUNK = 24

export type RealDiscounts = Record<string, RealDiscount | null>

/** Reálné slevy produktů v otevřené složce; dotahují se po dávkách a po zavření se přestane. */
export function useRealDiscounts(storeId: string, products: Product[]): RealDiscounts {
  const [found, setFound] = useState<RealDiscounts>({})
  const key = products.flatMap((p) => p.path || []).join('\n') // stejné produkty = nenačítat znovu
  useEffect(() => {
    if (!key) return
    const ctl = new AbortController()
    const paths = key.split('\n')
    ;(async () => {
      for (let i = 0; i < paths.length; i += CHUNK) {
        const r = await fetch(`/api/${storeId}/real-discounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paths: paths.slice(i, i + CHUNK) }),
          signal: ctl.signal,
        })
        if (!r.ok) return
        const got: RealDiscounts = await r.json()
        if (ctl.signal.aborted) return
        setFound((cur) => ({ ...cur, ...got }))
      }
    })().catch(() => {}) // štítky jsou jen navíc – bez nich složka funguje dál
    return () => ctl.abort()
  }, [storeId, key])
  return found
}

export interface RealLabel {
  text: string
  tone: 'good' | 'neutral' | 'bad'
  title: string
}

/** Štítek reálné slevy; null = Hlídač produkt nezná nebo má jinou cenu než appka (jiný sklad, starší data). */
export function realLabel(p: Product, d: RealDiscount | null | undefined): RealLabel | null {
  if (!d || Math.abs(d.price - p.salePrice) > 0.011) return null
  const title = [d.min && `Nejnižší cena 30 dní před akcí ${kc(d.min)}`, d.common && `běžná cena ${kc(d.common)}`, 'zdroj Hlídač shopů']
    .filter(Boolean)
    .join(' · ')
  if (d.real >= 0.005) return { text: `Reálně ${pct(d.real)}`, tone: 'good', title }
  const even = d.real > -0.005
  if (d.min === null) return { text: even ? 'Běžná cena' : 'Dražší než obvykle', tone: even ? 'neutral' : 'bad', title }
  if (!even) return { text: `Nedávno levnější – ${kc(d.min)}`, tone: 'bad', title }
  // Před akcí stál stejně: buď je to jeho běžná cena, nebo se akce jen opakuje.
  return { text: d.common && p.salePrice < d.common * 0.995 ? 'Nedávno stejná cena' : 'Běžná cena', tone: 'neutral', title }
}
