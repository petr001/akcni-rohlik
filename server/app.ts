import { Hono } from 'hono'
import { buildPart, getDeals, scope, topCategories } from './deals.js'
import { MAX_PATHS, realDiscounts } from './hlidac.js'
import { providers } from './providers/index.js'

/**
 * Jediná Hono app: lokálně ji servíruje server/dev.ts, na Vercelu api/index.ts.
 * Žádný sdílený stav v paměti. Košík je jen v prohlížeči; do obchodu ho vloží bookmarklet přímo na jeho webu.
 * Obchody (konektory) jsou v server/providers/, v URL podle id (/api/rohlik/…, /api/kosik/…).
 */
export const app = new Hono().basePath('/api')

// Místo pro pozdější ochranu appky: nastav APP_PASSWORD (HTTP Basic, libovolné uživatelské jméno)
// nebo použij Vercel Authentication. Bez APP_PASSWORD je appka otevřená (jen localhost).
app.use('*', async (c, next) => {
  const pw = process.env.APP_PASSWORD
  if (!pw) return next()
  const auth = c.req.header('authorization') ?? ''
  const given = auth.startsWith('Basic ') ? atob(auth.slice(6)).split(':').slice(1).join(':') : ''
  if (given !== pw) return c.json({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Basic realm="Akcni Rohlik"' })
  return next()
})

app.onError((e, c) => c.json({ error: e.message }, ((e as any).status ?? 502) as 502))

app.get('/stores', (c) => c.json(Object.values(providers).map((p) => ({ id: p.id, name: p.name, address: !!p.address }))))

const provider = (id: string) => {
  const p = providers[id]
  if (!p) throw Object.assign(new Error('Neznámý obchod'), { status: 404 })
  return p
}

// Místo doručení (obchody, kde nabídka závisí na adrese – Košík): našeptávač a ověření adresy.
app.get('/:provider/address/suggest', async (c) => {
  const p = provider(c.req.param('provider'))
  return c.json(p.address ? await p.address.suggest(c.req.query('q') ?? '') : [])
})
app.get('/:provider/address/check', async (c) => {
  const s = await scope(provider(c.req.param('provider')), c.req.query('address'))
  return c.json({ region: s.region?.label ?? null })
})

// Akce jsou na webech obchodů veřejné. Stahují se po hlavních kategoriích (limit funkce ~10 s).
// U obchodů s nabídkou podle místa doručení se posílá ?address= (město nebo PSČ).
app.get('/:provider/deals', async (c) => {
  const s = await scope(provider(c.req.param('provider')), c.req.query('address'))
  return c.json(await getDeals(s, c.req.query('refresh') === '1'))
})
// Reálné slevy z Hlídače shopů pro produkty z otevřené složky: { paths: ["/123", …] }.
app.post('/:provider/real-discounts', async (c) => {
  const p = provider(c.req.param('provider'))
  const paths = (await c.req.json().catch(() => null))?.paths
  if (!Array.isArray(paths) || paths.length > MAX_PATHS) return c.json({ error: 'Neplatný seznam produktů' }, 400)
  return c.json(await realDiscounts(p, paths.filter((x) => typeof x === 'string' && /^\/[\w-]{1,200}$/.test(x))))
})
app.post('/:provider/deals/part/:id', async (c) => {
  const s = await scope(provider(c.req.param('provider')), c.req.query('address'))
  const id = Number(c.req.param('id'))
  const top = (await topCategories(s)).find((t) => t.id === id)
  if (!top) return c.json({ error: 'Neznámá kategorie' }, 404)
  const part = await buildPart(s, top)
  return c.json({ topId: id, groups: part.groups.length })
})
