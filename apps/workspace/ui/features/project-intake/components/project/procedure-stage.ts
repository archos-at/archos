import type { IntakeDecision, ProcedureDateView, ProcedureView } from '@/lib/project-intake/types'

export const PROCEDURE_STAGES = ['planning', 'filed', 'approved', 'closed'] as const
export type ProcedureStage = (typeof PROCEDURE_STAGES)[number]

export type StageDate = 'projectStart' | 'projectEnd' | 'filedOn' | 'decidedOn'

export const STAGE_DATES: Readonly<Record<ProcedureStage, readonly StageDate[]>> = {
  planning: ['projectStart'],
  filed: ['filedOn'],
  approved: ['filedOn', 'decidedOn'],
  closed: ['projectStart', 'projectEnd'],
}

const PENDING = 'pending'

const stated = (date: ProcedureDateView): boolean => date.state === 'confirmed' || date.state === 'unknown'
const isPending = (date: ProcedureDateView): boolean => date.state === 'confirmed' && date.value === PENDING

export function stageOf(procedure: ProcedureView | undefined, closed: boolean): ProcedureStage {
  if (closed) return 'closed'
  if (!procedure) return 'planning'
  const { filedOn, decidedOn } = procedure
  if (stated(decidedOn) && !isPending(decidedOn)) return 'approved'
  if (stated(filedOn) || isPending(decidedOn)) return 'filed'
  return 'planning'
}

const clear = (date: ProcedureDateView): IntakeDecision[] => (stated(date) ? [{ key: date.key, action: 'clear' }] : [])

const hasDay = (date: ProcedureDateView): boolean => date.state === 'confirmed' && !isPending(date)

export function stageDecisions(procedure: ProcedureView | undefined, to: ProcedureStage): IntakeDecision[] {
  if (!procedure) return []
  const { filedOn, decidedOn } = procedure
  switch (to) {
    case 'planning':
      return [...clear(filedOn), ...clear(decidedOn)]
    case 'filed':
      return isPending(decidedOn) ? [] : [...clear(decidedOn), { key: decidedOn.key, action: 'answer', value: PENDING }]
    case 'approved':
      return hasDay(decidedOn) || decidedOn.state === 'unknown' ? [] : [...clear(decidedOn), { key: decidedOn.key, action: 'unknown' }]
    case 'closed':
      return []
  }
}

export function dateDecisions(date: ProcedureDateView, answer: string | 'unknown'): IntakeDecision[] {
  if (answer !== 'unknown') return [...(date.state === 'unknown' ? clear(date) : []), { key: date.key, action: 'answer', value: answer }]
  if (date.state === 'unknown') return []
  return [...clear(date), { key: date.key, action: 'unknown' }]
}

export const shownDay = (date: ProcedureDateView): string | null =>
  date.value && /^\d{4}-\d{2}-\d{2}$/.test(date.value) ? date.value : null
