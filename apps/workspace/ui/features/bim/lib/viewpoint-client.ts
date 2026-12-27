import { annotationsPath, request, type AnnotationFetch } from '@/lib/annotations/client'
import { viewpointResponseSchema, type ViewpointView } from '@/lib/annotations/viewpoint-wire'

const viewpointPath = (documentId: string, annotationId: string) =>
  `${annotationsPath(documentId)}/${encodeURIComponent(annotationId)}/viewpoint`

export const snapshotHref = (documentId: string, annotationId: string, viewpointId?: string) =>
  `${viewpointPath(documentId, annotationId)}/snapshot${viewpointId ? `?id=${encodeURIComponent(viewpointId)}` : ''}`

const send: AnnotationFetch = (path, init) => fetch(path, init)

const parseView = (value: unknown) => viewpointResponseSchema.parse(value).viewpoint

/** The mark's view: the one named, or its newest. */
export function readViewpoint(
  documentId: string,
  annotationId: string,
  viewpointId?: string,
  run: AnnotationFetch = send
): Promise<ViewpointView> {
  const path = `${viewpointPath(documentId, annotationId)}${viewpointId ? `?id=${encodeURIComponent(viewpointId)}` : ''}`
  return request(run, path, { method: 'GET' }, parseView)
}

export function addSnapshot(
  documentId: string,
  annotationId: string,
  picture: Blob,
  run: AnnotationFetch = send
): Promise<ViewpointView> {
  const form = new FormData()
  form.append('file', picture, 'snapshot.jpg')
  return request(
    run,
    `${viewpointPath(documentId, annotationId)}/snapshot`,
    { method: 'PUT', body: form },
    parseView
  )
}

/** What a mark is about: the elements picked when it was set, and the one its pin stands on. */
export const markElements = ({ components, pin }: Pick<ViewpointView, 'components' | 'pin'>): string[] => [
  ...new Set([...components.selection, ...(pin?.globalId ? [pin.globalId] : [])]),
]
