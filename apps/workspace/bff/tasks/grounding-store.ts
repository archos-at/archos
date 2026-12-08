import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { ApiError } from '@/lib/api/api-error'
import { UnprocessableError } from '@/lib/api/errors'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type { PlanDocuments } from '@/lib/runs/plan-documents'
import {
  versionLabelOf,
  type DocumentVersionRef,
  type GroundingSnapshot,
  type TaskGrounding,
  type TaskGroundingView,
} from './grounding'

export interface ReadableDocument {
  documentId: string
  name: string
  scope: string
  projectId: string | null
  current: DocumentVersionRef | null
}

export async function readableDocuments(
  organizationId: string,
  reader: DocumentReader,
  documentIds: readonly string[],
): Promise<Map<string, ReadableDocument>> {
  const ids = [...new Set(documentIds)]
  if (ids.length === 0) return new Map()
  const rows = await getDb()
    .select({
      id: documents.id,
      filename: documents.filename,
      displayName: documents.displayName,
      scope: documents.scope,
      projectId: documents.projectId,
      versionId: documentVersions.id,
      versionNumber: documentVersions.versionNumber,
      titleBlockCode: documentVersions.titleBlockCode,
      versionAt: documentVersions.createdAt,
    })
    .from(documents)
    .leftJoin(documentVersions, eq(documentVersions.id, documents.publishedVersionId))
    .where(and(eq(documents.organizationId, organizationId), inArray(documents.id, ids), documentVisibleTo(reader)))
  return new Map(
    rows.map((row) => [
      row.id,
      {
        documentId: row.id,
        name: row.displayName ?? row.filename,
        scope: row.scope,
        projectId: row.projectId,
        current:
          row.versionId && row.versionNumber !== null
            ? {
                versionId: row.versionId,
                versionNumber: row.versionNumber,
                versionLabel: versionLabelOf({ titleBlockCode: row.titleBlockCode, versionNumber: row.versionNumber }),
                versionAt: row.versionAt ? new Date(row.versionAt).toISOString() : null,
              }
            : null,
      },
    ]),
  )
}

export function groundingDocumentIds(grounding: TaskGrounding | null | undefined): string[] {
  if (!grounding) return []
  return [
    ...grounding.documents.map((doc) => doc.documentId),
    ...grounding.guidelines.filter((g) => g.kind === 'document').map((g) => g.id),
  ]
}

export function requireGroundingReadable(
  grounding: TaskGrounding,
  readable: Map<string, ReadableDocument>,
  projectId: string,
): void {
  const missing = grounding.documents.filter((doc) => {
    const found = readable.get(doc.documentId)
    return !found || found.projectId !== projectId
  })
  const missingGuidelines = grounding.guidelines.filter(
    (g) => g.kind === 'document' && readable.get(g.id)?.scope !== 'office_shelf',
  )
  if (missing.length > 0 || missingGuidelines.length > 0) {
    const names = [...missing.map((doc) => doc.name), ...missingGuidelines.map((g) => g.label)]
    throw new UnprocessableError(`These files are not in this project or the office shelf: ${names.join(', ')}`)
  }
}

export function groundingViewOf(
  grounding: TaskGrounding | null | undefined,
  readable: Map<string, ReadableDocument>,
): TaskGroundingView | null {
  if (!grounding) return null
  return {
    documents: grounding.documents.map((doc) => ({
      documentId: doc.documentId,
      name: readable.get(doc.documentId)?.name ?? doc.name,
      current: readable.get(doc.documentId)?.current ?? null,
    })),
    guidelines: grounding.guidelines,
  }
}

export function snapshotOf(
  grounding: TaskGrounding | null | undefined,
  readable: Map<string, ReadableDocument>,
): GroundingSnapshot | null {
  if (!grounding) return null
  const ref = (id: string): DocumentVersionRef =>
    readable.get(id)?.current ?? { versionId: null, versionNumber: null, versionLabel: null, versionAt: null }
  return {
    documents: grounding.documents
      .filter((doc) => readable.has(doc.documentId))
      .map((doc) => ({ documentId: doc.documentId, name: readable.get(doc.documentId)?.name ?? doc.name, ...ref(doc.documentId) })),
    guidelines: grounding.guidelines.map((guideline) =>
      guideline.kind === 'document'
        ? { ...guideline, versionId: ref(guideline.id).versionId, versionLabel: ref(guideline.id).versionLabel }
        : guideline,
    ),
  }
}

export class BasisMovedError extends ApiError {
  constructor(message: string, details: { name: string; read: string | null; now: string | null }[]) {
    super(409, 'BASIS_MOVED', message, details)
  }
}

export function requireSameVersions(snapshot: GroundingSnapshot, readable: Map<string, ReadableDocument>): void {
  const moved = snapshot.documents.filter((doc) => {
    const now = readable.get(doc.documentId)?.current?.versionId ?? null
    return doc.versionId !== null && now !== doc.versionId
  })
  if (moved.length === 0) return
  const details = moved.map((doc) => ({
    name: doc.name,
    read: doc.versionLabel,
    now: readable.get(doc.documentId)?.current?.versionLabel ?? null,
  }))
  throw new BasisMovedError(
    `The run read versions that are no longer current, and the agent reads only the current version: ${details
      .map((doc) => `${doc.name} (${doc.read ?? '?'} → ${doc.now ?? 'gone'})`)
      .join(', ')}`,
    details,
  )
}

const GROUNDING_HEADER = 'GRUNDLAGE v1'

export function groundingBlock(snapshot: GroundingSnapshot | null): string {
  if (!snapshot || (snapshot.documents.length === 0 && snapshot.guidelines.length === 0)) return ''
  const files = snapshot.documents.map((doc) => {
    const version = [doc.versionLabel, doc.versionAt?.slice(0, 10)].filter(Boolean).join(', ')
    return `- ${doc.name}${version ? ` (${version})` : ''}`
  })
  const guidelines = snapshot.guidelines.map((g) =>
    g.kind === 'document' ? `- ${g.label} (Büroablage${g.versionLabel ? `, ${g.versionLabel}` : ''})` : `- ${g.label}`,
  )
  return [
    `### ${GROUNDING_HEADER}`,
    'Für diesen Lauf ist die Grundlage festgelegt. Nutze nur diese Dateien und Richtlinien,',
    'lies keine anderen Projektdateien und nenne die Grundlage am Anfang des Ergebnisses.',
    'Jeder Befund nennt seine Fundstelle in der Datei, aus der er stammt.',
    ...(files.length > 0 ? ['Dateien:', ...files] : []),
    ...(guidelines.length > 0 ? ['Richtlinien:', ...guidelines] : ['Richtlinien: keine']),
  ].join('\n')
}

export function planDocumentsOf(snapshot: GroundingSnapshot | null): PlanDocuments | null {
  if (!snapshot) return null
  const basis = [
    ...snapshot.documents.map((doc) => ({ name: doc.name, shelf: 'project' })),
    ...snapshot.guidelines.filter((g) => g.kind === 'document').map((g) => ({ name: g.label, shelf: 'office_shelf' })),
  ].slice(0, 20)
  return basis.length > 0 ? { basis, excluded: [] } : null
}
