// Společný HTTP klient pro neoficiální API webů obchodů: cookies, omezení souběhu, opakování při 429/výpadku.
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

export interface SessionOptions {
  /** Kořen webu, např. https://www.rohlik.cz */
  base: string
  /** Popisek do chybových hlášek (Rohlik, Kosik…). */
  label: string
  /** Vytáhne čitelnou chybovou hlášku z těla odpovědi (JSON), pokud ji API posílá. */
  errorMessage?: (body: any) => string | undefined
  /** Max souběžných požadavků (default 4). */
  concurrency?: number
}

export class Session {
  private opts: SessionOptions
  private cookies = new Map<string, string>()
  private active = 0
  private waiting: (() => void)[] = []

  constructor(opts: SessionOptions) {
    this.opts = opts
  }

  /** Omezení souběhu + opakování při 429/5xx/výpadku spojení. */
  async req<T = any>(path: string, init: RequestInit = {}): Promise<T> {
    while (this.active >= (this.opts.concurrency ?? 4)) await new Promise<void>((r) => this.waiting.push(r))
    this.active++
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.once<T>(path, init)
        } catch (e: any) {
          const retry = attempt < 4 && (e.status === 429 || e.status >= 500 || e.status === undefined)
          if (!retry) throw e
          await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
        }
      }
    } finally {
      this.active--
      this.waiting.shift()?.()
    }
  }

  private async once<T>(path: string, init: RequestInit): Promise<T> {
    const { base, label, errorMessage } = this.opts
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    const res = await fetch(base + path, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': UA,
        Origin: base,
        Referer: base + '/',
        ...(cookie && { Cookie: cookie }),
        ...(init.headers as Record<string, string>),
      },
    })
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';')
      const i = kv.indexOf('=')
      this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1))
    }
    const text = await res.text()
    if (!res.ok) {
      let msg: string | undefined
      try { msg = errorMessage?.(JSON.parse(text)) } catch {}
      throw Object.assign(new Error(msg || `${label} ${res.status} ${path}`), { status: res.status, upstream: label })
    }
    return (text ? JSON.parse(text) : {}) as T
  }
}

export async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  const q = [...items]
  await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = q.shift()) !== undefined; ) await fn(x) }))
}
