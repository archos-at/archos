import 'server-only'
import { z } from 'zod'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import { CHANGE_GUARDS } from '@/lib/annotations/types'
import { MAX_CHANGES_PER_PAGE } from '@/lib/db/schema/revision-changes'
import { ANSWER_STATES } from './changes-wire'

export const REVISION_CHANGES_PATH = '/v1/revision-changes'
export const SLICE_PAGES = 12
const SECONDS_PER_PAGE = 45
const SLICE_TIMEOUT_MS = (SLICE_PAGES * SECONDS_PER_PAGE + 60) * 1000
const MAX_SLICES = 200
const MAX_DECLARED_LINES = 40

const finite = z.number().finite()
const share = z.number().min(0).max(1)
const boxSchema = z.object({ x: finite, y: finite, w: finite, h: finite })
const shiftSchema = z.object({ x: finite, y: finite })
const lineChange = z.enum(['changed', 'added', 'removed'])

export const ENGINE_CHANGE_KINDS = ['added', 'removed', 'changed', 'moved', 'markup'] as const
export type EngineChangeKind = (typeof ENGINE_CHANGE_KINDS)[number]

const figureSchema = z.object({
  kind: lineChange,
  before: z.string().max(200).nullable(),
  after: z.string().max(200).nullable(),
})

export const engineChangeSchema = z.object({
  found_at: z.number().int().min(0).max(MAX_CHANGES_PER_PAGE - 1),
  kind: z.enum(ENGINE_CHANGE_KINDS),
  newer_box: z.object({ x: share, y: share, w: share, h: share }),
  older_box: z.object({ x: share, y: share, w: share, h: share }).nullable(),
  figures: z.array(figureSchema),
  lines: lineChange.nullable(),
  guard: z.enum(CHANGE_GUARDS).nullable(),
  area: z.string().max(200).nullable(),
  move: z
    .object({
      before: boxSchema.optional(),
      after: boxSchema.optional(),
      shift_mm: shiftSchema,
      shift_m: shiftSchema.nullable(),
      scale: z.number().nullable(),
    })
    .nullable(),
  markup: z.string().max(80).nullable(),
  ink_before: z.array(z.array(z.number().int()).length(4)).max(400),
})
export type EngineChange = z.infer<typeof engineChangeSchema>

const reasonSchema = z.object({
  reason: z.string().max(40),
  side: z.enum(['older', 'newer']).nullable(),
  count: z.number().int().nullable(),
})

export const declaredSchema = z.object({
  box: z.object({ x: share, y: share, w: share, h: share }),
  index: z.object({ before: z.string().max(40).nullable(), after: z.string().max(40).nullable() }).nullable(),
  lines: z.array(z.string()).transform((lines) => lines.slice(0, MAX_DECLARED_LINES).map((line) => line.slice(0, 120))),
})
export type Declared = z.infer<typeof declaredSchema>

const UNREADABLE = { reason: 'unreadable', side: null, count: null } as const

const pageShape = z.object({
  older_page: z.number().int().min(1),
  newer_page: z.number().int().min(1),
  paired_by: z.enum(['number', 'order', 'texts', 'only']),
  state: z.enum(['aligned', 'failed', 'redrawn']),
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
  changes: z.array(z.unknown()),
  declared: declaredSchema.nullable(),
  answers: z.array(
    z.object({
      id: z.string(),
      state: z.enum(ANSWER_STATES),
      placed: z.object({ page: z.number().int().min(1), x: share, y: share, w: share, h: share }).nullable(),
    })
  ),
  more: z.number().int().min(0),
})
export type EnginePage = Omit<z.infer<typeof pageShape>, 'changes'> & { changes: EngineChange[] }

/** A page whose change rows do not all parse fails as unreadable: listing it short could drop its Brandschutz change. */
export const enginePageSchema = pageShape.transform((page): EnginePage => {
  const changes = z.array(engineChangeSchema).max(MAX_CHANGES_PER_PAGE).safeParse(page.changes)
  if (changes.success) return { ...page, changes: changes.data }
  return { ...page, state: 'failed', reasons: [UNREADABLE], alignment: null, changes: [], declared: null, answers: [], more: 0 }
})

const sheetSchema = z.object({ page: z.number().int().min(1), number: z.string().max(40).nullable() })
export type Sheet = z.infer<typeof sheetSchema>

const sliceSchema = z.object({
  engine: z.number().int(),
  pairs: z.number().int().min(0),
  came: z.array(sheetSchema),
  went: z.array(sheetSchema),
  pages: z.array(enginePageSchema),
  unreadable: z.boolean(),
})

export interface Compared {
  engine: number
  pages: EnginePage[]
  came: Sheet[]
  went: Sheet[]
  unreadable: boolean
}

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

async function slice(
  input: { organizationId: string; older: Blob; newer: Blob; marks: readonly AskedMark[]; picked: readonly PickedPage[] },
  start: number
): Promise<z.infer<typeof sliceSchema>> {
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
      start,
      count: SLICE_PAGES,
    })
  )
  const response = await fetch(`${backendUrl}${REVISION_CHANGES_PATH}`, {
    method: 'POST',
    headers: { ...internalServiceHeaders(backendUrl), 'x-organization-id': input.organizationId },
    body: form,
    signal: AbortSignal.timeout(SLICE_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`The revision comparison was refused (${response.status})`)
  return sliceSchema.parse(await response.json())
}

/** Every sheet pair of two Fassungen, compared by the one engine in slices of twelve, with no model call (ADR-0218). */
export async function revisionChangesOf(input: {
  organizationId: string
  older: Blob
  newer: Blob
  marks: readonly AskedMark[]
  picked: readonly PickedPage[]
}): Promise<Compared> {
  const first = await slice(input, 0)
  const pages = [...first.pages]
  for (let start = SLICE_PAGES, n = 1; start < first.pairs && n < MAX_SLICES; start += SLICE_PAGES, n += 1) {
    pages.push(...(await slice(input, start)).pages)
  }
  return { engine: first.engine, pages, came: first.came, went: first.went, unreadable: first.unreadable }
}
