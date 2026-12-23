import { capturePosthogException } from '@/lib/analytics/posthog'
import { useCallback, useEffect, useRef } from 'react'
import { cameraMoveDuration } from '../lib/reduced-motion'
import { boundsCentre, framedBounds, keptBySection, rendererPreset } from '../lib/viewer-camera'
import { captureFrameOptions } from '../lib/viewer-performance'
import { allMeshes, modelBoundsMetres, type CameraLike, type RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { storeyBaseOf } from '../lib/render-frame'
import { buildingDrawn, isAlignment, lookingDownOnto, overviewOnto, PICKED_ELEMENT_PADDING } from '../lib/element-framing'
import {
  fitInFreeSpan,
  freeSpanOf,
  presetScreenRight,
  screenRightOf,
  snugForDrawing,
  type Cover,
} from '../lib/free-span'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'

export function freeSpanAround(canvas: HTMLCanvasElement | null) {
  const stage = canvas?.getBoundingClientRect()
  if (!canvas || !stage) return freeSpanOf({ left: 0, width: 0 }, [])
  const root = canvas.closest('[data-testid="model-view"]') ?? canvas.parentElement
  const covers: Cover[] = Array.from(
    root?.querySelectorAll<HTMLElement>('[data-viewer-cover]') ?? [],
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

export function useIfcViewerCamera(viewer: IfcViewerState & IfcViewerFrame) {
  const {
    canvasRef,
    captureNonce,
    drawnVersion,
    fitNonce,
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
    selectedExpressId,
    view,
    viewNonce,
    zoomToSelection,
  } = viewer
  const fitModel = useCallback(() => {
    const renderer = rendererRef.current
    if (!renderer) return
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
    renderer.getCamera().setLensShift(fit?.lensShiftX ?? 0, 0)
    if (preset !== null) {
      renderer.getCamera().resetPresetTracking()
      renderer.getCamera().setPresetView(preset, bounds ?? undefined)
    } else if (bounds) {
      const camera = renderer.getCamera()
      if (isAlignment(bounds)) inFreeAspect(camera, fit?.aspectShare ?? 1, () => camera.fitBoundsAdaptive(bounds, { animate: true }))
      else {
        const pose = overviewOnto(bounds, camera.getFOV(), camera.getAspect() * (fit?.aspectShare ?? 1))
        void camera.animateToWithUp(pose.position, pose.target, { x: 0, y: 1, z: 0 }, cameraMoveDuration())
      }
    } else {
      renderer.fitToView()
    }
    runCameraLoop()
  }, [runCameraLoop, view, canvasRef])

  const fittedRef = useRef(fitNonce)
  useEffect(() => {
    if (!ready || fitNonce === fittedRef.current) return
    fittedRef.current = fitNonce
    fitModel()
  }, [fitNonce, ready, fitModel])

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
      const camera = renderer.getCamera()
      runCameraLoop()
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
        const fit = fitInFreeSpan(box, span, null)
        camera.setLensShift(fit.lensShiftX, 0)
        const pose = lookingDownOnto(fit.box, from, camera.getFOV(), camera.getAspect() * fit.aspectShare)
        framed = camera.animateTo(pose.position, pose.target, cameraMoveDuration())
      }
      void framed
        .then(() => requestFrame())
        .catch((error: unknown) =>
          capturePosthogException(error, { source: 'ifc-viewer-zoom-to-selection' })
        )
    },
    [requestFrame, runCameraLoop, canvasRef]
  )

  useEffect(() => {
    if (!ready || !zoomToSelection || selectedExpressId === null) return
    frameElement(selectedExpressId)
  }, [selectedExpressId, zoomToSelection, ready, frameElement])

  const focusedRef = useRef(focusNonce)
  useEffect(() => {
    if (!ready || focusNonce === focusedRef.current) return
    focusedRef.current = focusNonce
    if (selectedExpressId !== null) frameElement(selectedExpressId)
  }, [focusNonce, selectedExpressId, ready, frameElement])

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

  useEffect(() => {
    if (!ready) return
    rendererRef.current
      ?.getCamera()
      .setProjectionMode(orthographic ? 'orthographic' : 'perspective')
    requestFrame()
  }, [orthographic, ready, requestFrame])

  useEffect(() => {
    if (!ready) return
    const keepLoadFit = rendererPreset(view) === null && fittedOnLoadRef.current && !framedRef.current && !buildingOnStage(rendererRef.current)
    fittedOnLoadRef.current = false
    if (!keepLoadFit) fitModel()
  }, [view, viewNonce, ready, fitModel])

  useEffect(() => {
    if (ready) requestFrame()
  }, [section, ready, requestFrame])

  return {
    fitModel,
    frameElement,
    fittedRef,
    capturedRef,
  }
}

export type IfcViewerCamera = ReturnType<typeof useIfcViewerCamera>
