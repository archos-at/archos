import { factForm } from '@/lib/project-intake/fact-names'
import type { BimModelSummary } from './types'

export type BimSuggestionConfidence = 'low' | 'medium' | 'high'

export interface BimProfileSuggestion {
  name: string
  key: string
  value: string | number | string[]
  confidence: BimSuggestionConfidence
  evidence: string
}

const USE_MARKERS: Array<{ use: string; markers: string[] }> = [
  { use: 'residential', markers: ['wohn', 'schlafzimmer', 'kinderzimmer', 'küche', 'kueche', 'bad', 'wc '] },
  { use: 'office', markers: ['büro', 'buero', 'besprechung', 'office'] },
  { use: 'lodging', markers: ['hotel', 'gästezimmer', 'gaestezimmer', 'zimmer '] },
  { use: 'assembly', markers: ['saal', 'versammlung', 'foyer', 'aula'] },
  { use: 'healthcare', markers: ['patienten', 'behandlung', 'ordination', 'station'] },
  { use: 'production', markers: ['produktion', 'werkstatt', 'fertigung', 'lagerhalle'] },
]

const NON_USE_MARKERS = ['flur', 'gang', 'treppe', 'stiege', 'technik', 'schacht', 'keller', 'garage', 'abstellraum', 'archiv']

const ROOMS_FOR_A_USE = 2

const suggestion = (name: string, fields: Omit<BimProfileSuggestion, 'name' | 'key'>): BimProfileSuggestion => ({
  name,
  key: factForm(name),
  ...fields,
})

function usesOf(spaceNames: readonly string[]): Array<{ use: string; rooms: number }> {
  const tally = new Map<string, number>()
  for (const raw of spaceNames) {
    const name = raw.toLowerCase()
    if (NON_USE_MARKERS.some((marker) => name.includes(marker))) continue
    for (const { use, markers } of USE_MARKERS) {
      if (markers.some((marker) => name.includes(marker))) {
        tally.set(use, (tally.get(use) ?? 0) + 1)
        break
      }
    }
  }
  return [...tally.entries()]
    .filter(([, rooms]) => rooms >= ROOMS_FOR_A_USE)
    .sort(([, a], [, b]) => b - a)
    .map(([use, rooms]) => ({ use, rooms }))
}

export interface BimProfileInput {
  summary: BimModelSummary
  spaceNames: readonly string[]
}

export function deriveProfileSuggestions(input: BimProfileInput): BimProfileSuggestion[] {
  const { summary, spaceNames } = input
  const suggestions: BimProfileSuggestion[] = []

  const placed = summary.storeys.filter((storey) => storey.elevation !== null)
  if (placed.length > 0) {
    const above = placed.filter((storey) => (storey.elevation ?? 0) >= 0)
    const below = placed.filter((storey) => (storey.elevation ?? 0) < 0)

    suggestions.push(
      suggestion('storeys_above_ground', {
        value: above.length,
        confidence: placed.length === summary.storeys.length ? 'high' : 'medium',
        evidence: `${above.length} Geschoße mit Höhenlage ≥ 0 im Modell: ${above
          .map((storey) => storey.name ?? '—')
          .join(', ')}`,
      })
    )

    if (below.length > 0) {
      suggestions.push(
        suggestion('storeys_below_ground', {
          value: below.length,
          confidence: placed.length === summary.storeys.length ? 'high' : 'medium',
          evidence: `${below.length} Geschoße mit negativer Höhenlage: ${below
            .map((storey) => `${storey.name ?? '—'} (${storey.elevation} m)`)
            .join(', ')}`,
        })
      )
    }

    const occupied = placed.filter((storey) => storey.elementCount > 0)
    const highest = occupied.reduce<number | null>(
      (max, storey) => (max === null || (storey.elevation ?? 0) > max ? (storey.elevation ?? 0) : max),
      null
    )
    if (highest !== null) {
      suggestions.push(
        suggestion('escape_level_m', {
          value: Math.round(highest * 100) / 100,
          confidence: 'medium',
          evidence: `Oberstes belegtes Geschoß liegt bei ${highest} m (${
            occupied.find((storey) => storey.elevation === highest)?.name ?? '—'
          }), gemessen vom Nullpunkt des Modells, nicht vom Gelände`,
        })
      )
    }
  }

  const uses = usesOf(spaceNames)
  if (uses.length > 0) {
    const rooms = uses.reduce((sum, entry) => sum + entry.rooms, 0)
    suggestions.push(
      suggestion('uses', {
        value: uses.map((entry) => entry.use),
        confidence: rooms >= 5 ? 'medium' : 'low',
        evidence: `Räume im Modell tragen Namen dieser Nutzungen: ${uses.map((entry) => `${entry.use} ${entry.rooms}`).join(', ')}`,
      })
    )
  }

  return suggestions
}

export function renderProfileSuggestions(suggestions: readonly BimProfileSuggestion[]): string {
  if (suggestions.length === 0) {
    return 'Aus dem Modell lassen sich keine Projektangaben ableiten.'
  }
  return suggestions
    .map(
      (suggestion) =>
        `${suggestion.key} = ${JSON.stringify(suggestion.value)} (${suggestion.confidence}) — ${suggestion.evidence}`
    )
    .join('\n')
}
