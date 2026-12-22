import type { CadCoverage, CadFiledView, CadWorkView } from '@/lib/cad/wire'

export const CAD_CHANGE_APPLY = 'cad-change-apply'
export const CAD_PUBLISH = 'cad-publish'

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

export function proposedChangeOf(
  input: Record<string, unknown>
): { projectId: string; changeId: string } | null {
  const params = record(input.params)
  const projectId = text(params.id)
  const changeId = text(params.changeId)
  return projectId && changeId ? { projectId, changeId } : null
}

export function filingOf(input: Record<string, unknown>): {
  projectId: string | null
  folderId: string | null
} {
  return { projectId: text(record(input.params).id), folderId: text(record(input.body).folderId) }
}

const COMPLETE: readonly unknown[] = [true, false]

/** What a filing answered. An answer from before anybody counted says nothing about completeness. */
export function filingAnswerOf(answer: Record<string, unknown> | undefined): CadWorkView | null {
  const { status, document, callId, reason, message } = record(answer)
  if (status === 'running')
    return typeof callId === 'string' ? { status, callId } : null
  if (status === 'failed')
    return { status, reason: text(reason) ?? 'internal', message: text(message) ?? '' }
  if (status !== 'filed') return null
  const { documentId, filename, complete, coverage } = record(document)
  const filed: CadFiledView = {
    documentId: text(documentId) ?? '',
    filename: text(filename) ?? '',
    complete: COMPLETE.includes(complete) ? (complete as boolean) : null,
    coverage: Array.isArray(coverage) ? (coverage as CadCoverage[]) : null,
  }
  return { status, document: filed }
}
