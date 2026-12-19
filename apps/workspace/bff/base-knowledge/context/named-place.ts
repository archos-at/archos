import { z } from 'zod'
import type { ContextSource } from './wire'

const territorySchema = z.object({
  names: z.record(z.string(), z.string()),
  choices: z.array(z.string()).default([]),
  aliases: z.record(z.string(), z.string()).default({}),
})

const sourceTerritorySchema = z.object({ lookup: z.object({ territory: territorySchema }) })

function folded(text: string): string {
  return text.trim().toLowerCase().replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function namedIn(text: string, source: ContextSource, found: Map<string, number>): void {
  const parsed = sourceTerritorySchema.safeParse(source.config)
  if (!parsed.success) return
  const { names, choices, aliases } = parsed.data.lookup.territory
  const territoryOf = new Map(Object.entries(names).map(([territoryId, name]) => [name, territoryId]))
  const mark = (choice: string, at: number) => {
    const territoryId = territoryOf.get(choice)
    if (territoryId && at >= 0) found.set(territoryId, Math.min(found.get(territoryId) ?? at, at))
  }
  for (const choice of choices) mark(choice, text.indexOf(folded(choice)))
  for (const [alias, choice] of Object.entries(aliases)) {
    const match = new RegExp(`(?<![a-z0-9])${escaped(folded(alias))}(?![a-z0-9])`).exec(text)
    if (match) mark(choice, match.index)
  }
}

export function territoriesNamedIn(question: string, sources: readonly ContextSource[]): string[] {
  const text = folded(question)
  const found = new Map<string, number>()
  if (text) for (const source of sources) namedIn(text, source, found)
  return [...found].sort((a, b) => a[1] - b[1]).map(([territoryId]) => territoryId)
}
