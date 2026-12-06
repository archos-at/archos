import { z } from 'zod'
import { ANNOTATION_KINDS, ANNOTATION_STATUSES, type AnnotationKind } from '@/lib/annotations/types'
import type { FindingState } from '@/lib/annotations/finding'
import { notRaisedViewSchema, setAsideViewSchema } from '@/lib/annotations/set-aside-wire'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'
import type { Locale } from '@/i18n/config'
import { writtenLanguageLine } from '@/lib/turns/written-language'

export const PLAN_CHECK_STATUSES = ['planned', 'running', 'done', 'cancelled'] as const
export type PlanCheckStatus = (typeof PLAN_CHECK_STATUSES)[number]

export const PLAN_CHECK_LIFECYCLE = defineLifecycle<PlanCheckStatus, 'start' | 'finish' | 'cancel'>({
  id: 'plan-check',
  initial: 'planned',
  states: {
    planned: { on: { start: 'running', cancel: 'cancelled' } },
    running: { on: { finish: 'done', cancel: 'cancelled' } },
    done: { type: 'final' },
    cancelled: { type: 'final' },
  },
})

export const PLAN_CHECK_STARTERS = ['person', 'agent'] as const
export type PlanCheckStarter = (typeof PLAN_CHECK_STARTERS)[number]

export const PLAN_CHECK_ROLES = ['subject', 'reference'] as const
export type PlanCheckRole = (typeof PLAN_CHECK_ROLES)[number]

export const PLAN_CHECK_FOCUS = ['dimensions', 'areas', 'fire_escape', 'accessibility', 'openings'] as const
export type PlanCheckFocus = (typeof PLAN_CHECK_FOCUS)[number]

export const POINT_OUTCOMES = ['planned', 'checked', 'not_checked', 'undecidable'] as const
export type PointOutcome = (typeof POINT_OUTCOMES)[number]

export const NOT_REACHED_REASONS = { ended: 'run_ended', stopped: 'run_stopped' } as const
export type NotReachedReason = (typeof NOT_REACHED_REASONS)[keyof typeof NOT_REACHED_REASONS]

export const isNotReachedReason = (reason: string | null): reason is NotReachedReason =>
  reason === NOT_REACHED_REASONS.ended || reason === NOT_REACHED_REASONS.stopped

/** What the person's request says in the run's conversation; the chat shows it in the reader's language. */
export const runRequestText = (title: string, locale: Locale): string =>
  `Run the plan check “${title}”. ${writtenLanguageLine(locale)}`

export const runConversationTitle = (title: string): string => `Plan check: ${title}`

export const OUTCOMES_WITH_REASON: readonly PointOutcome[] = ['not_checked', 'undecidable']

export const MAX_CHECK_DOCUMENTS = 20
export const MAX_CHECK_POINTS = 40
export const MAX_FINDINGS_PER_CALL = 100
export const MAX_TITLE = 200
export const MAX_PURPOSE = 300
export const MAX_POINT_TEXT = 300
export const MAX_REASON = 500
export const MAX_SUMMARY = 4000
export const MAX_NOTE = 300
export const MAX_PAGES = 2000

const text = (max: number) => z.string().trim().min(1).max(max)

export const checkDocumentInputSchema = z
  .object({
    documentId: z.guid().describe('From document-list.'),
    versionId: z
      .guid()
      .optional()
      .describe('From document-version-list; default current.'),
    role: z
      .enum(PLAN_CHECK_ROLES)
      .default('subject')
      .describe('reference: what the subjects are checked against.'),
    pages: z
      .array(z.number().int().min(1))
      .min(1)
      .max(MAX_PAGES)
      .nullish()
      .describe('Pages from 1; null: all.'),
    note: text(MAX_NOTE).nullish().describe('Why this file.'),
  })
  .strict()
export type CheckDocumentInput = z.input<typeof checkDocumentInputSchema>

const pointsSchema = z
  .array(text(MAX_POINT_TEXT))
  .max(MAX_CHECK_POINTS)
  .describe('Check points, one line each, in the person’s language.')

