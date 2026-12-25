// Společné rozhraní konektorů obchodů. Každý obchod (Rohlík, Košík…) převede své akce na tyhle typy,
// zbytek appky (cache, skládání, frontend) je na obchodu nezávislý.

export interface Product {
  id: number // id produktu v daném obchodě (unikátní jen v rámci obchodu)
  path: string // cesta produktu na webu obchodu (/123, /p123-nazev) – podle ní ho hledá Hlídač shopů
  name: string
  brand: string | null
  image: string
  amount: string
  unit: string
  salePrice: number
  originalPrice: number
  discount: number // 0..1
  unitPrice: number
  validTill: string | null
  badge: string | null
  maxAmount: number
}

export interface Group {
  id: number
  name: string
  parent: string // název podskupiny (nadřazená kategorie obchodu), '' = bez mezititulku
  subId: number // id podskupiny – karty se stejným subId jsou u sebe
  order: number // pořadí „v regálu“ (pořadí uzlů ve stromu kategorií obchodu) v rámci hlavní kategorie
  products: Product[] // seřazené logicky (název bez gramáže, jednotková cena), ne podle slevy
  topId: number // hlavní kategorie obchodu
  topName: string
  topOrder: number // pořadí hlavní kategorie v obchodě
}

export type PartGroup = Omit<Group, 'topId' | 'topName' | 'topOrder'>

/** Hlavní kategorie obchodu – jednotka stahování (jeden krátký požadavek kvůli limitu funkce ~10 s). */
export interface Top {
  id: number
  name: string
  /** Libovolná data konektoru potřebná ke stažení (např. slug URL). */
  ref?: string
}

/** Výsledek stažení jedné hlavní kategorie (bez metadat cache). `order` a řazení produktů doplní jádro. */
export interface FetchedPart {
  topName: string
  groups: Omit<PartGroup, 'order'>[] // v pořadí „v regálu“
}

/** Region nabídky (místo doručení) – u obchodů, kde akce a ceny závisí na adrese (Košík). */
export interface Region {
  key: string // stabilní identifikace nabídky (např. cenová zóna + sklad) – klíč cache, sdílí ji různé zápisy téhož místa
  label: string // čitelný název oblasti od obchodu (např. „Brno“)
}

export interface Provider {
  id: string // používá se v URL (/api/:id/…) a v klíčích cache
  name: string
  site: string // kořen webu obchodu bez lomítka na konci
  /**
   * Obchod s nabídkou podle místa doručení: appka se zeptá na adresu (město nebo PSČ) a předává ji jako `address`.
   * Bez tohohle je nabídka všude stejná a `address` je undefined.
   */
  address?: {
    /** Našeptávač míst (stejný jako na webu obchodu). */
    suggest(q: string): Promise<string[]>
    /** Ověří adresu a vrátí region; nedoručitelná/neplatná adresa → chyba s čitelnou hláškou a status 400. */
    resolve(address: string): Promise<Region>
  }
  /** Hlavní kategorie s akcemi v pořadí obchodu. Jádro je cachuje 24 h. */
  tops(address?: string): Promise<Top[]>
  /** Stáhne akce jedné hlavní kategorie a rozdělí je do druhů. Musí se vejít do ~8 s. */
  fetchPart(top: Top, address?: string): Promise<FetchedPart>
}
