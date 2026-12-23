import { z } from 'zod'
import { cadDeviceProblemSchema, type CadDeviceProblem } from './wire'

const stored = z.array(cadDeviceProblemSchema)

export const writeProblems = (problems: readonly CadDeviceProblem[]): string | null =>
  problems.length > 0 ? JSON.stringify(problems) : null

export const readProblems = (column: string | null): CadDeviceProblem[] => (column === null ? [] : stored.parse(JSON.parse(column)))
