import 'server-only'
import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { annotationViewpoints } from '@/lib/db/schema/annotation-viewpoints'
import { bimModels } from '@/lib/db/schema/bim'
import { documents } from '@/lib/db/schema/documents'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { framedView } from './view-place'
import { EMPTY_COMPONENTS } from './viewpoint-wire'

const PAGE = 100
const DEFAULT_DEADLINE_MS = 15 * 60 * 1000

export interface FrameViewsResult {
  views: number
  framed: number
  unframed: number
  failed: number
  complete: boolean
}

interface CameraLessView {
  id: string
  organizationId: string
  selectionIds: string[]
  modelId: string | null
  storageKey: string
  storageBucket: string | null
}

async function cameraLessPage(afterId: string | null): Promise<CameraLessView[]> {
  return withPlatformAccess('frame views without a camera: give every stored view of a model its camera, across organizations', () =>
    getDb()
      .select({
        id: annotationViewpoints.id,
        organizationId: annotationViewpoints.organizationId,
        selectionIds: annotationViewpoints.selectionIds,
        modelId: bimModels.id,
        storageKey: documents.storageKey,
        storageBucket: documents.storageBucket,
      })
      .from(annotationViewpoints)
      .innerJoin(documents, eq(documents.id, annotationViewpoints.documentId))
      .leftJoin(bimModels, eq(bimModels.documentId, annotationViewpoints.documentId))
      .where(and(isNull(annotationViewpoints.camera), afterId ? gt(annotationViewpoints.id, afterId) : undefined))
      .orderBy(asc(annotationViewpoints.id))
      .limit(PAGE)
  )
}

async function frameOne(view: CameraLessView): Promise<'framed' | 'unframed'> {
  if (!view.modelId) return 'unframed'
  const source = { modelId: view.modelId, organizationId: view.organizationId, storageKey: view.storageKey, storageBucket: view.storageBucket }
  const placed = await framedView(source, { camera: null, clippingPlanes: [], components: { ...EMPTY_COMPONENTS, selection: view.selectionIds }, pin: null })
  if (!placed) return 'unframed'
  await withTenant({ organizationId: view.organizationId }, () =>
    getDb()
      .update(annotationViewpoints)
      .set({ camera: placed.camera })
      .where(and(eq(annotationViewpoints.id, view.id), eq(annotationViewpoints.organizationId, view.organizationId), isNull(annotationViewpoints.camera)))
  )
  return 'framed'
}

export async function frameCameraLessViews(options: { deadlineMs?: number } = {}): Promise<FrameViewsResult> {
  const deadline = Date.now() + (options.deadlineMs ?? DEFAULT_DEADLINE_MS)
  const result: FrameViewsResult = { views: 0, framed: 0, unframed: 0, failed: 0, complete: false }
  let afterId: string | null = null
  for (;;) {
    if (Date.now() >= deadline) return result
    const page = await cameraLessPage(afterId)
    for (const view of page) {
      result.views += 1
      try {
        result[await frameOne(view)] += 1
      } catch (error) {
        result.failed += 1
        console.error('[frame_camera_less_views] a view was not framed:', view.id, error)
      }
    }
    if (page.length < PAGE) {
      result.complete = true
      return result
    }
    afterId = page[page.length - 1].id
  }
}
