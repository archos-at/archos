import { z } from 'zod'

const DocumentProjectSchema = z.object({
  document: z.object({ projectId: z.string().nullable().optional() }),
})

export async function fetchDocumentProjectId(documentId: string): Promise<string | null> {
  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}`, { credentials: 'same-origin' })
    if (!response.ok) return null
    const parsed = DocumentProjectSchema.safeParse(await response.json())
    return parsed.success ? (parsed.data.document.projectId ?? null) : null
  } catch {
    return null
  }
}
