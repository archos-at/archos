import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { ViewpointSummary, ViewpointView } from './viewpoint-wire'

export const viewpointSummaryOf = (row: AnnotationViewpointRow): ViewpointSummary => ({
  id: row.id,
  versionId: row.versionId,
  selectionCount: row.selectionIds.length,
  hasSection: row.clippingPlanes.length > 0,
  hasSnapshot: row.snapshotFileId !== null,
})

export const viewpointViewOf = (row: AnnotationViewpointRow): ViewpointView => ({
  id: row.id,
  annotationId: row.annotationId,
  versionId: row.versionId,
  origin: row.origin,
  camera: row.camera,
  clippingPlanes: row.clippingPlanes,
  components: {
    selection: row.selectionIds,
    defaultVisibility: row.defaultVisibility,
    exceptions: row.exceptionIds,
    coloring: row.coloring,
  },
  pin: row.pin ?? null,
  hasSnapshot: row.snapshotFileId !== null,
  createdAt: row.createdAt.toISOString(),
})