export const createPlanCheckRequestSchema = z
  .object({
    title: text(MAX_TITLE).describe('Short, in the person’s language.'),
    purpose: text(MAX_PURPOSE).nullish().describe('What it is for.'),
    focus: z
      .array(z.enum(PLAN_CHECK_FOCUS))
      .max(PLAN_CHECK_FOCUS.length)
      .nullish()
      .describe('Empty: general.'),
    documents: z.array(checkDocumentInputSchema).min(1).max(MAX_CHECK_DOCUMENTS),
    points: pointsSchema.default([]),
    conversationId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Set by the door; leave it out.'),
  })
  .strict()
export type CreatePlanCheckRequest = z.input<typeof createPlanCheckRequestSchema>
export type CreatePlanCheck = z.output<typeof createPlanCheckRequestSchema>

export const updatePlanCheckRequestSchema = z
  .object({
    title: text(MAX_TITLE).optional(),
    purpose: text(MAX_PURPOSE).nullish(),
    focus: z.array(z.enum(PLAN_CHECK_FOCUS)).max(PLAN_CHECK_FOCUS.length).nullish(),
    documents: z.array(checkDocumentInputSchema).min(1).max(MAX_CHECK_DOCUMENTS).optional(),
    points: pointsSchema.optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, { message: 'Name at least one field to change.' })
export type UpdatePlanCheckRequest = z.input<typeof updatePlanCheckRequestSchema>
export type UpdatePlanCheck = z.output<typeof updatePlanCheckRequestSchema>

export const recordPointsRequestSchema = z
  .object({
    points: z
      .array(
        z
          .object({
            pointId: z.guid(),
            outcome: z
              .enum(POINT_OUTCOMES)
              .exclude(['planned'])
              ,
            reason: text(MAX_REASON)
              .nullish()
              .describe('Required for not_checked and undecidable.'),
          })
          .strict()
          .refine((point) => OUTCOMES_WITH_REASON.includes(point.outcome) === Boolean(point.reason), {
            message: 'not_checked and undecidable need a reason; checked takes none.',
            path: ['reason'],
          })
      )
      .min(1)
      .max(MAX_CHECK_POINTS),
    add: z
      .array(text(MAX_POINT_TEXT))
      .max(MAX_CHECK_POINTS)
      .optional()
      ,
  })
  .strict()
export type RecordPointsRequest = z.input<typeof recordPointsRequestSchema>

export const linkFindingsRequestSchema = z
  .object({
    annotationIds: z
      .array(z.guid())
      .min(1)
      .max(MAX_FINDINGS_PER_CALL)
      ,
  })
  .strict()
export type LinkFindingsRequest = z.input<typeof linkFindingsRequestSchema>

export const finishPlanCheckRequestSchema = z
  .object({
    summary: text(MAX_SUMMARY).describe('Two to five sentences; name what was not checked.'),
  })
  .strict()
export type FinishPlanCheckRequest = z.input<typeof finishPlanCheckRequestSchema>

export const cancelPlanCheckRequestSchema = z
  .object({ reason: text(MAX_SUMMARY).nullish() })
  .strict()
export type CancelPlanCheckRequest = z.input<typeof cancelPlanCheckRequestSchema>

export const planCheckListQuerySchema = z.object({
  status: z.enum(PLAN_CHECK_STATUSES).optional(),
  documentId: z.guid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(200).optional(),
})
export type PlanCheckListQuery = z.output<typeof planCheckListQuerySchema>

/** How a finding is grouped in the view. A finding is an annotation; until it carries its own state, its kind decides. */
export const FINDING_GROUPS = ['deviation', 'undecidable', 'not_read', 'note', 'met'] as const
export type FindingGroup = (typeof FINDING_GROUPS)[number]

const GROUP_OF_KIND: Record<AnnotationKind, FindingGroup> = {
  defect: 'deviation',
  question: 'undecidable',
  hint: 'note',
  change: 'note',
}

export const findingGroupOf = (kind: AnnotationKind, finding: FindingState | null = null): FindingGroup =>
  finding ?? GROUP_OF_KIND[kind]

export const checkDocumentViewSchema = z.object({
  documentId: z.string(),
  name: z.string(),
  versionId: z.string(),
  versionNumber: z.number().int().nullable(),
  isCurrentVersion: z.boolean(),
  role: z.enum(PLAN_CHECK_ROLES),
  pages: z.array(z.number().int()).nullable(),
  note: z.string().nullable(),
})
export type CheckDocumentView = z.infer<typeof checkDocumentViewSchema>

export const checkPointViewSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  text: z.string(),
  outcome: z.enum(POINT_OUTCOMES),
  reason: z.string().nullable(),
})
export type CheckPointView = z.infer<typeof checkPointViewSchema>

