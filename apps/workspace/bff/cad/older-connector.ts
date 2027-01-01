import { isRecord } from '@/lib/agent-api/json-record'
import { ApiError, UnprocessableError } from '@/lib/api/errors'
import type { ReadRows } from './matches'

/** The properties whose `ne` an older connector compared only on elements that have a value. */
function comparedOnlyWithValue(asked: Record<string, unknown>, found: Record<string, unknown>): string[] {
  if (found.neIncludesEmpty === true) return []
  const where = Array.isArray(asked.where) ? asked.where.filter(isRecord) : []
  const wantsAValue = new Set(where.filter(({ operator }) => operator === 'notEmpty').map(({ property }) => property))
  return where.flatMap(({ operator, property }) => (operator === 'ne' && !wantsAValue.has(property) ? [String(property)] : []))
}

export const missedLine = (properties: readonly string[]): string => {
  const named = properties.map((one) => `"${one}"`).join(', ')
  return `INCOMPLETE: \`ne\` on ${named} left out the elements without a value, because the Archicad connection on this computer is an older version. \`empty\` on the same property finds them.`
}

export interface ElementSearch {
  readRows: ReadRows
  /** What to add to the answer the searches were for. */
  missed: () => { missedWithoutValue?: string[] }
  /** A refusal such as "no element matches", with what the search could not see. */
  explained: (error: unknown) => unknown
}

export function elementSearch(ask: ReadRows): ElementSearch {
  const properties = new Set<string>()
  return {
    readRows: async (asked) => {
      const answer = await ask(asked)
      for (const property of comparedOnlyWithValue(asked, answer)) properties.add(property)
      const { neIncludesEmpty: _, ...found } = answer
      return found
    },
    explained: (error) =>
      properties.size > 0 && error instanceof ApiError && error.status === 422
        ? new UnprocessableError(`${error.message} ${missedLine([...properties])}`, error.details)
        : error,
    missed: () => (properties.size > 0 ? { missedWithoutValue: [...properties] } : {}),
  }
}
