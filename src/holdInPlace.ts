/** Jakýkoli vlastní zásah uživatele – pak už mu do scrollu nesaháme. */
const USER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

let stopPrevious = () => {}

/**
 * Drží prvek po dobu animace (`ms`) na stejném místě okna, i když se nad ním mění výška obsahu.
 * Volat před změnou stavu. Dorovnává se v `requestAnimationFrame`, tedy po spočítání snímku animace
 * a ještě před vykreslením. Na začátku a konci stránky scroll zastaví prohlížeč.
 * Na pomalém zařízení animace začne později, proto se drží, dokud na `.swap` prvku ještě běží.
 */
export function holdInPlace(el: HTMLElement, ms: number) {
  stopPrevious()
  const top = el.getBoundingClientRect().top
  const start = performance.now()
  let frame = 0
  const stop = () => {
    cancelAnimationFrame(frame)
    USER_EVENTS.forEach((e) => window.removeEventListener(e, stop))
  }
  const adjust = () => {
    const diff = el.getBoundingClientRect().top - top
    if (diff) window.scrollBy({ top: diff, behavior: 'instant' })
    const animating = el.querySelector(':scope > .swap')?.getAnimations().length
    if (performance.now() - start > ms + 100 && !animating) stop()
    else frame = requestAnimationFrame(adjust)
  }
  USER_EVENTS.forEach((e) => window.addEventListener(e, stop, { passive: true }))
  stopPrevious = stop
  frame = requestAnimationFrame(adjust)
}
