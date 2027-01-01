import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'
import { AGENT_KIND } from '@/lib/agent-kind'
import { MAX_SKETCH_ELEMENTS, MAX_SKETCH_TITLE_CHARS } from '@/lib/diagrams/sketch-fence'

/** A scene is written in thousandths of the page width, down as well as across. */
export const DRAWING_UNITS = 1000
export const MAX_DRAWING_ELEMENTS = 5000
export const MAX_DRAWING_BYTES = 3 * 1024 * 1024

export const DRAWING_FORMS = ['scene', 'skeleton'] as const
export type DrawingForm = (typeof DRAWING_FORMS)[number]
export const DRAWING_AUTHORS = ['person', AGENT_KIND] as const
export type DrawingAuthor = (typeof DRAWING_AUTHORS)[number]

export const DRAWN_TYPES = ['rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'freedraw', 'text', 'frame'] as const

const place = z.number().finite().min(-1_000_000).max(1_000_000)
const page = z.number().int().min(1).max(100_000)

/** An Excalidraw element as its canvas wrote it, without what could lead out of the drawing. */
const sceneElementSchema = z
  .looseObject({ id: z.string().min(1).max(64), type: z.enum(DRAWN_TYPES), x: place, y: place })
  .transform((element) => ({ ...element, link: null, customData: undefined }))

export type StoredElement = Record<string, unknown> & { type: string }

export const listDrawingsQuerySchema = z
  .object({
    versionId: z.uuid().optional().describe('A version from `versions`; default the current one.'),
    page: z.coerce.number().int().min(1).optional(),
    ...pageQueryShape,
  })
  .strict()
export type ListDrawingsQuery = z.infer<typeof listDrawingsQuerySchema>

const MAX_OLDER_PRINTED = 20

export const drawingsPdfQuerySchema = z
  .object({
    versionId: z.uuid().optional().describe('The version to print; default the current one.'),
    older: z
      .string()
      .max(37 * MAX_OLDER_PRINTED)
      .regex(/^[0-9a-f-]{36}(,[0-9a-f-]{36})*$/i, 'Version ids, separated by commas')
      .optional()
      .describe('`versionId`s of `versions`, separated by commas: their drawings are added faded and named.'),
  })
  .strict()
export type DrawingsPdfQuery = z.infer<typeof drawingsPdfQuerySchema>

export const drawingsPdfPath = (documentId: string, older: Iterable<string>): string => {
  const ids = [...older].join(',')
  return `/api/documents/${encodeURIComponent(documentId)}/drawings/pdf${ids ? `?${new URLSearchParams({ older: ids })}` : ''}`
}

export const PDF_REFUSALS = ['no-drawings', 'protected', 'unreadable', 'too-large'] as const
export type PdfRefusal = (typeof PDF_REFUSALS)[number]

export const drawingViewSchema = z.object({
  id: z.string(),
  versionId: z.string(),
  page: z.number().int(),
  form: z.enum(DRAWING_FORMS),
  elements: z.array(z.record(z.string(), z.unknown())),
  title: z.string().nullable(),
  authorKind: z.enum(DRAWING_AUTHORS),
  createdBy: z.string(),
  authorName: z.string().nullable(),
  mine: z.boolean(),
  mayDelete: z.boolean(),
  copied: z.boolean(),
  revision: z.number().int(),
  updatedAt: z.string(),
})
export type DrawingView = z.infer<typeof drawingViewSchema>

export const drawnVersionSchema = z.object({
  documentId: z.string(),
  filename: z.string(),
  versionId: z.string(),
  number: z.number().int(),
  code: z.string().nullable(),
  current: z.boolean(),
  drawings: z.number().int(),
  authors: z.array(z.string()),
})
export type DrawnVersion = z.infer<typeof drawnVersionSchema>

export const drawingsResponseSchema = z.object({
  documentId: z.string(),
  versionId: z.string().nullable(),
  mayDraw: z.boolean(),
  drawings: z.array(drawingViewSchema),
  nextCursor: z.string().nullable(),
  versions: z.array(drawnVersionSchema),
})
export type DrawingsResponse = z.infer<typeof drawingsResponseSchema>

export const saveDrawingRequestSchema = z
  .object({
    versionId: z.uuid().describe('The version drawn on.'),
    page,
    elements: z.array(sceneElementSchema).max(MAX_DRAWING_ELEMENTS).describe('The whole Excalidraw scene; empty removes it.'),
    replaces: z
      .array(z.object({ id: z.uuid(), revision: z.number().int().min(1) }).strict())
      .max(200)
      .describe('Your own drawings on that page as you read them; the scene takes their place.'),
  })
  .strict()
  .refine((body) => new TextEncoder().encode(JSON.stringify(body.elements)).length <= MAX_DRAWING_BYTES, {
    path: ['elements'],
    message: 'The drawing is too large.',
  })
export type SaveDrawingRequest = z.infer<typeof saveDrawingRequestSchema>

export const drawRequestSchema = z
  .object({
    versionId: z.uuid().optional().describe('Default the current version.'),
    page,
    title: z.string().trim().min(1).max(MAX_SKETCH_TITLE_CHARS).optional(),
    elements: z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .max(MAX_SKETCH_ELEMENTS)
      .describe(
        'Excalidraw skeletons over the page: `x` and `width` in thousandths of the page width, `y` and `height` of the page height, ' +
          'from the top left. `rectangle`, `ellipse`, `diamond`, `arrow`, `line` (`points` relative to `x`, `y`), `text`.'
      ),
  })
  .strict()
export type DrawRequest = z.infer<typeof drawRequestSchema>

export const copyDrawingsRequestSchema = z
  .object({
    from: z.object({ documentId: z.uuid(), versionId: z.uuid() }).strict().describe('An entry of `versions`.'),
    versionId: z.uuid().optional().describe('Default the current version.'),
  })
  .strict()
export type CopyDrawingsRequest = z.infer<typeof copyDrawingsRequestSchema>

export const copiedDrawingsSchema = z.object({ copied: z.number().int() })
export type CopiedDrawings = z.infer<typeof copiedDrawingsSchema>
