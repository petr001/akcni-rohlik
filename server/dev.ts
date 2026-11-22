import 'dotenv/config'
import { serve } from '@hono/node-server'
import { app } from './app.js'

// API_PORT, ne PORT: PORT nastavují spouštěče dev serverů pro Vite a API by pak obsadilo jeho port (Vite proxuje na :3001).
const port = Number(process.env.API_PORT ?? 3001)
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => console.log(`API na http://127.0.0.1:${port}`))
