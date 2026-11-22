import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Port API (server/dev.ts) – stejná proměnná, ať jde pustit druhá instance vedle běžící.
const api = `http://127.0.0.1:${process.env.API_PORT ?? 3001}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': api } },
  preview: { allowedHosts: ['akcni-rohlik'], proxy: { '/api': api } },
})
