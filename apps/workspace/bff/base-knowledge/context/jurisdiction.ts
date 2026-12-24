import 'server-only'
import { z } from 'zod'
import { countryOf } from '../chain/territory-chain'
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

export interface ReleasedJurisdiction extends Jurisdiction {
  aliases: readonly string[]
}

export type JurisdictionResolution =
  | { ok: true; jurisdiction: Jurisdiction }
  | { ok: false; reason: 'unknown' | 'ambiguous' | 'unavailable'; candidates: Jurisdiction[]; message: string }

const LISTED = 16

export const RELEASED_BY =
  'The platform operator releases a country’s building law to an office; nobody in the office can, its administrators neither.'

export const NOTHING_RELEASED = `No country’s building law is released for this office, so no \`jurisdiction\` can be read. ${RELEASED_BY}`

export function releasedCountries(released: readonly Jurisdiction[], entitled: readonly string[]): string[] {
  const named = new Set(released.flatMap((item) => countryOf(item.territoryId) ?? []))
  return [...new Set(entitled)].filter((country) => named.has(country)).sort()
}

export function listedJurisdictions(items: readonly Jurisdiction[]): string {
  return `${items.slice(0, LISTED).map((item) => item.name).join(', ')}${items.length > LISTED ? ', …' : ''}`
}

function fold(value: string): string {
  const lowered = value.trim().toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
  return lowered.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\s-]+/g, '')
}

function spellings(released: readonly ReleasedJurisdiction[], context: KnowledgeContext): Map<string, Set<string>> {
  const byId = new Map(released.map((item) => [item.territoryId, new Set([item.territoryId, item.name, ...item.aliases].map(fold))]))
  const byName = new Map(released.map((item) => [fold(item.name), item.territoryId]))
  for (const source of context.sources ?? []) {
    const parsed = sourceSchema.safeParse(source.config)
    const territory = parsed.success ? parsed.data.lookup?.territory : undefined
    if (!territory) continue
    for (const [territoryId, name] of Object.entries(territory.names)) byId.get(territoryId)?.add(fold(name))
    for (const [alias, choice] of Object.entries(territory.aliases)) {
      const territoryId = byId.has(choice) ? choice : byName.get(fold(choice))
      if (territoryId && fold(alias)) byId.get(territoryId)?.add(fold(alias))
    }
  }
  return byId
}

export function resolveJurisdiction(released: readonly ReleasedJurisdiction[], context: KnowledgeContext, token: string): JurisdictionResolution {
  const available: Jurisdiction[] = released.map(({ territoryId, name }) => ({ territoryId, name }))
  if (available.length === 0) {
    return {
      ok: false,
      reason: 'unavailable',
      candidates: [],
      message: NOTHING_RELEASED,
    }
  }
  const wanted = fold(token)
  const known = spellings(released, context)
  const candidates = available.filter((item) => known.get(item.territoryId)?.has(wanted))
  if (candidates.length === 1) return { ok: true, jurisdiction: candidates[0]! }
  const listed = (items: readonly Jurisdiction[]) => items.map((item) => item.name).join(', ')
  if (candidates.length > 1) {
    return {
      ok: false,
      reason: 'ambiguous',
      candidates,
      message: `jurisdiction '${token}' matches more than one territory: ${listed(candidates)}. Pass the full name or territory id.`,
    }
  }
  return {
    ok: false,
    reason: 'unknown',
    candidates: available.slice(0, LISTED),
    message: `jurisdiction '${token}' is not a released territory. Valid: ${listedJurisdictions(available)}.`,
  }
}
