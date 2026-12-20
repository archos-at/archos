import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'

export const PAGE_KINDS = ['drawing', 'text', 'table', 'photo', 'form'] as const
export type PageKind = (typeof PAGE_KINDS)[number]

export const SHEET_VIEWS = ['floor_plan', 'section', 'elevation', 'site_plan', 'detail'] as const
export type SheetView = (typeof SHEET_VIEWS)[number]

export const STOREY_CODE =
  /^(?:basement|lower_ground|lower_[1-9]\d*|ground|upper|upper_[1-9]\d*|mezzanine|attic)$/
const storeyCodeSchema = z.string().max(40).regex(STOREY_CODE, 'A storey is a code such as ground or upper_1.')

export const PAGE_VALUE_SOURCES = ['decision', 'title_block_text', 'page_text', 'text_layer_choice'] as const
export type PageValueSource = (typeof PAGE_VALUE_SOURCES)[number]

export const PAGE_VALUE_KEYS = [
  'kind',
  'view',
  'titleBlock',
  'storey',
  'drawingNumber',
  'revisionIndex',
  'scale',
] as const
export type PageValueKey = (typeof PAGE_VALUE_KEYS)[number]

export const MAX_MAPPED_PAGES = 500
export const SHEET_SCAN_MAX = 5000

const EDGE = 1.000001
const share = z.number().finite().min(0).max(1)

const valueSourceSchema = z
  .object({ source: z.enum(PAGE_VALUE_SOURCES), p: z.number().finite().min(0).max(1).optional() })
  .strict()

export const pageValueSourcesSchema = z.partialRecord(z.enum(PAGE_VALUE_KEYS), valueSourceSchema)
export type PageValueSources = z.infer<typeof pageValueSourcesSchema>

export const titleBlockSchema = z
  .object({ x: share, y: share, w: share.gt(0), h: share.gt(0) })
  .strict()
  .refine((box) => box.x + box.w <= EDGE && box.y + box.h <= EDGE, 'The title block must lie on the page.')
export type TitleBlockBox = z.infer<typeof titleBlockSchema>

const printed = (max: number) => z.string().trim().min(1).max(max).nullable()

export const mappedPageSchema = z
  .object({
    page: z.number().int().min(1).max(100000),
    kind: z.enum(PAGE_KINDS).nullable(),
    view: z.enum(SHEET_VIEWS).nullable(),
    storey: storeyCodeSchema.nullable(),
    titleBlock: titleBlockSchema.nullable(),
    drawingNumber: printed(60),
    revisionIndex: printed(16),
    scale: printed(40),
    sources: pageValueSourcesSchema,
  })
  .refine((page) => page.view === null || page.kind === 'drawing', {
    path: ['view'],
    message: 'Only a drawing has a view.',
  })
export type MappedPage = z.infer<typeof mappedPageSchema>

export const storePageMapRequestSchema = z
  .object({
    organizationId: z.string().min(1).max(200),
    documentId: z.guid(),
    collection: z.string().min(1).max(300),
    model: z.string().trim().max(200),
    pages: z.array(mappedPageSchema).max(MAX_MAPPED_PAGES),
  })
  .refine((body) => new Set(body.pages.map((page) => page.page)).size === body.pages.length, {
    path: ['pages'],
    message: 'Each page appears once.',
  })
  .refine((body) => body.pages.length === 0 || body.model.length > 0, {
    path: ['model'],
    message: 'model is required with pages',
  })
export type StorePageMapRequest = z.infer<typeof storePageMapRequestSchema>

export interface StorePageMapResponse {
  stored: boolean
  pages: number
}

export const sheetListQuerySchema = z.object({
  kind: z.enum(PAGE_KINDS).optional().describe('Only this kind, e.g. drawing.'),
  drawingNumber: z.string().trim().min(1).max(60).optional().describe('Only this drawing number, however spelled.'),
  ...pageQueryShape,
})
export type SheetListQuery = z.infer<typeof sheetListQuerySchema>

export interface LaterIndex {
  documentId: string
  documentName: string
  revisionIndex: string
}

export interface SheetEntry {
  documentId: string
  documentName: string
  page: number
  kind: PageKind | null
  view: SheetView | null
  storey: string | null
  titleBlock: TitleBlockBox | null
  drawingNumber: string | null
  revisionIndex: string | null
  scale: string | null
  sources: PageValueSources
  laterIndex: LaterIndex | null
}

export interface DocumentSheet {
  documentId: string
  page: number
  kind: PageKind | null
  drawingNumber: string | null
  revisionIndex: string | null
  scale: string | null
}

export const documentSheetsQuerySchema = z.object({
  organizationId: z.string().min(1).max(200),
  documentId: z.guid(),
})
export type DocumentSheetsQuery = z.infer<typeof documentSheetsQuerySchema>

export interface DocumentSheetsResponse {
  sheets: Omit<DocumentSheet, 'documentId'>[]
}

export interface SheetListResponse {
  sheets: SheetEntry[]
  nextCursor: string | null
  truncated: boolean
}