export const findingViewSchema = z.object({
  annotationId: z.string(),
  documentId: z.string(),
  number: z.number().int(),
  page: z.number().int(),
  region: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  kind: z.enum(ANNOTATION_KINDS),
  group: z.enum(FINDING_GROUPS),
  status: z.enum(ANNOTATION_STATUSES),
  body: z.string(),
  setAside: setAsideViewSchema.nullable(),
})
export type FindingView = z.infer<typeof findingViewSchema>

export const planCheckSummaryViewSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  status: z.enum(PLAN_CHECK_STATUSES),
  startedByKind: z.enum(PLAN_CHECK_STARTERS),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  progress: z.object({ done: z.number().int(), total: z.number().int() }),
  findings: z.number().int(),
})
export type PlanCheckSummaryView = z.infer<typeof planCheckSummaryViewSchema>

export const planCheckViewSchema = planCheckSummaryViewSchema.extend({
  purpose: z.string().nullable(),
  focus: z.array(z.enum(PLAN_CHECK_FOCUS)),
  startedBy: z.string(),
  startedByName: z.string().nullable(),
  confirmedBy: z.string().nullable(),
  conversationId: z.string().nullable(),
  summary: z.string().nullable(),
  documents: z.array(checkDocumentViewSchema),
  points: z.array(checkPointViewSchema),
  findingList: z.array(findingViewSchema),
  counts: z.object({
    byGroup: z.record(z.enum(FINDING_GROUPS), z.number().int()),
    proposed: z.number().int(),
    taken: z.number().int(),
    discarded: z.number().int(),
    setAside: z.number().int(),
  }),
  notRaised: z.array(notRaisedViewSchema),
  coverage: z.object({
    checked: z.number().int(),
    notChecked: z.number().int(),
    undecidable: z.number().int(),
    open: z.number().int(),
  }),
  effort: z.object({ pages: z.number().int().nullable(), minutes: z.object({ low: z.number().int(), high: z.number().int() }) }),
  canEdit: z.boolean(),
  canStart: z.boolean(),
})
export type PlanCheckView = z.infer<typeof planCheckViewSchema>

export const planCheckListResponseSchema = z.object({
  checks: z.array(planCheckSummaryViewSchema),
  nextCursor: z.string().nullable(),
})
export type PlanCheckListResponse = z.infer<typeof planCheckListResponseSchema>

/** A rough, honest effort: the agent reads every compared page about once per point. Never a promise. */
export function estimateEffort(pageCount: number | null, documents: number, points: number): { low: number; high: number } {
  const pages = pageCount ?? documents * 4
  const low = Math.max(2, Math.round(pages * 0.5 + points * 0.5))
  return { low, high: Math.max(low + 2, Math.round(low * 2.5)) }
}

export const planCheckPath = (projectId: string, checkId?: string, action?: string): string =>
  [`/api/projects/${encodeURIComponent(projectId)}/plan-checks`, checkId && encodeURIComponent(checkId), action]
    .filter(Boolean)
    .join('/')

export const planCheckAppPath = (projectId: string, checkId: string): `/app/${string}` =>
  `/app/projects/${encodeURIComponent(projectId)}/checks/${encodeURIComponent(checkId)}`
