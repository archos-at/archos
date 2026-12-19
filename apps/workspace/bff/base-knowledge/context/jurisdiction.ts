import 'server-only'
import { z } from 'zod'
import type { KnowledgeContext } from './wire'

const territorySchema = z.object({
  names: z.record(z.string(), z.string()),
  choices: z.array(z.string()).default([]),
  aliases: z.record(z.string(), z.string()).default({}),
})

const sourceSchema = z.object({
  lookup: z.object({ territory: territorySchema.optional() }).optional(),
})

export interface Jurisdiction {
  territoryId: string
  name: string
}

export type JurisdictionResolution =
  | { ok: true; jurisdiction: Jurisdiction }
  | { ok: false; reason: 'unknown' | 'ambiguous' | 'unavailable'; candidates: Jurisdiction[]; message: string }

function fold(value: string): string {
  const lowered = value.trim().toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
  return lowered.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\s-]+/g, '')
}

function territories(context: KnowledgeContext): Jurisdiction[] {
  const found = new Map<string, Jurisdiction>()
  for (const source of context.sources ?? []) {
    const parsed = sourceSchema.safeParse(source.config)
    const territory = parsed.success ? parsed.data.lookup?.territory : undefined
    if (!territory) continue
    const byName = new Map(Object.entries(territory.names).map(([id, name]) => [fold(name), id]))
    for (const [territoryId, name] of Object.entries(territory.names)) found.set(territoryId, { territoryId, name })
    for (const choice of territory.choices) {
      const territoryId = byName.get(fold(choice))
      if (territoryId && !found.has(territoryId)) found.set(territoryId, { territoryId, name: choice })
    }
    for (const [alias, choice] of Object.entries(territory.aliases)) {
      if (!fold(alias)) continue
      const territoryId = byName.get(fold(choice)) ?? (found.has(choice) ? choice : undefined)
      if (territoryId && !found.has(territoryId)) found.set(territoryId, { territoryId, name: choice })
    }
  }
  return [...found.values()]
}

export function resolveJurisdiction(context: KnowledgeContext, token: string): JurisdictionResolution {
  const wanted = fold(token)
  const available = territories(context)
  if (available.length === 0) {
    return {
      ok: false,
      reason: 'unavailable',
      candidates: [],
      message: 'The binding data carries no jurisdiction records, so an explicit jurisdiction cannot be resolved.',
    }
  }
  const matching = new Set<string>()
  for (const source of context.sources ?? []) {
    const parsed = sourceSchema.safeParse(source.config)
    const territory = parsed.success ? parsed.data.lookup?.territory : undefined
    if (!territory) continue
    const byName = new Map(Object.entries(territory.names).map(([id, name]) => [fold(name), id]))
    for (const [territoryId, name] of Object.entries(territory.names)) {
      if (fold(territoryId) === wanted || fold(name) === wanted) matching.add(territoryId)
    }
    for (const [alias, choice] of Object.entries(territory.aliases)) {
      if (fold(alias) !== wanted) continue
      const territoryId = byName.get(fold(choice)) ?? (territory.names[choice] ? choice : undefined)
      if (territoryId) matching.add(territoryId)
    }
    for (const choice of territory.choices) {
      if (fold(choice) !== wanted) continue
      const territoryId = byName.get(fold(choice))
      if (territoryId) matching.add(territoryId)
    }
  }
  const candidates = available.filter((item) => matching.has(item.territoryId))
  if (candidates.length === 1) return { ok: true, jurisdiction: candidates[0]! }
  const listed = (items: readonly Jurisdiction[]) => items.map((item) => item.name).join(', ')
  if (candidates.length > 1) {
    return {
      ok: false,
      reason: 'ambiguous',
      candidates,
      message: `jurisdiction '${token}' matches more than one Land: ${listed(candidates)}. Pass the full name or territory id.`,
    }
  }
  return {
    ok: false,
    reason: 'unknown',
    candidates: available.slice(0, 16),
    message: `jurisdiction '${token}' is not a Land in the binding data. Valid: ${listed(available.slice(0, 16))}${available.length > 16 ? ', …' : ''}.`,
  }
}
