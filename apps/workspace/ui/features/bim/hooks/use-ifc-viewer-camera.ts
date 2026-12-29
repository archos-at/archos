import { capturePosthogException } from '@/lib/analytics/posthog'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { cameraMoveDuration } from '../lib/reduced-motion'
import { boundsCentre, framedBounds, keptBySection, rendererPreset } from '../lib/viewer-camera'
import { captureFrameOptions } from '../lib/viewer-performance'
import { allMeshes, modelBoundsMetres, type CameraLike, type RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { storeyBaseOf } from '../lib/render-frame'
import { buildingDrawn, isAlignment, lookingDownOnto, overviewOnto, PICKED_ELEMENT_PADDING, sceneAround } from '../lib/element-framing'
import {
  fitInFreeSpan,
  freeSpanOf,
  presetScreenRight,
  RENDERER_ZOOM_EXTENT_PADDING,
  screenRightOf,
  snugForDrawing,
  type Cover,
} from '../lib/free-span'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'
import { standoffAsLargeAsParallel, steppedForLens } from '../lib/camera-flight'
import type { StageGlide } from './use-stage-glide'
import type { Vec3 } from '../lib/viewpoint'
import type { WorldBox } from '@/lib/annotations/view-frame'

type Preset = NonNullable<ReturnType<typeof rendererPreset>>

const PRESET_STANCE: Record<Preset, { from: Vec3; up: Vec3 }> = {
  top: { from: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: -1 } },
  front: { from: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } },
  back: { from: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 } },
  left: { from: { x: -1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } },
  right: { from: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } },
}

/** The renderer only tweens to its presets; this stands in the same pose at once. */
export function standOnPreset(camera: Pick<CameraLike, 'animateToWithUp' | 'frameBounds'>, preset: Preset, box: WorldBox): void {
  const centre = boundsCentre(box)
  const { from, up } = PRESET_STANCE[preset]
  void camera.animateToWithUp({ x: centre.x + from.x, y: centre.y + from.y, z: centre.z + from.z }, centre, up, 0)
  void camera.frameBounds(box.min, box.max, 0, RENDERER_ZOOM_EXTENT_PADDING)
}

function stepOutOfTheLens(camera: CameraLike): void {
  const { x: lensShiftX } = camera.getLensShift()
  if (!lensShiftX) return
  const pose = { position: camera.getPosition(), target: camera.getTarget(), up: camera.getUp() }
  const { position, target } = steppedForLens(pose, camera.getOrthoSize() * camera.getAspect(), lensShiftX)
  camera.setTarget(target.x, target.y, target.z)
  camera.setPosition(position.x, position.y, position.z)
  camera.setLensShift(0, 0)
}

const poseOf = (camera: CameraLike): string => JSON.stringify([camera.getPosition(), camera.getTarget(), camera.getOrthoSize()])

/** Where a fit left a parallel view, and on how large a stage. */
interface HeldFit {
  pose: string
  width: number
  height: number
}

export function freeSpanAround(canvas: HTMLCanvasElement | null) {
  const stage = canvas?.getBoundingClientRect()
  if (!canvas || !stage) return freeSpanOf({ left: 0, width: 0 }, [])
  const root = canvas.closest('[data-testid="model-view"]') ?? canvas.parentElement
  const covers: Cover[] = Array.from(
    Array.from(root?.querySelectorAll<HTMLElement>('[data-viewer-cover]') ?? []).filter((element) => element.offsetWidth > 0),
    (element) => {
      const rects = [element, ...element.querySelectorAll('[data-rail-beside]')].map((part) => part.getBoundingClientRect())
      return {
        side: element.dataset.viewerCover === 'left' ? 'left' : 'right',
        left: Math.min(...rects.map((rect) => rect.left)),
        right: Math.max(...rects.map((rect) => rect.right)),
      }
    }
  )
  return freeSpanOf({ left: stage.left, width: stage.width }, covers)
}

/** A new view that arrives with a fit replaces it instead of cutting its flight short. */
const VIEW_FOLLOWS_MS = 40

function inFreeAspect(camera: CameraLike, share: number, fit: () => void): void {
  const aspect = camera.getAspect()
  camera.setAspect(aspect * share)
  try {
    fit()
  } finally {
    camera.setAspect(aspect)
  }
}

const buildingOnStage = (renderer: RendererLike | null): ReadonlySet<number> | null => renderer && buildingDrawn(allMeshes(renderer))

