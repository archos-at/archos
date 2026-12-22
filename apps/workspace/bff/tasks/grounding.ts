import { z } from 'zod'

const MAX_GROUNDING_DOCUMENTS = 50
const MAX_GROUNDING_GUIDELINES = 10
const MAX_LABEL_CHARS = 256

export const GUIDELINE_KINDS = ['norm', 'document'] as const
export type GuidelineKind = (typeof GUIDELINE_KINDS)[number]

export const groundingDocumentSchema = z
  .object({
    documentId: z.guid(),
    name: z.string().trim().min(1).max(MAX_LABEL_CHARS),
  })
  .strict()

export const groundingGuidelineSchema = z
  .object({
    kind: z.enum(GUIDELINE_KINDS),
    id: z.string().trim().min(1).max(MAX_LABEL_CHARS),
    label: z.string().trim().min(1).max(MAX_LABEL_CHARS),
  })
  .strict()

export const taskGroundingSchema = z
  .object({
    documents: z.array(groundingDocumentSchema).max(MAX_GROUNDING_DOCUMENTS),
    guidelines: z.array(groundingGuidelineSchema).max(MAX_GROUNDING_GUIDELINES),
  })
  .strict()

export type GroundingDocument = z.infer<typeof groundingDocumentSchema>
export type GroundingGuideline = z.infer<typeof groundingGuidelineSchema>
export type TaskGrounding = z.infer<typeof taskGroundingSchema>

export interface DocumentVersionRef {
  versionId: string | null
  versionNumber: number | null
  versionLabel: string | null
  versionAt: string | null
}

export interface GroundingDocumentView extends GroundingDocument {
  current: DocumentVersionRef | null
}

export interface TaskGroundingView {
  documents: GroundingDocumentView[]
  guidelines: GroundingGuideline[]
  hiddenDocuments?: number
}

export interface SnapshotDocument extends GroundingDocument, DocumentVersionRef {}

export interface SnapshotGuideline extends GroundingGuideline {
  versionId?: string | null
  versionLabel?: string | null
}

export interface PinnedOrigin {
  runId: string
  runAt: string
}

export interface GroundingSnapshot {
  documents: SnapshotDocument[]
  guidelines: SnapshotGuideline[]
  pinnedFrom?: PinnedOrigin | null
}

export interface GroundingSnapshotView extends GroundingSnapshot {
  hiddenDocuments?: number
}

const RERUN_MODES = ['latest', 'exact'] as const
export type RerunMode = (typeof RERUN_MODES)[number]

export const runTaskBodySchema = z
  .object({
    mode: z.enum(RERUN_MODES).default('latest'),
    fromRunId: z.guid().optional(),
  })
  .strict()
  .refine((body) => body.mode === 'latest' || body.fromRunId !== undefined, {
    path: ['fromRunId'],
    message: 'Running a task exactly as before names the run to repeat.',
  })

export type RunTaskBody = z.infer<typeof runTaskBodySchema>

function isEmptyGrounding(grounding: Pick<TaskGrounding, 'documents' | 'guidelines'> | null | undefined): boolean {
  return !grounding || (grounding.documents.length === 0 && grounding.guidelines.length === 0)
}

export function normalizeGrounding(input: TaskGrounding | null | undefined): TaskGrounding | null {
  if (!input) return null
  const seenDocs = new Set<string>()
  const documents = input.documents.filter((doc) => {
    if (seenDocs.has(doc.documentId)) return false
    seenDocs.add(doc.documentId)
    return true
  })
  const seenGuidelines = new Set<string>()
  const guidelines = input.guidelines.filter((guideline) => {
    const key = `${guideline.kind}:${guideline.id}`
    if (seenGuidelines.has(key)) return false
    seenGuidelines.add(key)
    return true
  })
  return isEmptyGrounding({ documents, guidelines }) ? null : { documents, guidelines }
}

export function versionLabelOf(version: { titleBlockCode: string | null; versionNumber: number }): string {
  return version.titleBlockCode?.trim() || `V${version.versionNumber}`
}
