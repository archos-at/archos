import 'server-only'
import { storePermitRecord } from '../permits/service'
import { storePermitRecordRequestSchema } from '../permits/types'
import { storePageMap } from '../sheets/service'
import { MAX_MAPPED_PAGES, mappedPageSchema, type MappedPage } from '../sheets/sheet-wire'
import type { FilesFrame, FilesPageText, FilesTypeTag } from '../files-contract/types.generated'
import { files } from './client'
import type { Searchable } from './learned'

const READ_BY = 'files'

const PAGES_AT_ONCE = 200

function share(value: number, of: number): number {
  return Math.min(Math.max(value / of, 0), 1)
}

function titleBlockOf(frame: FilesFrame | null | undefined, page: FilesPageText): MappedPage['titleBlock'] {
  if (!frame || page.width <= 0 || page.height <= 0) return null
  const x = share(Math.min(frame.left, frame.right), page.width)
  const y = share(Math.min(frame.top, frame.bottom), page.height)
  const w = share(Math.abs(frame.right - frame.left), page.width)
  const h = share(Math.abs(frame.bottom - frame.top), page.height)
  return w > 0 && h > 0 ? { x, y, w, h } : null
}

function printed(value: string | null | undefined, max: number): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

function mappedPageOf(page: FilesPageText): MappedPage | null {
  const read = page.read
  const kind = read?.look?.kind ?? null
  const candidate = {
    page: page.number,
    kind,
    view: kind === 'drawing' ? (read?.look?.view ?? null) : null,
    storey: read?.look?.storey ?? null,
    titleBlock: titleBlockOf(read?.title_block_frame, page),
    drawingNumber: printed(read?.title_block.document_number, 60),
    revisionIndex: printed(read?.title_block.revision, 16),
    scale: printed(read?.title_block.scale, 40),
    sources: {},
  }
  const parsed = mappedPageSchema.safeParse(candidate)
  if (parsed.success) return parsed.data
  const untitled = mappedPageSchema.safeParse({ ...candidate, titleBlock: null })
  return untitled.success ? untitled.data : null
}

async function pagesOf(organizationId: string, fileId: string): Promise<FilesPageText[]> {
  const read: FilesPageText[] = []
  for (;;) {
    const batch = await files.pages(organizationId, fileId, { from: read.length + 1, limit: PAGES_AT_ONCE })
    read.push(...batch)
    if (batch.length < PAGES_AT_ONCE || read.length >= MAX_MAPPED_PAGES) return read.slice(0, MAX_MAPPED_PAGES)
  }
}

export async function storePageMapOf(organizationId: string, document: Searchable): Promise<void> {
  const pages = (await pagesOf(organizationId, document.file)).flatMap((page) => {
    const mapped = mappedPageOf(page)
    return mapped ? [mapped] : []
  })
  await storePageMap({ organizationId, documentId: document.id, collection: document.scope, model: pages.length > 0 ? READ_BY : '', pages })
}

const NOT_TELLING: ReadonlySet<FilesTypeTag> = new Set<FilesTypeTag>(['Bescheid', 'Sonstiges'])

function typedAsSomethingElse(document: Searchable): boolean {
  const tag = document.learned?.document?.facts.tag
  return tag !== undefined && !NOT_TELLING.has(tag)
}

export async function storePermitRecordOf(organizationId: string, document: Searchable): Promise<void> {
  const permit = document.learned?.permit ?? null
  if (!permit && !typedAsSomethingElse(document)) return
  const body = storePermitRecordRequestSchema.safeParse({
    organizationId,
    documentId: document.id,
    collection: document.scope,
    fileName: document.name,
    model: READ_BY,
    record: permit
      ? {
          kind: permit.kind,
          authority: permit.authority ?? null,
          municipality: permit.municipality ?? null,
          federalState: null,
          issuedOn: permit.issued_on ?? null,
          reference: permit.reference ?? null,
          requirements: permit.requirements.map((requirement) => ({
            kind: requirement.kind,
            content: requirement.content,
            evidence: requirement.evidence ?? null,
            legalBasis: requirement.legal_basis ?? null,
            page: requirement.page ?? null,
          })),
        }
      : null,
  })
  if (!body.success) {
    console.warn(`[files] the permit record of ${document.id} does not fit the permit table; not stored`)
    return
  }
  await storePermitRecord(body.data)
}
