import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cardsOf, topDeal, type Deals, type Group, type Product } from './types'
import { GroupCard } from './GroupCard'
import { Folder } from './Folder'
import { CartModal } from './CartModal'
import { About } from './About'
import { EXPORT_TYPE, exportItems } from './bookmarklet'
import { useCart } from './cart'
import { SWAP_MS, Swap } from './Swap'
import { holdInPlace } from './holdInPlace'
import { CartIcon } from './CartIcon'
import { ListIcon } from './ListIcon'
import { Preview } from './Preview'
import { ShoppingList } from './ShoppingList'
import { categoryIcon, kc, norm } from './format'
import { DEFAULT_STORE, STORES, exportHash, storeById, storeFromExportHash, storeKey, type Store } from './stores'
import { AddressModal } from './AddressModal'

const ABOUT_HASH = '#o-aplikaci'

// Otevřená sekce se neukládá – po načtení jsou všechny sbalené. Úklid starých klíčů z dřívějších verzí.
try {
  localStorage.removeItem('fast-rohlik:open')
  localStorage.removeItem('fast-rohlik:collapsed')
} catch {}

const STORE_KEY = 'fast-rohlik:store'

/** Náhled sbalených sekcí: všechny druhy (víc řádků) vs. jeden řádek + „+N dalších“. Společné pro všechny obchody. */
const PREVIEW_ALL_KEY = 'fast-rohlik:preview-all'
const savedPreviewAll = () => {
  try {
    return localStorage.getItem(PREVIEW_ALL_KEY) !== '0'
  } catch {
    return true
  }
}
const savedStore = () => {
  try {
    return storeById(localStorage.getItem(STORE_KEY))
  } catch {
    return undefined
  }
}

/** Vybraný obchod; při přepnutí se celá appka přemontuje (košík, akce i stav UI jsou po obchodech). */
/** Uložené místo doručení obchodu (localStorage), null = zatím nezadané. */
function savedAddress(store: Store): string | null {
  try {
    return localStorage.getItem(storeKey(store, 'address')) || null
  } catch {
    return null
  }
}

export default function App() {
  // Okno otevřené bookmarkletem (#export…) patří obchodu z adresy, ne naposledy vybranému.
  const [store, setStore] = useState<Store>(() => storeFromExportHash(location.hash) ?? savedStore() ?? DEFAULT_STORE)
  useEffect(() => {
    document.title = `Akční ${store.name}`
  }, [store])
  const choose = (s: Store) => {
    try {
      localStorage.setItem(STORE_KEY, s.id)
    } catch {}
    window.scrollTo(0, 0)
    setStore(s)
  }
  return <StoreApp key={store.id} store={store} onStore={choose} />
}

