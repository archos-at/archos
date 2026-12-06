import 'server-only'
import { z } from 'zod'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { CHANGE_GUARDS } from '@/lib/annotations/types'
import { ANSWER_STATES } from './changes-wire'

export const REVISION_ITEMS_PATH = '/v1/revision-items'
const BACKEND_TIMEOUT_MS = 120_000

const finite = z.number().finite()
const share = z.number().min(0).max(1)
const boxSchema = z.object({ x: finite, y: finite, w: finite, h: finite })
const shiftSchema = z.object({ x: finite, y: finite })

const figureSchema = z.object({
  kind: z.enum(['changed', 'added', 'removed']),
  before: z.string().max(200).nullable(),
  after: z.string().max(200).nullable(),
})

export const backendChangeSchema = z.object({
  page: z.number().int().min(1),
  x: share,
  y: share,
  w: share.refine((w) => w > 0),
  h: share.refine((h) => h > 0),
  label: z.string().max(400),
  before_box: boxSchema,
  change: z.object({
    figures: z.array(figureSchema).max(3),
    more_figures: z.number().int().min(0),
    lines: z.enum(['changed', 'added', 'removed']).nullable(),
    markup: z.string().nullable(),
  }),
  area: z.string().max(200).nullable(),
  guard: z.enum(CHANGE_GUARDS).nullable(),
  move: z
    .object({
      before: boxSchema.optional(),
      shift_mm: shiftSchema,
      shift_m: shiftSchema.nullable(),
      scale: z.number().nullable(),
    })
    .nullable(),
})
export type BackendChange = z.infer<typeof backendChangeSchema>

const reasonSchema = z.object({
  reason: z.string().max(40),
  side: z.enum(['older', 'newer']).nullable(),
  count: z.number().int().nullable(),
})

export const backendPageSchema = z.object({
  page: z.number().int().min(1),
  state: z.enum(['aligned', 'failed']),
  reasons: z.array(reasonSchema),
  alignment: z
    .object({
      by: z.enum(['texts', 'same_page', 'points']),
      matrix: z.array(finite).length(6),
      anchors: z.number().int().min(0),
      grid: z.array(z.string().max(4)).max(200),
      max_deviation_mm: finite,
      detects_from_mm: finite,
      scale: z.number().int().positive().nullable(),
      title_block_excluded: z.boolean(),
      not_compared: z.array(z.string().max(40)).max(10),
    })
    .nullable(),
  differences: z.number().int().min(0),
  more: z.number().int().min(0),
  changes: z.array(z.unknown()).transform((rows) =>
    rows.flatMap((row) => {
      const parsed = backendChangeSchema.safeParse(row)
      return parsed.success ? [parsed.data] : []
    })
  ),
  answers: z.array(
    z.object({
      id: z.string(),
      state: z.enum(ANSWER_STATES),
      placed: z.object({ page: z.number().int().min(1), x: share, y: share, w: share, h: share }).nullable(),
    })
  ),
})
export type BackendPage = z.infer<typeof backendPageSchema>

export interface AskedMark {
  id: string
  page: number
  x: number
  y: number
  w: number
  h: number
  text: string
}

export interface PickedPage {
  page: number
  older: [[number, number], [number, number]]
  newer: [[number, number], [number, number]]
}

const clamp = (value: number | null): number => Math.min(Math.max(Number.isFinite(value) ? (value ?? 0) : 0, 0), 1)

export const askedMarkOf = (mark: { id: string; page: number; x: number; y: number; w: number | null; h: number | null; title?: string | null; body: string }): AskedMark => ({
  id: mark.id,
  page: mark.page,
  x: clamp(mark.x),
  y: clamp(mark.y),
  w: clamp(mark.w),
  h: clamp(mark.h),
  text: (mark.title ? `${mark.title}: ${mark.body}` : mark.body).slice(0, 4000),
})

/** Lays the newer PDF on the older one in the backend, page by page, with no model call (ADR-0215). */
export async function revisionItemsOf(input: {
  organizationId: string
  older: Blob
  newer: Blob
  marks: readonly AskedMark[]
  picked: readonly PickedPage[]
}): Promise<BackendPage[]> {
  const backendUrl = getBackendUrl()
  const form = new FormData()
  form.append('older', input.older, 'older.pdf')
  form.append('newer', input.newer, 'newer.pdf')
  form.append(
    'body',
    JSON.stringify({
      marks: input.marks.map((mark) => ({ ...mark })),
      picked: input.picked.map((row) => ({
        page: row.page,
        older: row.older.map(([x, y]) => ({ x, y })),
        newer: row.newer.map(([x, y]) => ({ x, y })),
      })),
    })
  )
  const response = await fetch(`${backendUrl}${REVISION_ITEMS_PATH}`, {
    method: 'POST',
    headers: { ...internalServiceHeaders(backendUrl), 'x-organization-id': input.organizationId },
    body: form,
    signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`The revision comparison was refused (${response.status})`)
  return z.object({ pages: z.array(backendPageSchema) }).parse(await response.json()).pages
}
