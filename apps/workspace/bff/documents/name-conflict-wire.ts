import { z } from 'zod'

export const NAME_CONFLICT_REASON = 'name_conflict'
export const REPLACE_UNAVAILABLE_REASON = 'replace_unavailable'

export const NAME_CONFLICT_RESOLUTIONS = ['replace', 'keep_both', 'skip'] as const
export type NameConflictResolution = (typeof NAME_CONFLICT_RESOLUTIONS)[number]

export const nameConflictSchema = z.object({
  reason: z.literal(NAME_CONFLICT_REASON),
  name: z.string(),
  folderId: z.string().nullable(),
  existingDocumentId: z.string(),
  existingName: z.string(),
  suggestedName: z.string(),
  choices: z.array(z.enum(NAME_CONFLICT_RESOLUTIONS)).readonly().optional(),
  samePlan: z.literal(true).optional().describe('The names differ: the existing document is another state of the same plan.'),
})
export type NameConflict = z.infer<typeof nameConflictSchema>

export const WITHOUT_REPLACE: readonly NameConflictResolution[] = ['keep_both', 'skip']

export function nameConflictMessage(conflict: NameConflict): string {
  return `A document named "${conflict.existingName}" is already in this folder.`
}

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

export function nameConflictOf(body: unknown): NameConflict | null {
  if (!body || typeof body !== 'object') return null
  const details = (body as { details?: unknown }).details
  if (!details || typeof details !== 'object') return null
  const fields = details as Record<string, unknown>
  const name = text(fields.name)
  const existingDocumentId = text(fields.existingDocumentId)
  const suggestedName = text(fields.suggestedName)
  if (fields.reason !== NAME_CONFLICT_REASON || !name || !existingDocumentId || !suggestedName) return null
  const choices = Array.isArray(fields.choices)
    ? NAME_CONFLICT_RESOLUTIONS.filter((choice) => (fields.choices as unknown[]).includes(choice))
    : null
  return {
    reason: NAME_CONFLICT_REASON,
    name,
    folderId: text(fields.folderId),
    existingDocumentId,
    existingName: text(fields.existingName) ?? name,
    suggestedName,
    ...(choices ? { choices } : {}),
  }
}
