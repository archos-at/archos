/** The changes to the log as an agent calls them, for whoever draws or words one before a person agrees to it. */
export const DECISION_OPERATIONS = {
  record: 'project-decision-record',
  correct: 'project-decision-correct',
  decide: 'project-decision-decide',
  replaces: 'project-decision-replaces-set',
  answer: 'project-decision-answer',
  attach: 'project-decision-attachments-set',
} as const
export const MOVE_FOLDER_OPERATION = 'project-decision-folder-rename'
export type DecisionOperation = (typeof DECISION_OPERATIONS)[keyof typeof DECISION_OPERATIONS]

const NAMES: ReadonlySet<string> = new Set(Object.values(DECISION_OPERATIONS))
export const isDecisionOperation = (operation: string): operation is DecisionOperation => NAMES.has(operation)

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined)
const idsIn = (list: unknown): string[] => (Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [])
const answered = (answers: unknown): unknown[] =>
  Array.isArray(answers) ? answers.flatMap((answer) => [field(answer, 'decisionId'), field(answer, 'replacedBy'), ...idsIn(field(answer, 'replaces')), ...idsIn(field(answer, 'beside'))]) : []

/** Every stored decision a change speaks about: the one it is for, those it answers, those it replaces and those that hold beside it. */
export function decisionIdsIn(input: { params?: unknown; body?: unknown }): string[] {
  const own = field(input.params, 'decisionId')
  return [...new Set([...(typeof own === 'string' ? [own] : []), ...idsIn(answered(field(input.body, 'answers'))), ...idsIn(field(input.body, 'replaces')), ...idsIn(field(input.body, 'beside'))])]
}
