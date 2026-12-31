import type { FileItem, FolderItem } from '@/features/documents/components/project-file-workspace'
import { ago, PLANS_PARTLY_FILED } from '@/features/file-server/fixtures'
import { lastStep } from '@/features/file-server/lib/address'
import type { DocumentVersionListResponse } from '@/lib/documents/lifecycle-types'
import type { OriginNow } from '@/lib/file-server/wire'
import { makeFile } from '../file-browser/fixtures'
import { asPdf, asPicture, drawingOf } from './drawings'

/** A moment of a working day, so that nobody in the preview works at night. */
export function onDay(daysAgo: number, hour: number, minute: number): string {
  const day = new Date()
  day.setDate(day.getDate() - daysAgo)
  day.setHours(hour, minute, 0, 0)
  return day.toISOString()
}

const ANNA = { userId: 'user-anna', name: 'Anna Berger' }
const MARKUS = { userId: 'user-markus', name: 'Markus Feld' }

/** A copy of each server file that is marked as one, under the id the server's list names. */
const COPIES = PLANS_PARTLY_FILED.flatMap(({ path, size = 0, in_project }) => (in_project ? [{ path, size, id: in_project.document_id, newer: in_project.newer }] : []))
/** The copy whose file on the server has moved on. */
export const CHANGED_COPY = COPIES.find(({ newer }) => newer)?.id ?? ''
const COPIED_AT = onDay(6, 9, 20)
const STATE_COPIED = onDay(6, 8, 5)

export const FOLDERS: FolderItem[] = [
  { id: 'f-permit', parentId: null, name: 'Einreichung', path: '/Einreichung' },
  { id: 'f-letters', parentId: null, name: 'Schriftverkehr', path: '/Schriftverkehr' },
]

const plan = (id: string, path: string, size: number, newer: boolean): FileItem =>
  makeFile(id, lastStep(path), newer ? 'Schnitt A-A durch Stiege und Dachgeschoss, vier Geschosse, First auf +13,40 m.' : 'Grundriss Erdgeschoss mit Wohnen, Küche, Arbeiten, Zimmer und Bad.', {
    fileSize: size,
    createdAt: newer ? COPIED_AT : onDay(2, 10, 12),
    pageCount: 1,
    contentTypes: ['drawing', 'text'],
    tags: [newer ? 'Schnitt' : 'Grundriss'],
    revisionFacts: { scale: '1:100', revision: newer ? 'D' : 'C', title: newer ? 'Schnitt A-A' : 'Grundriss Erdgeschoss' },
    versionState: 'published',
    versionCount: 1,
  })

export const FILES: FileItem[] = [
  ...COPIES.map(({ id, path, size, newer }) => plan(id, path, size, newer)),
  makeFile('letter-authority', 'Verbesserungsauftrag_Baubehörde.pdf', 'Die Behörde verlangt den Nachweis der Stellplätze.', { fileSize: 412_000, pageCount: 2, createdAt: ago(290) }),
  makeFile('energy', 'Energieausweis_Lindengasse.pdf', 'Energieausweis mit Heizwärmebedarf.', { fileSize: 910_000, folderId: 'f-permit', createdAt: ago(600) }),
  makeFile('description', 'Baubeschreibung.docx', 'Baubeschreibung zur Einreichung.', { fileSize: 86_000, folderId: 'f-permit', createdAt: ago(610) }),
  makeFile('minutes', 'Besprechung_Statik.pdf', 'Protokoll zur Tragstruktur im Dachgeschoss.', { fileSize: 220_000, folderId: 'f-letters', createdAt: ago(170) }),
]

function versionsOf(file: FileItem, updated: boolean): DocumentVersionListResponse {
  const [by, at] = [file.id === COPIES[0].id ? MARKUS.userId : ANNA.userId, file.createdAt]
  const nobody = { submittedBy: null, submittedAt: null, reviewedBy: null, reviewedAt: null, approvedBy: null, approvedAt: null, reviewComment: null }
  const version = { id: `${file.id}-v1`, documentId: file.id, versionNumber: 1, state: 'published' as const, contentType: file.contentType, fileSize: file.fileSize, contentHash: null, createdBy: by, createdAt: at, updatedAt: at, publishedBy: by, publishedAt: at }
  const first = { ...nobody, ...version }
  const today = ago(2)
  const second = { ...first, id: `${file.id}-v2`, versionNumber: 2, createdAt: today, updatedAt: today, publishedAt: today }
  return { documentId: file.id, lifecycle: 'active', publishedVersionId: (updated ? second : first).id, versions: updated ? [{ ...first, state: 'superseded' }, second] : [first], people: [ANNA, MARKUS] }
}

function originOf({ id, filename, createdAt }: FileItem, updated: boolean): OriginNow {
  const kept = COPIES.find((one) => one.id === id)
  const copy = kept && { ...kept, newer: kept.newer && !updated }
  if (id === 'letter-authority') return { origin: null, standing: null, alike: [{ path: '/server/2024_017 Lindengasse/04 Behörde/Verbesserungsauftrag_Baubehörde_Index-B.pdf', modified: ago(3), newer: true, differs: true }] }
  if (!copy) return { origin: null, standing: null }
  const modified = copy.newer ? STATE_COPIED : ago(72)
  return {
    origin: { serverName: 'SRV-BUERO', path: `Projekte/2024_017 Lindengasse/02 Pläne/${filename}`, at: copy.path, modified, keptAt: createdAt, keptBy: copy.newer ? ANNA.name : MARKUS.name, versionId: `${id}-v1` },
    standing: { state: copy.newer ? 'newer' : 'same', modified: copy.newer ? ago(3) : modified, likely: null },
  }
}

const pdf = (bytes: Uint8Array<ArrayBuffer>): Response => new Response(bytes, { headers: { 'content-type': 'application/pdf' } })

export const contentOnServer = (path: string): Response => pdf(asPdf(drawingOf(lastStep(path), true) ?? []))

/** `updated`: the copy that had moved on was brought up to date, so it has two versions. */
export function answerDocument(pathname: string, updated: boolean, versionId: string | null): Response | null {
  const [, id, about = ''] = /^\/api\/documents\/([^/]+)(?:\/(.+))?$/.exec(pathname) ?? []
  const file = FILES.find((one) => one.id === id)
  if (!file) return null
  const isUpdated = updated && id === CHANGED_COPY
  const drawn = drawingOf(file.filename, isUpdated && !versionId?.endsWith('-v1'))
  switch (about) {
    case '': return Response.json({ document: file })
    case 'status': return Response.json({ ...file, serverOrigin: originOf(file, isUpdated).origin, serverLinked: true })
    case 'server-origin': return Response.json(originOf(file, isUpdated))
    case 'versions': return Response.json(versionsOf(file, isUpdated))
    case 'thumbnail': return drawn ? Response.json({ url: asPicture(drawn) }) : null
    case 'preview': return Response.json({ url: `/api/documents/${id}/file` })
    case 'file': return pdf(asPdf(drawn ?? []))
    case 'annotations': return Response.json({ annotations: [], canAnnotate: true })
    case 'visual-details': return Response.json({ details: [] })
    default: return null
  }
}
