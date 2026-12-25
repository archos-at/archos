import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documents } from '@/lib/db/schema/documents'
import { documentVersions } from '@/lib/db/schema/document-versions'
import { UnprocessableError } from '@/lib/api/errors'
import { documentTitle } from '@/lib/documents/display-name'
import { documentVisibleTo, type DocumentReader } from '@/lib/documents/visibility'
import type { PlanDocuments } from '@/lib/runs/plan-documents'
import {
  versionLabelOf,
  type DocumentVersionRef,
  type GroundingDocument,
  type GroundingGuideline,
  type GroundingSnapshot,
  type GroundingSnapshotView,
  type PinnedOrigin,
  type TaskGrounding,
  type TaskGroundingView,
} from './grounding'

export interface ReadableDocument {
  documentId: string
  name: string
  scope: string
  projectId: string | null
  folderId: string | null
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
      folderId: documents.folderId,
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
        name: documentTitle(row),
        scope: row.scope,
        projectId: row.projectId,
        folderId: row.folderId,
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

export function groundingDocumentIds(grounding: Pick<TaskGrounding, 'documents' | 'guidelines'> | null | undefined): string[] {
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
  const shown = withoutHidden(grounding, readable)
  return {
    ...shown,
    documents: shown.documents.map((doc) => ({
      documentId: doc.documentId,
      name: readable.get(doc.documentId)?.name ?? doc.name,
      current: readable.get(doc.documentId)?.current ?? null,
    })),
  }
}

export function snapshotViewOf(
  snapshot: GroundingSnapshot | null | undefined,
  readable: Map<string, ReadableDocument>,
): GroundingSnapshotView | null {
  return snapshot ? withoutHidden(snapshot, readable) : null
}

function withoutHidden<D extends GroundingDocument, G extends GroundingGuideline, T extends { documents: D[]; guidelines: G[] }>(
  grounding: T & { documents: D[]; guidelines: G[] },
  readable: Map<string, ReadableDocument>,
): Omit<T, 'documents' | 'guidelines'> & { documents: D[]; guidelines: G[]; hiddenDocuments?: number } {
  const documents = grounding.documents.filter((doc) => readable.has(doc.documentId))
  const guidelines = grounding.guidelines.filter((guideline) => guideline.kind !== 'document' || readable.has(guideline.id))
  const hidden = grounding.documents.length - documents.length + grounding.guidelines.length - guidelines.length
  return { ...grounding, documents, guidelines, ...(hidden > 0 ? { hiddenDocuments: hidden } : {}) }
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

export interface NewerVersion {
  documentId: string
  name: string
  read: string | null
  now: string | null
}

export function pinnedSnapshot(
  from: GroundingSnapshot,
  readable: Map<string, ReadableDocument>,
  origin: PinnedOrigin,
): GroundingSnapshot {
  return {
    documents: from.documents.filter((doc) => readable.has(doc.documentId)),
    guidelines: from.guidelines.filter((g) => g.kind !== 'document' || readable.has(g.id)),
    pinnedFrom: from.pinnedFrom ?? origin,
  }
}

export function newerThanSnapshot(snapshot: GroundingSnapshot, readable: Map<string, ReadableDocument>): NewerVersion[] {
  return snapshot.documents
    .filter((doc) => {
      const now = readable.get(doc.documentId)?.current?.versionId ?? null
      return doc.versionId !== null && now !== null && now !== doc.versionId
    })
    .map((doc) => ({
      documentId: doc.documentId,
      name: doc.name,
      read: doc.versionLabel,
      now: readable.get(doc.documentId)?.current?.versionLabel ?? null,
    }))
}

const GROUNDING_HEADER = 'GRUNDLAGE v1'

export function groundingBlock(
  snapshot: GroundingSnapshot | null,
  { newer = [], filesChosen }: { newer?: readonly NewerVersion[]; filesChosen: boolean },
): string {
  if (!snapshot) return ''
  if (!filesChosen && snapshot.documents.length === 0 && snapshot.guidelines.length === 0) return ''
  const newerById = new Map(newer.map((doc) => [doc.documentId, doc]))
  const files = snapshot.documents.map((doc) => {
    const version = [doc.versionLabel, doc.versionAt?.slice(0, 10)].filter(Boolean).join(', ')
    const later = newerById.get(doc.documentId)
    const note = later ? `; inzwischen gibt es ${later.now ?? 'eine neuere Fassung'}, lies trotzdem diese` : ''
    return `- ${doc.name}${version ? ` (${version}${note})` : ''}`
  })
  const pinned = snapshot.pinnedFrom
    ? [
        `Dieser Lauf läuft absichtlich auf den Fassungen vom ${snapshot.pinnedFrom.runAt.slice(0, 10)}, nicht auf dem aktuellen Stand.`,
        'Schreibe das als ersten Satz des Ergebnisses, sachlich und ohne es als Fehler zu werten.',
      ]
    : []
  const guidelines = snapshot.guidelines.map((g) =>
    g.kind === 'document' ? `- ${g.label} (Büroablage${g.versionLabel ? `, ${g.versionLabel}` : ''})` : `- ${g.label}`,
  )
  return [
    `### ${GROUNDING_HEADER}`,
    ...(filesChosen
      ? [
          'Für diesen Lauf ist die Grundlage festgelegt. Nutze nur diese Dateien und Richtlinien,',
          'lies keine anderen Projektdateien und nenne die Grundlage am Anfang des Ergebnisses.',
        ]
      : [
          'Für diesen Lauf sind die Richtlinien festgelegt, die Dateien nicht. Suche die nötigen Dateien im ganzen Projekt,',
          'prüfe sie nur nach diesen Richtlinien und nenne die Richtlinien und die gelesenen Dateien am Anfang des Ergebnisses.',
        ]),
    'Jeder Befund nennt seine Fundstelle in der Datei, aus der er stammt.',
    ...pinned,
    ...(files.length > 0 ? ['Dateien:', ...files] : []),
    ...(filesChosen && files.length === 0
      ? ['Dateien: keine der gewählten ist für diesen Lauf lesbar. Sage das im ersten Satz und bitte darum, sie neu zu wählen.']
      : []),
    ...(guidelines.length > 0 ? ['Richtlinien:', ...guidelines] : ['Richtlinien: keine']),
  ].join('\n')
}

export function planDocumentsOf(snapshot: GroundingSnapshot | null): PlanDocuments | null {
  if (!snapshot) return null
  const pin = (documentId: string, versionId: string | null | undefined) =>
    snapshot.pinnedFrom && versionId ? { documentId, versionId } : {}
  const basis = [
    ...snapshot.documents.map((doc) => ({ name: doc.name, shelf: 'project', ...pin(doc.documentId, doc.versionId) })),
    ...snapshot.guidelines
      .filter((g) => g.kind === 'document')
      .map((g) => ({ name: g.label, shelf: 'office_shelf', ...pin(g.id, g.versionId) })),
  ].slice(0, 20)
  return basis.length > 0 ? { basis, excluded: [] } : null
}
