import { Hono } from 'hono'
import { buildPart, getDeals, topCategories } from './deals.js'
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

app.get('/stores', (c) => c.json(Object.values(providers).map((p) => ({ id: p.id, name: p.name }))))

const provider = (id: string) => {
  const p = providers[id]
  if (!p) throw Object.assign(new Error('Neznámý obchod'), { status: 404 })
  return p
}

// Akce jsou na webech obchodů veřejné. Stahují se po hlavních kategoriích (limit funkce ~10 s).
app.get('/:provider/deals', async (c) => c.json(await getDeals(provider(c.req.param('provider')), c.req.query('refresh') === '1')))
app.post('/:provider/deals/part/:id', async (c) => {
  const p = provider(c.req.param('provider'))
  const id = Number(c.req.param('id'))
  const top = (await topCategories(p)).find((t) => t.id === id)
  if (!top) return c.json({ error: 'Neznámá kategorie' }, 404)
  const part = await buildPart(p, top)
  return c.json({ topId: id, groups: part.groups.length })
})
