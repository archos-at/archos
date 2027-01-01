import type { CreateJobInput, UpdateJobInput } from '@/adapters/api/jobs-client'

const WHEN = ['scheduleCron', 'scheduleTimezone', 'dueAt'] as const satisfies readonly (keyof CreateJobInput)[]

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Only what the person changed, so that saving keeps what somebody else changed meanwhile. The three fields that say when belong together. */
export function changedAnswers(before: CreateJobInput, after: CreateJobInput): UpdateJobInput {
  const keys = Object.keys(after) as (keyof CreateJobInput)[]
  const changed = new Set(keys.filter((key) => !same(before[key], after[key])))
  if (WHEN.some((key) => changed.has(key))) WHEN.forEach((key) => changed.add(key))
  return Object.fromEntries(keys.filter((key) => changed.has(key)).map((key) => [key, after[key]]))
}
