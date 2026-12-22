import type { CallToolResult } from '@modelcontextprotocol/client'
import { z } from 'zod'
import type { PageBox } from '../host/page-excerpt'

const POINT_STATUSES = ['proposed', 'open', 'resolved', 'dismissed'] as const
export type PointStatus = (typeof POINT_STATUSES)[number]

const pointFields = z.object({
  id: z.string(),
  documentId: z.string(),
  number: z.number(),
  page: z.number(),
  x: z.number().nullish(),
  y: z.number().nullish(),
  w: z.number().nullish(),
  h: z.number().nullish(),
  title: z.string().nullable().optional(),
  body: z.string(),
  status: z.enum(POINT_STATUSES),
  assigneeName: z.string().nullable(),
  dueOn: z.string().nullable(),
  canEdit: z.boolean(),
})

const pointSchema = pointFields.extend({ documentName: z.string() })
export type Point = z.infer<typeof pointSchema>

const listSchema = z.object({ marks: z.array(pointSchema), nextCursor: z.string().nullable() })
export interface PointPage {
  points: Point[]
  nextCursor: string | null
}

export function pointsOfResult(result: Pick<CallToolResult, 'structuredContent' | 'isError'>): PointPage | null {
  if (result.isError) return null
  const parsed = listSchema.safeParse(result.structuredContent)
  return parsed.success ? { points: parsed.data.marks, nextCursor: parsed.data.nextCursor } : null
}

export function changedPointOf(result: Pick<CallToolResult, 'structuredContent'>): z.infer<typeof pointFields> | null {
  const parsed = z.object({ annotation: pointFields }).safeParse(result.structuredContent)
  return parsed.success ? parsed.data.annotation : null
}

export type Decision = 'accept' | 'resolve' | 'dismiss' | 'reopen'

export const DECISION_STATUS = { accept: 'open', resolve: 'resolved', dismiss: 'dismissed', reopen: 'open' } as const satisfies Record<Decision, PointStatus>

const DECISIONS: Readonly<Record<PointStatus, readonly Decision[]>> = {
  proposed: ['accept', 'dismiss'],
  open: ['resolve', 'dismiss'],
  resolved: ['reopen'],
  dismissed: ['reopen'],
}

export const decisionsOn = (point: Point): readonly Decision[] => (point.canEdit ? DECISIONS[point.status] : [])

const projectIn = (value: unknown): unknown => (typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : undefined)

/** The call that reads the next page: the one the assistant made, from the cursor on. */
export function nextPageCall(input: Readonly<Record<string, unknown>> | null, cursor: string): Record<string, unknown> | null {
  if (!projectIn(input?.params)) return null
  const query = typeof input?.query === 'object' && input.query !== null ? input.query : {}
  return { params: input?.params, query: { ...query, cursor } }
}

export const isClosed = ({ status }: Pick<Point, 'status'>): boolean => status === 'resolved' || status === 'dismissed'

export const onSameSheet = (one: Point, other: Point): boolean => one.documentId === other.documentId && one.page === other.page

/** Where the point stands, as a box: a pin is a box of no size. */
export const placeOf = ({ x, y, w, h }: Point): PageBox | null =>
  typeof x === 'number' && typeof y === 'number' ? { x, y, w: w ?? 0, h: h ?? 0 } : null

export const isLate = (point: Point, today: string): boolean => !isClosed(point) && point.dueOn !== null && point.dueOn < today
