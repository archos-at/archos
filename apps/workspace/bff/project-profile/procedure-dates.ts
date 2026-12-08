import { PROFILE_PROCEDURE_IDS } from '@/lib/base-knowledge/time/profile-procedure'
import { FOUND_IN } from './intake-options'
import type { ProjectIntakeQuestion } from './intake-types'

export const PROCEDURE_DATE_KEYS = ['filed_on', 'decided_on', 'works_started_on'] as const
export type ProcedureDateKey = (typeof PROCEDURE_DATE_KEYS)[number]

export const PROCEDURE_DATE_WORDS: Readonly<Record<ProcedureDateKey, string | null>> = {
  filed_on: null,
  decided_on: 'pending',
  works_started_on: 'not_started',
}

const DATE_FORMAT = 'Ein Kalendertag als JJJJ-MM-TT.'

export const PROCEDURE_DATE_QUESTIONS: readonly ProjectIntakeQuestion[] = [
  {
    id: 'P_filed_on',
    label: 'Eingereicht am',
    type: 'text',
    why: `Der Tag der Einreichung ist der Stichtag: es gilt das Recht, das an diesem Tag in Kraft war. ${DATE_FORMAT}`,
    writesTo: '/facts/filed_on/value',
    foundIn: [FOUND_IN.permit, FOUND_IN.titleBlock],
  },
  {
    id: 'P_decided_on',
    label: 'Bescheid vom',
    type: 'text',
    why: `Das Datum des Baubescheids. „pending“, solange die Behörde nicht entschieden hat. ${DATE_FORMAT}`,
    writesTo: '/facts/decided_on/value',
    foundIn: [FOUND_IN.permit],
  },
  {
    id: 'P_works_started_on',
    label: 'Baubeginn',
    type: 'text',
    why: `Der Tag, an dem die Bauarbeiten begonnen haben. „not_started“, solange nicht gebaut wird. ${DATE_FORMAT}`,
    writesTo: '/facts/works_started_on/value',
    foundIn: [FOUND_IN.permit],
  },
]

export const PROCEDURE_IDS: readonly string[] = PROFILE_PROCEDURE_IDS

export const procedureDateKey = (key: ProcedureDateKey, procedureId: string = PROFILE_PROCEDURE_IDS[0]): string => `${key}@${procedureId}`

const isProcedureDateBase = (base: string): base is ProcedureDateKey => (PROCEDURE_DATE_KEYS as readonly string[]).includes(base)

export function procedureDateOf(key: string): ProcedureDateKey | null {
  const [base, procedureId, ...rest] = key.split('@')
  if (rest.length > 0 || !procedureId || !PROCEDURE_IDS.includes(procedureId)) return null
  return isProcedureDateBase(base) ? base : null
}

export const procedureDateQuestion = (base: ProcedureDateKey): ProjectIntakeQuestion =>
  PROCEDURE_DATE_QUESTIONS.find((question) => question.writesTo === `/facts/${base}/value`) as ProjectIntakeQuestion

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DAY.test(value)) return false
  const day = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value
}

export function isProcedureDateValue(base: ProcedureDateKey, value: unknown): boolean {
  return isCalendarDay(value) || (PROCEDURE_DATE_WORDS[base] !== null && value === PROCEDURE_DATE_WORDS[base])
}
