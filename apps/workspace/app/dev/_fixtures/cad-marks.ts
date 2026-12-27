import type { ProjectMarkView } from '@/lib/annotations/project-types'
import type { ViewpointView } from '@/lib/annotations/viewpoint-wire'

const WORDS = [
  ['Sturz über dem Fenster fehlt', 'Anna Berger'],
  ['Ist die Ostwand tragend? Wir möchten die Öffnung auf 1,40 m verbreitern.', 'Jakob Huber'],
  ['Lüftungsleitung kreuzt die Wand ohne Durchbruch', 'Lena Wolf'],
] as const

/** An open mark a colleague set on the model in the viewer. */
export function markOnModel(number: number, { selectionCount = 1 }: { selectionCount?: number } = {}): ProjectMarkView {
  const [body, name] = WORDS[(number - 1) % WORDS.length]
  return {
    id: `mark-${number}`,
    documentId: 'dev-model-doc',
    documentName: 'Lindengasse 12.ifc',
    projectId: 'dev-project',
    projectName: 'Lindengasse 12',
    number,
    page: 1,
    shape: 'point',
    x: 0.5,
    y: 0.5,
    w: null,
    h: null,
    kind: 'defect',
    title: null,
    body,
    basis: null,
    authorKind: 'person',
    status: 'open',
    assigneeUserId: null,
    assigneeName: null,
    dueOn: null,
    revisionNumber: 1,
    onCurrentRevision: true,
    createdBy: `user-${number}`,
    createdByName: name,
    createdAt: '2026-12-08T08:00:00.000Z',
    updatedAt: '2026-12-08T08:00:00.000Z',
    acceptedBy: null,
    acceptedByName: null,
    closedBy: null,
    closedByName: null,
    closedAt: null,
    delegatedBy: null,
    delegatedByName: null,
    delegatedAt: null,
    replies: [],
    canEdit: false,
    canDelete: false,
    anchor: 'view',
    viewpoint: { id: `vp-${number}`, versionId: null, selectionCount, hasSection: false, hasSnapshot: false },
  }
}

/** The view a mark was set on, with the elements picked in it. */
export const viewOf = (annotationId: string, selection: string[]): ViewpointView => ({
  id: `vp-${annotationId}`,
  annotationId,
  versionId: null,
  origin: 'captured',
  camera: null,
  clippingPlanes: [],
  components: { selection, defaultVisibility: true, exceptions: [], coloring: [] },
  pin: null,
  hasSnapshot: false,
  createdAt: '2026-12-08T08:00:00.000Z',
})
