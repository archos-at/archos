import { z } from 'zod'
import { cadDeviceProblemSchema, type CadDeviceProblem } from './wire'

const stored = z.array(cadDeviceProblemSchema)

/** The reasons share the text column that held only the messages before. */
export const writeProblems = (problems: readonly CadDeviceProblem[]): string | null =>
  problems.length > 0 ? JSON.stringify(problems) : null

export function readProblems(column: string | null): CadDeviceProblem[] {
  if (column === null) return []
  try {
    const parsed = stored.safeParse(JSON.parse(column))
    if (parsed.success) return parsed.data
  } catch {
    // An earlier release wrote plain messages.
  }
  return [{ reason: 'unknown', message: column.slice(0, 1000) }]
}
