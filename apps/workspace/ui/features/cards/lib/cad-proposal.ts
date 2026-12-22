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
