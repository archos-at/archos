import type { NewAnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { ParsedViewpoint, ViewpointOrigin } from './viewpoint-wire'

export interface ViewpointOwner {
  organizationId: string
  documentId: string
  annotationId: string
  versionId: string | null
  createdBy: string
  origin: ViewpointOrigin
  sourceGuid?: string | null
  carriedFromId?: string | null
}

export const viewpointValues = (viewpoint: ParsedViewpoint, owner: ViewpointOwner): NewAnnotationViewpointRow => ({
  organizationId: owner.organizationId,
  documentId: owner.documentId,
  annotationId: owner.annotationId,
  versionId: owner.versionId,
  origin: owner.origin,
  sourceGuid: owner.sourceGuid ?? null,
  carriedFromId: owner.carriedFromId ?? null,
  camera: viewpoint.camera ?? null,
  clippingPlanes: viewpoint.clippingPlanes,
  selectionIds: viewpoint.components.selection,
  defaultVisibility: viewpoint.components.defaultVisibility,
  exceptionIds: viewpoint.components.exceptions,
  coloring: viewpoint.components.coloring,
  pin: viewpoint.pin ?? null,
  createdBy: owner.createdBy,
})