function StoreApp({ store, onStore }: { store: Store; onStore: (s: Store) => void }) {
  const [deals, setDeals] = useState<Deals | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cart = useCart(store)
  const [open, setOpen] = useState<number | null>(null)
  const [origin, setOrigin] = useState<DOMRect | null>(null)
  const [addedId, setAddedId] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [openSection, setOpenSection] = useState<number | null>(null) // accordion: nejvýš jedna otevřená, po načtení vše sbalené
  const [loading, setLoading] = useState(false)
  const [previewAll, setPreviewAll] = useState(savedPreviewAll)
  const togglePreviewAll = () => {
    const next = !previewAll
    try {
      localStorage.setItem(PREVIEW_ALL_KEY, next ? '1' : '0')
    } catch {}
    setPreviewAll(next)
  }
  const [listMode, setListMode] = useState(() => location.hash === '#seznam') // nákupní seznam místo mřížky druhů
  const [showCart, setShowCart] = useState(false)
  const [about, setAbout] = useState(() => location.hash === ABOUT_HASH)
  // Stránka „O aplikaci“ je záznam v historii, takže tlačítko zpět v prohlížeči funguje.
  const toggleAbout = (next: boolean) => {
    window.scrollTo(0, 0)
    if (next) {
      history.pushState({ about: true }, '', ABOUT_HASH)
      setAbout(true)
    } else if (history.state?.about) {
      history.back() // zavře ji popstate níže
    } else {
      history.replaceState(null, '', location.pathname + location.search)
      setAbout(false)
    }
  }
  useEffect(() => {
    const onPop = () => {
      setAbout(location.hash === ABOUT_HASH)
      window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // Okno otevřené bookmarkletem z webu obchodu: pošle mu košík a zavře se.
  const exporting = location.hash === exportHash(store) && !!window.opener
  const [progress, setProgress] = useState<string | null>(null)

  // Místo doručení (Rohlík i Košík mají akce podle adresy). Bez něj se akce nestahují a vyskočí modal.
  const addressKey = storeKey(store, 'address')
  const [address, setAddress] = useState<string | null>(() => (store.address ? savedAddress(store) : null))
  const [askAddress, setAskAddress] = useState(false)
  const needAddress = !!store.address && !address
  const saveAddress = (a: string) => {
    try {
      localStorage.setItem(addressKey, a)
    } catch {}
    setAskAddress(false)
    if (a === address) return
    setDeals(null)
    setAddress(a)
  }
  const otherStore = STORES.find((s) => s.id !== store.id) ?? DEFAULT_STORE
  // Zpět jde jen do obchodu, který místo nepotřebuje nebo ho už má; adresu z jiného obchodu nabídneme předvyplněnou.
  const canLeave = !otherStore.address || !!savedAddress(otherStore)
  const knownAddress = address ?? STORES.map((s) => (s.id !== store.id && s.address ? savedAddress(s) : null)).find(Boolean) ?? null

  /** Akce se stahují po hlavních kategoriích (každá je samostatný krátký požadavek). */
  const gen = useRef(0) // novější načtení (třeba po změně adresy) přebije rozběhnuté starší
  const load = useCallback(async (refresh = false) => {
    if (store.address && !address) return
    const my = ++gen.current
    const stale = () => my !== gen.current
    const where = address ? `address=${encodeURIComponent(address)}` : ''
    const qs = (...parts: string[]) => (parts.filter(Boolean).length ? `?${parts.filter(Boolean).join('&')}` : '')
    setLoading(true)
    setError(null)
    try {
      const get = async (refresh = false) => {
        const r = await fetch(`/api/${store.id}/deals${qs(where, refresh ? 'refresh=1' : '')}`)
        const j = await r.json()
        if (!r.ok) throw new Error(j.error)
        return j as Deals
      }
      let d = await get(refresh)
      if (stale()) return
      setDeals(d)
      const todo = d.pending
      for (let i = 0; i < todo.length; i++) {
        setProgress(`Stahuji akce z ${store.genitive}… ${i + 1}/${todo.length}`)
        const r = await fetch(`/api/${store.id}/deals/part/${todo[i]}${qs(where)}`, { method: 'POST' })
        if (stale()) return
        if (!r.ok) throw new Error((await r.json()).error)
        d = await get()
        if (stale()) return
        setDeals(d)
      }
    } catch (e) {
      if (!stale()) setError((e as Error).message)
    } finally {
      if (!stale()) {
        setProgress(null)
        setLoading(false)
      }
    }
  }, [store, address])

  // Po načtení akcí na pozadí přednačti obrázky reprezentantů, ať se při otevření sekce neobjevují až za chvíli.
  useEffect(() => {
    if (!deals || loading) return
    const urls = deals.groups.map((g) => (g.products.length ? topDeal(g).image : '')).filter(Boolean)
    let i = 0
    const t = setInterval(() => {
      for (const u of urls.slice(i, i + 6)) new Image().src = u
      i += 6
      if (i >= urls.length) clearInterval(t)
    }, 250)
    return () => clearInterval(t)
  }, [deals, loading])

  // Aktivní chip držíme viditelný jen vodorovně v liště (stránka se kvůli tomu nescrolluje).
  useEffect(() => {
    if (openSection === null) return
    document.querySelectorAll<HTMLElement>(`nav[aria-label="Kategorie"] [data-chip="${openSection}"]`).forEach((chip) => {
      const nav = chip.parentElement as HTMLElement
      if (!nav.offsetParent) return
      const left = chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2
      nav.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    })
  }, [openSection, deals])

  useEffect(() => {
    load()
  }, [load])

  // Po dokončení načtení: produkty v aktuálních akcích (pro košík – aktuální ceny, označení toho, co v akci není).
  const current = useMemo(() => {
    // jen kompletní nabídka: během stahování nebo po chybě by chybějící kategorie vypadaly jako „není v akci“
    if (!deals || loading || error) return null
    return new Map(deals.groups.flatMap((g) => g.products.map((p) => [p.id, p] as const)))
  }, [deals, loading, error])
  const { refresh: refreshCart } = cart
  useEffect(() => {
    if (current) refreshCart(current)
  }, [current, refreshCart])
  const inDeals = useMemo(() => (current ? new Set(current.keys()) : null), [current])

  useEffect(() => {
    if (!exporting) return
    window.opener.postMessage({ type: EXPORT_TYPE, items: exportItems(cart.lines) }, store.site)
    setTimeout(() => window.close(), 300)
  }, [exporting, store.site]) // košík se čte jen jednou při otevření okna

  const add = (p: Product, qty = 1) => {
    cart.add(p, qty)
    setAddedId(p.id)
    setTimeout(() => setAddedId((x) => (x === p.id ? null : x)), 1300)
  }
  const remove = (p: Product) => cart.setQty(p.id, (cart.quantities[p.id] ?? 0) - 1)
  const addAll = (items: { p: Product; qty: number }[]) => items.forEach(({ p, qty }) => add(p, qty))
  const toggleList = () => {
    const next = !listMode
    setListMode(next)
    history.replaceState(null, '', next ? '#seznam' : location.pathname + location.search)
  }

  const sections = useMemo(() => {
    if (!deals) return []
    const q = norm(query.trim())
    let list = deals.groups
    if (q) list = list.filter((g) => norm(g.name + ' ' + g.parent + ' ' + g.topName).includes(q) || g.products.some((p) => norm(p.name).includes(q)))
    // sekce = hlavní kategorie v pořadí obchodu; pořadí „v regálu“ určuje server (topOrder, order)
    const by = new Map<number, { id: number; name: string; order: number; groups: Group[] }>()
    for (const g of list) {
      const sec = by.get(g.topId) ?? { id: g.topId, name: g.topName, order: g.topOrder, groups: [] }
      sec.groups.push(g)
      by.set(g.topId, sec)
    }
    return [...by.values()].sort((a, b) => a.order - b.order)
  }, [deals, query])
  const searching = query.trim() !== ''
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      if (!searchRef.current) return
      e.preventDefault()
      searchRef.current.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const jumps = useRef(0) // novější klik na chip nebo nadpis ruší dřívější skok
  /** Skok z chipu v liště kategorií: po skončení animace výšky plynule doscrolluje na sekci. */
  const scrollWhenDone = (id: number) => {
    const my = ++jumps.current
    const from = window.scrollY
    let done = false
    const go = () => {
      if (done || my !== jumps.current) return
      done = true
      document.getElementById(`cat-${id}`)?.scrollIntoView({
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start',
      })
    }
    // animace spouští až překreslení po změně stavu, proto o snímek později
    requestAnimationFrame(() => {
      if (my !== jumps.current) return
      // Swap během změření výšek stránku krátce zkrátí a prohlížeč zarazí scroll; teď už animace drží původní výšku
      window.scrollTo({ top: from, behavior: 'instant' })
      const running = document.querySelector(`#cat-${id} > .swap`)?.getAnimations() ?? []
      Promise.all(running.map((a) => a.finished)).then(go, () => {}) // zrušenou animaci dořeší pojistka
    })
    setTimeout(go, 800) // pojistka
  }
  const toggle = (id: number) => {
    // kliknutá sekce zůstane na místě, i když se nad ní zavírá jiná (scroll se po dobu animace dorovnává)
    jumps.current++
    holdInPlace(document.getElementById(`cat-${id}`)!, SWAP_MS)
    setOpenSection(openSection === id ? null : id)
  }
  const jump = (id: number) => {
    scrollWhenDone(id) // před změnou stavu, ať si zapamatuje současný scroll
    setOpenSection(id)
  }
  const groupCount = sections.reduce((n, s) => n + s.groups.length, 0)

  const openGroup: Group | undefined = deals?.groups.find((g) => g.id === open)
  const closeFolder = useCallback(() => setOpen(null), [])

  const chips =
    sections.length > 1 ? (
      <nav className="chips-scroll relative -mx-3 flex flex-nowrap gap-1 overflow-x-auto px-3 py-0.5" aria-label="Kategorie">
        {sections.map((sec) => (
          <a
            key={sec.id}
            href={`#cat-${sec.id}`}
            onClick={(e) => { e.preventDefault(); jump(sec.id) }}
            aria-current={sec.id === openSection ? 'true' : undefined}
            data-chip={sec.id}
            title={sec.name}
            aria-label={sec.name}
            className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md border bg-surface px-2 py-0.5 text-xs font-medium transition hover:border-accent hover:text-accent active:scale-95 max-md:min-h-8 max-md:px-2.5 ${sec.id === openSection ? 'border-accent text-accent' : 'border-line'}`}
          >
            {categoryIcon(sec.name) ? <span aria-hidden className="text-4xl leading-none">{categoryIcon(sec.name)}</span> : sec.name}
          </a>
        ))}
      </nav>
    ) : null
  const btn = 'rounded-full bg-surface-2 px-3.5 text-sm font-semibold transition active:scale-95 disabled:opacity-50'

  if (exporting) return <p className="p-6 text-center font-semibold">Posílám košík do {store.genitive}…</p>
  if (about) return <About onClose={() => toggleAbout(false)} />

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-10 pt-3">
      <header className="app-header sticky top-0 z-30 -mx-4 mb-4 border-b border-line px-4 py-2">
        <div className="flex flex-wrap items-center gap-2 py-2.5 md:flex-nowrap">
          <h1 className="flex shrink-0 items-center gap-1.5 text-xl font-black tracking-tight">
            <img src="/logo.svg" alt="" className="h-9 w-9" />
            <span className="hidden lg:inline">Akční</span>
            <span className="sr-only">{store.name}</span>
          </h1>
          <div role="group" aria-label="Obchod" className="flex h-9 shrink-0 items-center rounded-full bg-surface-2 p-0.5">
            {STORES.map((s) => (
              <button
                key={s.id}
                onClick={() => s.id !== store.id && onStore(s)}
                aria-pressed={s.id === store.id}
                className={`h-8 rounded-full px-3 text-sm font-bold transition active:scale-95 ${s.id === store.id ? 'bg-accent text-accent-ink shadow-card' : 'text-muted hover:text-ink'}`}
              >
                {s.name}
              </button>
            ))}
          </div>
          {store.address && (
            <button
              onClick={() => setAskAddress(true)}
              title="Místo doručení – podle něj má obchod akce a ceny"
              className="flex h-9 max-w-[11rem] shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3 text-sm font-semibold transition active:scale-95 max-md:max-w-[8rem]"
            >
              <span aria-hidden>📍</span>
              <span className="truncate">{deals?.region ?? address ?? 'Místo doručení'}</span>
              <span className="sr-only"> – změnit místo doručení</span>
            </button>
          )}
          <button
            onClick={toggleList}
            aria-pressed={listMode}
            className={`h-9 shrink-0 rounded-full px-3.5 text-sm font-semibold transition active:scale-95 ${listMode ? 'bg-accent text-accent-ink' : 'bg-surface-2 max-md:w-9 max-md:px-0'}`}
          >
            {listMode ? (
              '← Zpět na akce'
            ) : (
              <span className="flex items-center justify-center gap-1.5">
                <ListIcon className="h-5 w-5" />
                <span className="max-md:sr-only">Nákupní seznam</span>
              </span>
            )}
          </button>
          {!listMode && (
            <div className="relative h-9 min-w-[7rem] flex-1 md:max-w-72">
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="🔍 Hledat…"
                aria-label="Hledat druh nebo produkt"
                className={`h-full w-full rounded-full border pl-3.5 text-sm shadow-card transition placeholder:text-muted focus:outline-none ${
                  searching ? 'border-accent bg-accent-soft pr-9 ring-2 ring-accent/40' : 'border-line bg-surface pr-3.5'
                }`}
              />
              {searching && (
                <button
                  onClick={() => { setQuery(''); searchRef.current?.focus() }}
                  aria-label="Smazat hledání"
                  className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-accent text-xs font-bold text-accent-ink transition active:scale-90"
                >
                  ✕
                </button>
              )}
            </div>
          )}
          {!listMode && (
            <button
              role="switch"
              aria-checked={previewAll}
              onClick={togglePreviewAll}
              aria-label="Ve sbalených sekcích ukázat všechny druhy"
              title={previewAll ? 'Sbalené sekce ukazují všechny druhy' : 'Sbalené sekce ukazují jen jeden řádek'}
              className="group flex h-9 shrink-0 items-center gap-2 rounded-full bg-surface-2 pl-2 pr-3 text-sm font-semibold transition active:scale-95"
            >
              <span
                aria-hidden
                className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${previewAll ? 'bg-accent' : 'bg-muted/50'}`}
              >
                <span
                  className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-card transition-transform duration-200 ${previewAll ? 'translate-x-4' : ''}`}
                />
              </span>
              <span aria-hidden>Vše</span>
            </button>
          )}
          {cart.count > 0 && (
            <button onClick={() => setShowCart(true)} className="ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-sm font-bold text-accent-ink transition active:scale-95 md:order-last" aria-label="Otevřít košík">
              <CartIcon className="h-5 w-5" />
              <span key={cart.count} className="bump whitespace-nowrap">{cart.count} ks<span className="max-sm:hidden"> · {kc(cart.total)}</span></span>
            </button>
          )}
          <button onClick={() => load(true)} disabled={loading} className={`${btn} h-9 shrink-0 max-md:w-9 max-md:px-0 ${cart.count === 0 ? 'ml-auto' : ''}`} aria-label="Obnovit akce">
            <span className={loading ? 'spin inline-block' : 'inline-block'}>↻</span>
            <span className="max-md:sr-only"> {loading ? 'Načítám' : 'Obnovit'}</span>
          </button>
        </div>
        {chips && !listMode && <div className="mt-2 hidden lg:block">{chips}</div>}
      </header>
      {chips && !listMode && <div className="mb-4 lg:hidden">{chips}</div>}

      {error && <p className="rounded-2xl bg-sale/15 p-3 text-sale">Chyba: {error}</p>}
      {progress && (
        <p className="mb-3 flex items-center gap-2 text-sm text-warn">
          <span className="spin h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent" /> {progress}
        </p>
      )}
      {!deals && !error && <Skeleton />}
      {deals && listMode && (
        <ShoppingList
          store={store}
          groups={deals.groups}
          quantities={cart.quantities}
          addedId={addedId}
          onAdd={add}
          onRemove={remove}
          onAddAll={addAll}
        />
      )}
      {deals && !listMode && (
        <>
          <p className="mb-4 text-sm text-muted">
            <b className="text-ink">{deals.total}</b> produktů v akci ve <b className="text-ink">{groupCount}</b> druzích
            {deals.region && <> · nabídka pro <b className="text-ink">{deals.region}</b></>}
            {deals.fetchedAt && ` · stav z ${new Date(deals.fetchedAt).toLocaleString('cs-CZ')}`}
          </p>
          {sections.map((sec) => {
            // Při hledání jsou otevřené všechny sekce s výsledky (stav accordionu se nemění).
            const open = searching || !sec.name || openSection === sec.id
            return (
              <section key={sec.id} id={`cat-${sec.id}`} className="mb-5 scroll-mt-28 md:scroll-mt-40">
                {sec.name && (
                  <h2 className="mb-3 border-b border-line">
                    <button
                      onClick={() => toggle(sec.id)}
                      aria-expanded={open}
                      aria-controls={`cat-${sec.id}-body`}
                      disabled={searching}
                      className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-1 py-1 text-left transition-colors duration-150 hover:bg-header active:bg-header focus-visible:bg-header focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <span
                        aria-hidden
                        className={`grid h-7 w-7 place-items-center rounded-full bg-surface-2 text-[10px] text-muted transition duration-300 group-hover:bg-accent-soft group-hover:text-accent ${open ? 'rotate-90' : ''}`}
                      >
                        ▶
                      </span>
                      <span className="text-xl font-extrabold tracking-tight">{categoryIcon(sec.name) && <span aria-hidden className="mr-1.5">{categoryIcon(sec.name)}</span>}{sec.name}</span>
                      <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted">{sec.groups.length} druhů</span>
                    </button>
                  </h2>
                )}
                <Swap
                  open={open}
                  id={`cat-${sec.id}`}
                  preview={
                    sec.name && (
                      <Preview
                        groups={sec.groups}
                        all={previewAll}
                        onOpenSection={() => toggle(sec.id)}
                        onOpenGroup={(g, rect) => { setOrigin(rect); setOpen(g.id) }}
                      />
                    )
                  }
                >
                  <div className="grid grid-cols-2 gap-3.5 px-2 pb-5 pt-2 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))] sm:gap-4">
                    {cardsOf(sec.groups).map(({ g, tone, first }) => (
                      <GroupCard key={g.id} group={g} tone={tone} first={first} inCart={cart.quantities[topDeal(g).id] ?? 0} added={addedId === topDeal(g).id} onAdd={add} onRemove={remove} onOpen={(rect) => { setOrigin(rect); setOpen(g.id) }} />
                    ))}
                  </div>
                </Swap>
              </section>
            )
          })}
        </>
      )}

      <footer className="mt-10 text-center text-sm text-muted">
        <button onClick={() => toggleAbout(true)} className="underline-offset-2 hover:text-accent hover:underline">
          O aplikaci a kredity
        </button>
      </footer>

      {store.address && (needAddress || askAddress) && (
        <AddressModal
          store={store}
          current={knownAddress}
          onSave={saveAddress}
          onClose={address ? () => setAskAddress(false) : null}
          onLeave={address || !canLeave ? null : () => onStore(otherStore)}
          leaveLabel={`Zpět na ${otherStore.name}`}
        />
      )}
      {showCart && (
        <CartModal store={store} lines={cart.lines} total={cart.total} inDeals={inDeals} onQty={cart.setQty} onClear={() => { cart.clear(); setShowCart(false) }} onClose={() => setShowCart(false)} />
      )}
      {openGroup && (
        <Folder storeId={store.id} group={openGroup} query={query} origin={origin} quantities={cart.quantities} addedId={addedId} onAdd={add} onRemove={remove} onClose={closeFolder} />
      )}
    </div>
  )
}

function Skeleton() {
  return (
    <div aria-label="Načítám" className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="rounded-3xl bg-surface p-2.5 shadow-card">
          <div className="skeleton aspect-square rounded-2xl" />
          <div className="skeleton mt-3 h-3 w-1/3 rounded" />
          <div className="skeleton mt-2 h-5 w-4/5 rounded" />
          <div className="skeleton mt-3 h-5 w-1/2 rounded" />
        </div>
      ))}
    </div>
  )
}