export function useIfcViewerCamera(viewer: IfcViewerState & StageGlide & IfcViewerFrame) {
  const {
    afterLead,
    canvasRef,
    captureNonce,
    drawFrame,
    drawnVersion,
    endFlight,
    fitNonce,
    flyTo,
    glides,
    fittedOnLoadRef,
    focusNonce,
    frameOptions,
    framedRef,
    onBoundsRef,
    onCaptureRef,
    orthographic,
    ready,
    rendererRef,
    requestFrame,
    runCameraLoop,
    section,
    sectionRef,
    shiftLens,
    selectedExpressId,
    veiled,
    view,
    viewNonce,
    zoomToSelection,
  } = viewer
  const glidesRef = useRef(glides)
  glidesRef.current = glides
  const heldRef = useRef<HeldFit | null>(null)
  const holdFit = useCallback(() => {
    const camera = rendererRef.current?.getCamera()
    const canvas = canvasRef.current
    if (camera && canvas) heldRef.current = { pose: poseOf(camera), width: canvas.clientWidth, height: canvas.clientHeight }
  }, [canvasRef, rendererRef])
  const fitModel = useCallback((atOnce = false) => {
    const renderer = rendererRef.current
    if (!renderer) return
    endFlight()
    heldRef.current = null
    const scene = renderer.getScene()
    const whole = keptBySection(
      framedBounds(renderer.getModelBounds(), framedRef.current ?? buildingOnStage(renderer), (id) => scene.getEntityBoundingBox(id)),
      sectionRef.current
    )
    const preset = rendererPreset(view)
    const fit = whole
      ? fitInFreeSpan(
          preset === null ? whole : snugForDrawing(whole),
          freeSpanAround(canvasRef.current),
          preset === null ? null : presetScreenRight(preset)
        )
      : null
    const bounds = fit?.box ?? whole
    if (atOnce) renderer.getCamera().setLensShift(fit?.lensShiftX ?? 0, 0)
    shiftLens(renderer, fit?.lensShiftX ?? 0)
    if (preset !== null) {
      const camera = renderer.getCamera()
      camera.resetPresetTracking()
      if (atOnce && bounds) {
        standOnPreset(camera, preset, bounds)
        holdFit()
      } else camera.setPresetView(preset, bounds ?? undefined)
    } else if (bounds) {
      const camera = renderer.getCamera()
      if (isAlignment(bounds)) inFreeAspect(camera, fit?.aspectShare ?? 1, () => camera.fitBoundsAdaptive(bounds, { animate: !atOnce }))
      else {
        const pose = overviewOnto(bounds, camera.getFOV(), camera.getAspect() * (fit?.aspectShare ?? 1))
        if (glidesRef.current && !atOnce) {
          flyTo(renderer, { ...pose, up: { x: 0, y: 1, z: 0 } })
          return
        }
        void camera.animateToWithUp(pose.position, pose.target, { x: 0, y: 1, z: 0 }, atOnce ? 0 : cameraMoveDuration())
      }
    } else {
      renderer.fitToView()
    }
    runCameraLoop(preset === null ? null : holdFit)
  }, [runCameraLoop, view, canvasRef, shiftLens, flyTo, endFlight, holdFit])

  const fitModelRef = useRef(fitModel)
  fitModelRef.current = fitModel
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const refitUntouched = (): void => {
      const held = heldRef.current
      const camera = rendererRef.current?.getCamera()
      const { clientWidth: width, clientHeight: height } = canvas
      if (!held || !camera || glidesRef.current || !width || !height) return
      if ((width === held.width && height === held.height) || poseOf(camera) !== held.pose) return
      camera.setAspect(width / height)
      fitModelRef.current(true)
    }
    const observer = new ResizeObserver(() => {
      refitUntouched()
      drawFrame(false)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [drawFrame, canvasRef, rendererRef])

  const fittedRef = useRef(fitNonce)
  useEffect(() => {
    if (!ready || fitNonce === fittedRef.current) return
    fittedRef.current = fitNonce
    afterLead(fitModel, glidesRef.current ? VIEW_FOLLOWS_MS : 0)
  }, [fitNonce, ready, fitModel, afterLead])

  const capturedRef = useRef(captureNonce)
  useEffect(() => {
    if (!ready || captureNonce === capturedRef.current) return
    capturedRef.current = captureNonce
    const renderer = rendererRef.current
    if (!renderer) return
    let cancelled = false
    const run = async () => {
      try {
        renderer.render({
          ...frameOptions(),
          ...captureFrameOptions(),
        })
        const png = await renderer.captureScreenshot()
        if (!cancelled) onCaptureRef.current?.(png)
      } catch {
        if (!cancelled) onCaptureRef.current?.(null)
      }
      if (!cancelled) requestFrame()
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [captureNonce, ready, requestFrame, frameOptions])

  const frameElement = useCallback(
    (expressId: number) => {
      const renderer = rendererRef.current
      if (!renderer) return
      const box = renderer.getScene().getEntityBoundingBox(expressId)
      if (!box) return
      endFlight()
      const camera = renderer.getCamera()
      const span = freeSpanAround(canvasRef.current)
      const from = { position: camera.getPosition(), target: camera.getTarget() }
      let framed: Promise<void>
      if (camera.getProjectionMode() === 'orthographic') {
        const across = screenRightOf(from.position, from.target, camera.getUp())
        const fit = fitInFreeSpan(box, span, across, PICKED_ELEMENT_PADDING)
        framed = camera.frameBounds(
          fit.box.min,
          fit.box.max,
          cameraMoveDuration(),
          PICKED_ELEMENT_PADDING
        )
      } else {
        const scene = sceneAround(box, keptBySection(renderer.getModelBounds(), sectionRef.current))
        const fit = fitInFreeSpan(scene.box, span, null)
        shiftLens(renderer, fit.lensShiftX)
        const pose = lookingDownOnto(fit.box, from, camera.getFOV(), camera.getAspect() * fit.aspectShare, scene.padding)
        if (glidesRef.current) return flyTo(renderer, { ...pose, up: camera.getUp() })
        framed = camera.animateTo(pose.position, pose.target, cameraMoveDuration())
      }
      runCameraLoop()
      void framed
        .then(() => requestFrame())
        .catch((error: unknown) =>
          capturePosthogException(error, { source: 'ifc-viewer-zoom-to-selection' })
        )
    },
    [requestFrame, runCameraLoop, canvasRef, shiftLens, flyTo, endFlight]
  )

  useEffect(() => {
    if (!ready || !zoomToSelection || selectedExpressId === null) return
    afterLead(() => frameElement(selectedExpressId))
  }, [selectedExpressId, zoomToSelection, ready, frameElement, afterLead])

  const focusedRef = useRef(focusNonce)
  useEffect(() => {
    if (!ready || focusNonce === focusedRef.current) return
    focusedRef.current = focusNonce
    if (selectedExpressId !== null) afterLead(() => frameElement(selectedExpressId))
  }, [focusNonce, selectedExpressId, ready, frameElement, afterLead])

  useEffect(() => {
    if (!ready) return
    const renderer = rendererRef.current
    if (!renderer) return
    const camera = renderer.getCamera()
    if (selectedExpressId === null) {
      camera.setOrbitCenter(null)
      return
    }
    const box = renderer.getScene().getEntityBoundingBox(selectedExpressId)
    if (!box) {
      camera.setOrbitCenter(null)
      return
    }
    camera.setOrbitCenter(boundsCentre(box))
  }, [selectedExpressId, drawnVersion, ready])

  useEffect(() => {
    if (!ready) {
      onBoundsRef.current?.(null)
      return
    }
    const renderer = rendererRef.current
    const bounds = modelBoundsMetres(renderer)
    const box = renderer?.getModelBounds()
    onBoundsRef.current?.(
      bounds && renderer && box
        ? { ...bounds, storeyBaseMetres: storeyBaseOf(renderer), box: { min: { ...box.min }, max: { ...box.max } } }
        : null
    )
  }, [drawnVersion, ready])

  useLayoutEffect(() => {
    if (!ready) return
    const camera = rendererRef.current?.getCamera()
    const was = camera?.getProjectionMode()
    if (camera && glidesRef.current && !orthographic && was === 'orthographic') {
      const { x, y, z } = standoffAsLargeAsParallel({ position: camera.getPosition(), target: camera.getTarget() }, camera.getOrthoSize(), camera.getFOV())
      camera.setPosition(x, y, z)
      camera.setLensShift(0, 0)
    }
    camera?.setProjectionMode(orthographic ? 'orthographic' : 'perspective')
    if (camera && orthographic && was === 'perspective') stepOutOfTheLens(camera)
    requestFrame()
  }, [orthographic, ready, requestFrame])

  const seenRef = useRef(false)
  useEffect(() => {
    if (!ready) return
    const keepLoadFit = rendererPreset(view) === null && fittedOnLoadRef.current && !framedRef.current && !buildingOnStage(rendererRef.current)
    fittedOnLoadRef.current = false
    const atOnce = !seenRef.current
    if (!keepLoadFit) afterLead(() => fitModel(atOnce))
  }, [view, viewNonce, ready, fitModel, afterLead])
  useEffect(() => {
    seenRef.current = ready && !veiled
  }, [ready, veiled, view, viewNonce])

  useEffect(() => {
    if (ready) requestFrame()
  }, [section, ready, requestFrame])

  return {
    fitModel,
    frameElement,
  }
}

export type IfcViewerCamera = ReturnType<typeof useIfcViewerCamera>
