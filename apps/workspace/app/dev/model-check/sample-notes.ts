import type { AnnotationView } from '@/lib/annotations/types'
import type { ViewpointInput, ViewpointView } from '@/lib/annotations/viewpoint-wire'
import { base } from '../annotations/fixtures'

interface NewNote {
  body: string
  kind?: AnnotationView['kind']
  x: number
  y: number
  viewpoint?: ViewpointInput
}

const notes = new Map<string, { note: AnnotationView; viewpoint: ViewpointView }>()

function added(documentId: string, wanted: NewNote): AnnotationView {
  const number = notes.size + 1
  const id = `note-${number}`
  const createdAt = new Date().toISOString()
  const viewpoint: ViewpointView = {
    id: `view-${number}`,
    annotationId: id,
    versionId: null,
    origin: 'captured',
    camera: wanted.viewpoint?.camera ?? null,
    clippingPlanes: wanted.viewpoint?.clippingPlanes ?? [],
    components: wanted.viewpoint?.components ?? { selection: [], defaultVisibility: true, exceptions: [], coloring: [] },
    pin: wanted.viewpoint?.pin ?? null,
    hasSnapshot: true,
    createdAt,
  }
  const note = {
    ...base,
    id,
    documentId,
    number,
    kind: wanted.kind ?? 'defect',
    anchor: 'view',
    shape: 'point',
    x: wanted.x,
    y: wanted.y,
    body: wanted.body,
    createdAt,
    updatedAt: createdAt,
    viewpoint: { id: viewpoint.id, versionId: null, selectionCount: viewpoint.components.selection.length, hasSection: viewpoint.clippingPlanes.length > 0, hasSnapshot: true },
  } as unknown as AnnotationView
  notes.set(id, { note, viewpoint })
  return note
}

/** The annotation routes of one document, kept in memory. */
export function notesAnswer(documentId: string, url: string, init?: RequestInit): Response {
  const id = /annotations\/([^/?]+)/.exec(url)?.[1]
  if (id) return Response.json({ viewpoint: notes.get(id)?.viewpoint })
  if (init?.method === 'POST') return Response.json({ annotation: added(documentId, JSON.parse(String(init.body)) as NewNote) }, { status: 201 })
  return Response.json({ annotations: [...notes.values()].map(({ note }) => note), canAnnotate: true })
}
