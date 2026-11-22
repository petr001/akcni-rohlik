import type { Provider } from './types.js'
import { rohlik } from './rohlik/index.js'
import { kosik } from './kosik/index.js'

/**
 * Registr konektorů. Nový obchod = složka v server/providers/<id>/ s objektem typu Provider, přidaný sem,
 * a záznam v src/stores.ts (název, adresa, přenos košíku bookmarkletem).
 */
export const providers: Record<string, Provider> = Object.fromEntries([rohlik, kosik].map((p) => [p.id, p]))
