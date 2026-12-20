import { z } from 'zod'
import { decisionTableSchema } from './ruleset'

const isoDate = z.iso.date()

export const PROCEDURE_EVENTS = ['filed_on', 'decided_on', 'works_started_on'] as const
export type ProcedureEvent = (typeof PROCEDURE_EVENTS)[number]

export const TRANSITION_OUTCOMES = ['old_law', 'new_law', 'choice'] as const
export type TransitionOutcome = (typeof TRANSITION_OUTCOMES)[number]

const procedureTypeSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,63}$/, 'a snake_case procedure type')

export const procedureSchema = z
  .object({
    procedureType: procedureTypeSchema
      .nullable()
      .default(null)
      .describe(
        'The node’s procedure type, e.g. building_permit or notification; null when unknown.'
      ),
    filedOn: isoDate
      .nullable()
      .default(null)
      .describe('The day the submission was filed; null when unknown.'),
    decidedOn: z
      .union([isoDate, z.literal('pending')])
      .nullable()
      .default(null)
      .describe('The day of the decision, "pending" while none is made, null when unknown.'),
    worksStartedOn: z
      .union([isoDate, z.literal('not_started')])
      .nullable()
      .default(null)
      .describe('The day works started, "not_started", or null when unknown.'),
  })
  .strict()
export type Procedure = z.infer<typeof procedureSchema>
export type ProcedureInput = z.input<typeof procedureSchema>

export const transitionTableSchema = decisionTableSchema.superRefine((table, context) => {
  const codes = table.output.type === 'code' ? table.output.codes : []
  const fits =
    table.output.type === 'code' &&
    codes.every((code) => (TRANSITION_OUTCOMES as readonly string[]).includes(code))
  if (!fits)
    context.addIssue({
      code: 'custom',
      path: ['output'],
      message: `a transition outputs codes from ${TRANSITION_OUTCOMES.join(', ')}`,
    })
})
export type TransitionTable = z.infer<typeof transitionTableSchema>

export interface DatedEdition {
  id: string
  label: string
  inForceFrom: string | null
  inForceTo: string | null
  transition: TransitionTable | null
}

export interface EditionRef {
  id: string
  label: string
  inForceFrom: string | null
  inForceTo: string | null
}

export const queryDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'an ISO date, YYYY-MM-DD')
  .refine((value) => isoDate.safeParse(value).success, 'not a calendar day')

const procedureIdSchema = z.string().regex(/^p[0-9]{1,3}$/, 'a procedure id such as p1')

const ONE_WAY =
  'Ask one way only: asOf; or projectId with procedureId; or the procedure itself (procedureType, filedOn, decidedOn, worksStartedOn).'

export const WORKS_CALL = 'knowledge-get `view: works`'

export const asOfQuerySchema = z
  .object({
    workId: z
      .string()
      .min(1)
      .max(120)
      .describe(`The work, e.g. work:oib-rl-2; ${WORKS_CALL} lists the ids.`),
    territoryId: z.string().min(1).max(80).describe('The legislating node, e.g. AT-6.'),
    asOf: queryDay.optional().describe(`The day, e.g. 2026-12-17. ${ONE_WAY}`),
    projectId: z.string().min(1).max(120).optional().describe(`A project id from project-list, with procedureId. ${ONE_WAY}`),
    procedureId: procedureIdSchema.optional().describe(`The procedure on the project’s profile, e.g. p1, with projectId. ${ONE_WAY}`),
    procedureType: procedureTypeSchema.optional().describe('The procedure’s type, e.g. building_permit, when you give the procedure itself.'),
    filedOn: queryDay.optional().describe('The day it was filed, when you give the procedure itself.'),
    decidedOn: z.union([queryDay, z.literal('pending')]).optional().describe('The day of the decision or "pending", when you give the procedure itself.'),
    worksStartedOn: z.union([queryDay, z.literal('not_started')]).optional().describe('The day works started or "not_started", when you give the procedure itself.'),
  })
  .strict()
  .superRefine((query, context) => {
    const ways = askedWays(query)
    if (ways.length === 0)
      context.addIssue({
        code: 'custom',
        path: ['asOf'],
        message: 'missing: send asOf (YYYY-MM-DD), or projectId with procedureId, or the procedure’s filedOn',
      })
    if (ways.length > 1)
      context.addIssue({
        code: 'custom',
        path: [ways[1] as string],
        message: `asked ${ways.length} ways at once (${ways.join(', ')}); keep one`,
      })
    if ((query.projectId === undefined) !== (query.procedureId === undefined))
      context.addIssue({
        code: 'custom',
        path: [query.projectId === undefined ? 'projectId' : 'procedureId'],
        message: 'projectId and procedureId come together',
      })
  })
  .describe(`Which work, where, and when. ${ONE_WAY}`)

const PROCEDURE_FIELDS = ['procedureType', 'filedOn', 'decidedOn', 'worksStartedOn'] as const

function askedWays(query: Partial<Record<string, unknown>>): string[] {
  const given = (key: string) => query[key] !== undefined
  return [
    ...(given('asOf') ? ['asOf'] : []),
    ...(given('projectId') || given('procedureId') ? [given('projectId') ? 'projectId' : 'procedureId'] : []),
    ...PROCEDURE_FIELDS.filter(given).slice(0, 1),
  ]
}

export type AsOfQuery = z.infer<typeof asOfQuerySchema>

export const worksQuerySchema = z
  .object({
    territoryId: z
      .string()
      .min(1)
      .max(80)
      .optional()
      .describe('Only works that hold in this legislating node or the nodes above it.'),
    q: z.string().trim().min(1).max(120).optional().describe('Words of the id, title or designation.'),
    limit: z.coerce.number().int().min(1).max(200).default(200).describe('Default 200, max 200.'),
    cursor: z.string().min(1).max(120).optional().describe('The previous page’s `nextCursor`: the last id it held.'),
  })
  .strict()
export type WorksQuery = z.infer<typeof worksQuerySchema>

export interface ListedWork {
  id: string
  designation: string | null
  title: string
  kind: string | null
  territoryIds: string[]
}
