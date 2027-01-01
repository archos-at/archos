import type { MeshData } from '@ifc-lite/geometry'
import type { Camera, Renderer, SceneContents } from '@ifc-lite/renderer'
import { capturePosthogException } from '@/lib/analytics/posthog'

export type RendererLike = Pick<
  Renderer,
  | 'init'
  | 'addMeshes'
  | 'fitToView'
  | 'render'
  | 'renderWithResult'
  | 'destroy'
  | 'pick'
  | 'pickRect'
  | 'raycastScene'
  | 'onDeviceLost'
  | 'getModelBounds'
  | 'setModelBounds'
  | 'getGPUDevice'
  | 'getPipeline'
  | 'captureScreenshot'
  | 'enableQuantizedBatches'
  | 'setOverlayTheme'
  | 'consumeRenderRequest'
  | 'uploadSection2DOverlay'
  | 'clearSection2DOverlay'
  | 'setLineOverlay'
  | 'getFrameStats'
  | 'onPersistentRenderDegradation'
> & {
  getCamera(): CameraLike
  getScene(): SceneLike
}

export type CameraLike = Pick<
  Camera,
  | 'orbit'
  | 'pan'
  | 'zoom'
  | 'update'
  | 'setOrbitCenter'
  | 'frameBounds'
  | 'zoomExtent'
  | 'setPresetView'
  | 'resetPresetTracking'
  | 'setProjectionMode'
  | 'fitBoundsAdaptive'
  | 'setLensShift'
  | 'getLensShift'
  | 'animateTo'
  | 'animateToWithUp'
  | 'getAspect'
  | 'setAspect'
  | 'stopInertia'
  | 'setSceneBounds'
  | 'projectToScreen'
  | 'setPosition'
  | 'setTarget'
  | 'setUp'
  | 'getPosition'
  | 'getTarget'
  | 'getUp'
  | 'getFOV'
  | 'getDistance'
  | 'getProjectionMode'
  | 'getOrthoSize'
  | 'setPosition'
  | 'setTarget'
  | 'setUp'
  | 'setFOV'
  | 'setOrthoSize'
  | 'enableFirstPersonMode'
  | 'moveFirstPerson'
>

export type SceneLike = Pick<
  SceneContents,
  | 'clear'
  | 'setColorOverrides'
  | 'clearColorOverrides'
  | 'getEntityBoundingBox'
  | 'setLodBuildsEnabled'
  | 'finalizeStreamingAsync'
  | 'forEachMeshData'
  | 'getResidentGpuBytes'
>

export const HOVER_BUDGET_MS = 24

export const KEY_ORBIT_PX = 24
export const KEY_PAN_PX = 32

export function modelBoundsMetres(
  renderer: RendererLike | null
): { minMetres: number; maxMetres: number } | null {
  const bounds = renderer?.getModelBounds()
  if (!bounds) return null
  if (!Number.isFinite(bounds.min.y) || !Number.isFinite(bounds.max.y)) return null
  return { minMetres: bounds.min.y, maxMetres: bounds.max.y }
}

export function guardedKernel() {
  let kernel: { dispose(): void } | null = null
  let released = false
  const release = () => {
    released = true
    const held = kernel
    kernel = null
    try {
      held?.dispose()
    } catch (error) {
      capturePosthogException(error, { source: 'ifc-viewer-dispose' })
    }
  }
  return {
    hold(next: { dispose(): void }) {
      kernel = next
      if (released) release()
    },
    release,
  }
}

export function allMeshes(renderer: RendererLike): MeshData[] {
  const meshes: MeshData[] = []
  renderer.getScene().forEachMeshData((mesh) => meshes.push(mesh))
  return meshes
}
