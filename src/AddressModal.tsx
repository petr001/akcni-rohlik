import { useEffect, useRef, useState } from 'react'
import type { Store } from './stores'

interface Props {
  store: Store
  current: string | null
  /** Uloží ověřenou adresu (zápis tak, jak ho uživatel zadal / vybral). */
  onSave: (address: string) => void
  /** Zavření bez změny – jen když už nějaká adresa je. */
  onClose: (() => void) | null
  /** Bez adresy nejde obchod používat → nabídni návrat jinam. */
  onLeave: (() => void) | null
  leaveLabel?: string
}

/**
 * Místo doručení pro obchody, kde akce a ceny závisí na adrese (Košík má jiné akce v Praze a v Brně).
 * Našeptávač i ověření jdou přes server (/api/:obchod/address/…), stejně jako na webu obchodu stačí město nebo PSČ.
 */
export function AddressModal({ store, current, onSave, onClose, onLeave, leaveLabel }: Props) {
  const [text, setText] = useState(current ?? '')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [active, setActive] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const picked = useRef<string | null>(null) // vybraný návrh – nehledat pro něj znovu

  useEffect(() => {
    input.current?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  useEffect(() => {
    if (!onClose) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', h)
    return () => removeEventListener('keydown', h)
  }, [onClose])

  // Našeptávač s malým zpožděním, ať se neptáme na každé písmeno.
  useEffect(() => {
    const q = text.trim()
    if (q.length < 2 || q === picked.current) return
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/${store.id}/address/suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        if (r.ok) {
          setSuggestions(await r.json())
          setActive(-1)
        }
      } catch {}
    }, 200)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [text, store.id])

  const submit = async (value = text) => {
    const address = value.trim()
    if (!address) return
    setChecking(true)
    setError(null)
    setSuggestions([])
    try {
      const r = await fetch(`/api/${store.id}/address/check?address=${encodeURIComponent(address)}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      onSave(address)
    } catch (e) {
      setError((e as Error).message || 'Adresu se nepodařilo ověřit')
    } finally {
      setChecking(false)
    }
  }
  const pick = (s: string) => {
    picked.current = s
    setText(s)
    setSuggestions([])
    submit(s)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (!suggestions.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, -1))
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault()
      pick(suggestions[active])
    }
  }

  return (
    <div className="fade fixed inset-0 z-[70] flex items-end justify-center bg-black/45 p-3 backdrop-blur-md sm:items-center" onClick={() => onClose?.()}>
      <div role="dialog" aria-modal="true" aria-labelledby="address-title" onClick={(e) => e.stopPropagation()} className="pop-in w-full max-w-md rounded-3xl bg-surface p-5 shadow-pop ring-1 ring-line">
        <div className="mb-1 flex items-start gap-2">
          <h2 id="address-title" className="text-lg font-bold">Kam ti {store.name} doručuje?</h2>
          {onClose && (
            <button onClick={onClose} aria-label="Zavřít" className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 text-lg leading-none">×</button>
          )}
        </div>
        <p className="mb-4 text-sm text-muted">
          {store.name} má akce a ceny podle místa doručení. Stačí město nebo PSČ, stejně jako na {store.host}.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <label htmlFor="address-input" className="mb-1 block text-sm font-semibold">Místo doručení</label>
          <div className="relative">
            <input
              id="address-input"
              ref={input}
              value={text}
              onChange={(e) => {
                picked.current = null
                setText(e.target.value)
                setError(null)
                if (e.target.value.trim().length < 2) setSuggestions([])
              }}
              onKeyDown={onKey}
              placeholder="Např. Brno nebo 60200"
              autoComplete="off"
              role="combobox"
              aria-expanded={suggestions.length > 0}
              aria-controls="address-suggestions"
              aria-activedescendant={active >= 0 ? `address-s-${active}` : undefined}
              aria-invalid={!!error}
              className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/40"
            />
            {suggestions.length > 0 && (
              <ul id="address-suggestions" role="listbox" className="absolute inset-x-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-xl bg-surface py-1 shadow-pop ring-1 ring-line">
                {suggestions.map((s, i) => (
                  <li
                    key={s}
                    id={`address-s-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(s)}
                    className={`cursor-pointer px-3.5 py-2 text-sm ${i === active ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2'}`}
                  >
                    {s}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-sale">{error}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" disabled={checking || !text.trim()} className="h-10 rounded-full bg-accent px-4 text-sm font-bold text-accent-ink transition active:scale-95 disabled:opacity-50">
              {checking ? 'Ověřuji…' : 'Použít'}
            </button>
            {onLeave && (
              <button type="button" onClick={onLeave} className="h-10 rounded-full bg-surface-2 px-4 text-sm font-semibold transition active:scale-95">
                {leaveLabel ?? 'Zpět'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
