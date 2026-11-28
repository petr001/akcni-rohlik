import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** Délka rozbalení i sbalení sekce. */
export const SWAP_MS = 240
/** Prudký rozjezd a měkký dojezd – reaguje hned po kliknutí. */
const EASING = 'cubic-bezier(.2,.8,.2,1)'

interface Props {
  open: boolean
  id: string
  /** náhled sbalené sekce; bez něj se sekce rozbaluje z nulové výšky */
  preview?: ReactNode
  children: ReactNode
}

/**
 * Sbalitelná sekce: náhled a obsah sdílejí jedno místo (v toku je jen aktivní panel). Starý panel
 * zmizí hned (dva poloprůhledné přes sebe působily rozmazaně), nový se rychle objeví a výška obalu
 * se animuje od staré k nové. Oba panely zůstávají namontované (žádný remount ani
 * opětovné načítání obrázků), neaktivní je `visibility: hidden` + `inert`, takže nejde fokusovat.
 */
export function Swap({ open, id, preview, children }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const previewPane = useRef<HTMLDivElement>(null)
  const bodyPane = useRef<HTMLDivElement>(null)
  const was = useRef(open) // při namontování se neanimuje

  useLayoutEffect(() => {
    if (was.current === open) return
    was.current = open
    const el = box.current!
    const leaving = open ? previewPane.current : bodyPane.current
    const running = el.getAnimations()
    // přerušená animace pokračuje z aktuální výšky, jinak se začíná na výšce odcházejícího panelu
    const from = running.length ? el.getBoundingClientRect().height : (leaving?.offsetHeight ?? 0)
    running.forEach((a) => a.cancel())
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const frames = (to: number) => [{ height: `${from}px` }, { height: `${to}px` }]
    const animation = el.animate(frames(el.offsetHeight), { duration: SWAP_MS, easing: EASING })
    const entering = open ? bodyPane.current : previewPane.current
    if (!entering) return
    // obsah se může během animace změnit (hledání, „Vše“, stahování, šířka okna) – cíl se mu přizpůsobí
    const watch = new ResizeObserver(() => (animation.effect as KeyframeEffect).setKeyframes(frames(entering.offsetHeight)))
    watch.observe(entering)
    const unwatch = () => watch.disconnect()
    animation.finished.then(unwatch, unwatch)
  }, [open])

  return (
    <div ref={box} className="swap">
      {preview && (
        <div ref={previewPane} id={`${id}-preview`} className="swap-pane" data-active={!open} inert={open}>
          {preview}
        </div>
      )}
      <div ref={bodyPane} id={`${id}-body`} className="swap-pane" data-active={open} inert={!open}>
        {children}
      </div>
    </div>
  )
}
