import { annotationsPath, request, type AnnotationFetch } from '@/lib/annotations/client'
import { bcfImportResultSchema, type BcfImportNote, type BcfImportResult } from '@/lib/annotations/bcf-import-wire'
import type { AnnotationStatus } from '@/lib/annotations/types'

export type BcfVersionChoice = '2.1' | '3.0'
export type BcfScopeChoice = 'open' | 'all'

const bcfPath = (documentId: string) => `${annotationsPath(documentId)}/bcf`

export const bcfExportHref = (
  documentId: string,
  version: BcfVersionChoice,
  scope: BcfScopeChoice
): string => `${bcfPath(documentId)}?${new URLSearchParams({ version, scope }).toString()}`

const send: AnnotationFetch = (path, init) => fetch(path, init)

const postImport = (documentId: string, form: FormData, run: AnnotationFetch): Promise<BcfImportResult> =>
  request(run, bcfPath(documentId), { method: 'POST', body: form }, (value) => bcfImportResultSchema.parse(value))

export function importBcf(
  documentId: string,
  file: File,
  run: AnnotationFetch = send
): Promise<BcfImportResult> {
  const form = new FormData()
  form.append('file', file, file.name)
  return postImport(documentId, form, run)
}

export function importBcfDocument(
  modelDocumentId: string,
  sourceDocumentId: string,
  run: AnnotationFetch = send
): Promise<BcfImportResult> {
  const form = new FormData()
  form.append('sourceDocumentId', sourceDocumentId)
  return postImport(modelDocumentId, form, run)
}

export function importedMarksHref(projectId: string, modelDocumentId: string, result: BcfImportResult): string {
  const params = new URLSearchParams({ doc: modelDocumentId })
  const changed = result.topics.find((topic) => topic.annotationId && topic.outcome !== 'unchanged')
  const mark = (changed ?? result.topics.find((topic) => topic.annotationId))?.annotationId
  if (mark) params.set('mark', mark)
  return `/app/projects/${encodeURIComponent(projectId)}/files?${params.toString()}`
}

/** What the import did, in the counts a person reads first; empty kinds are left out. */
export function importTally(
  result: BcfImportResult
): { kind: keyof BcfImportResult['counts']; count: number }[] {
  return (['created', 'updated', 'unchanged', 'skipped', 'failed'] as const)
    .map((kind) => ({ kind, count: result.counts[kind] }))
    .filter((entry) => entry.count > 0)
}

export const IMPORT_NOTE_LINES = ['statusKept', 'assignee', 'due', 'missing', 'shortened', 'snapshot'] as const
export type ImportNoteLine = (typeof IMPORT_NOTE_LINES)[number]

const LINE_OF: Partial<Record<BcfImportNote['key'], ImportNoteLine>> = {
  statusKept: 'statusKept',
  assignee: 'assignee',
  due: 'due',
  missing: 'missing',
  cut: 'shortened',
  selectionCut: 'shortened',
  planesCut: 'shortened',
  viewsCut: 'shortened',
  repliesCut: 'shortened',
  snapshot: 'snapshot',
}

/** Which annotations a person should look at after an import, by what the import could not take as the file had it. */
export function importNotes(result: BcfImportResult): { line: ImportNoteLine; numbers: number[] }[] {
  const numbers = new Map<ImportNoteLine, Set<number>>()
  for (const topic of result.topics) {
    if (topic.number === undefined) continue
    for (const note of topic.notes) {
      const line = LINE_OF[note.key]
      if (line) numbers.set(line, (numbers.get(line) ?? new Set()).add(topic.number))
    }
  }
  return IMPORT_NOTE_LINES.flatMap((line) => {
    const found = numbers.get(line)
    return found ? [{ line, numbers: [...found].sort((a, b) => a - b) }] : []
  })
}

/** How many annotations each download scope writes; one the agent only proposed never leaves the office. */
export function exportCounts(marks: readonly { status: AnnotationStatus }[]): Record<BcfScopeChoice, number> {
  const going = marks.filter((mark) => mark.status !== 'proposed')
  return { open: going.filter((mark) => mark.status === 'open').length, all: going.length }
}
