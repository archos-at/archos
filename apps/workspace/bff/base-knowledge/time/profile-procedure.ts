import { z } from 'zod'
import { procedureSchema, type Procedure } from '@/lib/base-knowledge/wire/time'
import { factKey, type ProfileFacts } from '@/lib/project-intake/fact-names'

const calendarDay = z.iso.date()
const isDay = (value: unknown): value is string => calendarDay.safeParse(value).success

function read(facts: ProfileFacts, name: string, procedureId: string): unknown {
  return facts[factKey(name, { procedure: procedureId })]?.value ?? null
}

function dateOr<T extends string>(value: unknown, word: T): string | T | null {
  if (value === word) return word
  return isDay(value) ? value : null
}

export function procedureFromProfile(facts: ProfileFacts, procedureId: string): Procedure {
  const filedOn = read(facts, 'filed_on', procedureId)
  return procedureSchema.parse({
    filedOn: isDay(filedOn) ? filedOn : null,
    decidedOn: dateOr(read(facts, 'decided_on', procedureId), 'pending'),
    worksStartedOn: dateOr(read(facts, 'works_started_on', procedureId), 'not_started'),
  })
}

export function profileHasProcedure(facts: ProfileFacts, procedureId: string): boolean {
  const asked = (PROFILE_PROCEDURE_IDS as readonly string[]).includes(procedureId)
  return asked && Object.keys(facts).some((key) => key.endsWith(`@${procedureId}`))
}

export const PROFILE_PROCEDURE_IDS = ['p1'] as const

export function referenceDayOfProfile(facts: ProfileFacts, today: string): string | null {
  for (const id of PROFILE_PROCEDURE_IDS) {
    if (!profileHasProcedure(facts, id)) continue
    const { filedOn } = procedureFromProfile(facts, id)
    if (filedOn && filedOn <= today) return filedOn
  }
  return null
}
