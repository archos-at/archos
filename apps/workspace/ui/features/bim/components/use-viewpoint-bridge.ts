'use client'

import { useEffect, useRef, type RefObject } from 'react'
import type { ViewpointPin } from '@/lib/annotations/viewpoint-wire'
import { freeSpanAround } from '../hooks/use-ifc-viewer-camera'
import { decodeInBrowser, downsizeSnapshot, pictureFrame } from '../lib/snapshot'
import { frameOf } from '../lib/render-frame'
import { boundsCentre } from '../lib/viewer-camera'
import { captureFrameOptions } from '../lib/viewer-performance'
import {
  captureViewpoint,
  restoreViewpoint,
  renderPoint,
  worldPoint,
  type CaptureState,
} from '../lib/viewpoint'
import { finalizeCapture, snapshotPlace, type ViewerBridge } from '../lib/viewpoint-bridge'
import { onCameraFrameOf } from '../lib/camera-frame'
import type { BimSection } from '../lib/viewer-camera'
import { pinPoints, placePins } from '../lib/viewpoint-pins'
import type { BimViewerElement } from '../lib/model-index'
import type { IfcViewerCanvasController } from './use-ifc-viewer-canvas-controller'
import type { RendererLike } from './ifc-viewer-canvas-helpers'

function indexElements(elements: readonly BimViewerElement[]) {
  const byExpressId = new Map<number, BimViewerElement>()
  const expressIdByGlobalId = new Map<string, number>()
  for (const element of elements) {
    byExpressId.set(element.expressId, element)
    expressIdByGlobalId.set(element.globalId, element.expressId)
  }
  return { byExpressId, expressIdByGlobalId }
}

/** On the selection's centre, else where the middle of the view meets the model. */
function capturePin(
  controller: IfcViewerCanvasController,
  renderer: RendererLike,
  byExpressId: ReadonlyMap<number, BimViewerElement>
): ViewpointPin | null {
  const frame = frameOf(renderer)
  const selected = controller.selectedRef.current
  if (selected !== null && selected !== undefined) {
    const box = renderer.getScene().getEntityBoundingBox(selected)
    const element = byExpressId.get(selected)
    if (box)
      return {
        point: worldPoint(boundsCentre(box), frame),
        ...(element ? { globalId: element.globalId } : {}),
      }
  }
  const canvas = controller.canvasRef.current
  if (!canvas) return null
  const stage = canvas.getBoundingClientRect()
  const hit = controller.raycastAt(stage.left + canvas.clientWidth / 2, stage.top + canvas.clientHeight / 2)
  if (!hit) return null
  const element = byExpressId.get(hit.intersection.expressId)
  return {
    point: worldPoint(hit.intersection.point, frame),
    ...(element ? { globalId: element.globalId } : {}),
  }
}

function captureState(
  controller: IfcViewerCanvasController,
  renderer: RendererLike,
  byExpressId: CaptureState['elementsByExpressId']
): CaptureState {
  const camera = renderer.getCamera()
  const canvas = controller.canvasRef.current
  const selected = controller.selectedRef.current
  const hidden = controller.hiddenRef.current
  const isolated = controller.isolatedRef.current
  return {
    camera: {
      position: camera.getPosition(),
      target: camera.getTarget(),
      up: camera.getUp(),
      fovRadians: camera.getFOV(),
      projection: camera.getProjectionMode(),
      orthoHalfHeight: camera.getOrthoSize(),
      aspect: canvas && canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 1,
    },
    section: controller.sectionRef.current ?? null,
    bounds: renderer.getModelBounds() ?? null,
    visibility: { hidden: new Set(hidden ?? []), isolated: isolated ? new Set(isolated) : null },
    selected: selected === null || selected === undefined ? new Set<number>() : new Set([selected]),
    frame: frameOf(renderer),
    elementsByExpressId: byExpressId,
  }
}

const heightOf = (section: BimSection | null): number => (section && !section.axis && !section.flipped ? section.atMetres : Infinity)

export function useViewpointBridge(
  controller: IfcViewerCanvasController,
  bridge: ViewerBridge | undefined,
  pinLayerRef: RefObject<HTMLDivElement | null>
): void {
  const { ready, rendererRef, requestFrame, canvasRef, elementsRef } = controller
  const bridgeRef = useRef(bridge)
  bridgeRef.current = bridge
  const controllerRef = useRef(controller)
  controllerRef.current = controller
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const captureNonce = bridge?.captureNonce ?? 0
  const capturedRef = useRef(captureNonce)
  useEffect(() => {
    if (!ready || captureNonce === capturedRef.current) return
    capturedRef.current = captureNonce
    const renderer = rendererRef.current
    if (!renderer) {
      bridgeRef.current?.onViewpoint(null)
      return
    }
    void (async () => {
      let capture = null
      try {
        const live = controllerRef.current
        const { byExpressId } = indexElements(elementsRef.current)
        const captured = captureViewpoint(captureState(live, renderer, byExpressId))
        const pin = capturePin(live, renderer, byExpressId)
        const canvas = live.canvasRef.current
        const size = { width: canvas?.clientWidth ?? 0, height: canvas?.clientHeight ?? 0 }
        const screen = pin
          ? renderer
              .getCamera()
              .projectToScreen(renderPoint(pin.point, frameOf(renderer)), size.width, size.height)
          : null
        const shows = pictureFrame(size, freeSpanAround(canvas), screen)
        const spot = screen && { x: screen.x - shows.x, y: screen.y - shows.y }
        const shown = live.frameOptions()
        renderer.render({ ...shown, ...captureFrameOptions() })
        const png = await renderer.captureScreenshot().catch(() => null)
        const snapshot = png ? await downsizeSnapshot(png, (url) => decodeInBrowser(url, { of: size, shows })) : null
        capture = finalizeCapture(captured, { pin, snapshot, place: snapshotPlace(spot, shows), boxed: Boolean(shown.clipBox) })
      } catch {
        capture = null
      }
      if (!mountedRef.current || capturedRef.current !== captureNonce) return
      bridgeRef.current?.onViewpoint(capture)
      requestFrame()
    })()
  }, [captureNonce, ready, rendererRef, elementsRef, requestFrame])

  const restore = bridge?.restore ?? null
  const restoredRef = useRef(restore?.nonce ?? 0)
  useEffect(() => {
    if (!ready || !restore || restore.nonce === restoredRef.current) return
    restoredRef.current = restore.nonce
    const renderer = rendererRef.current
    if (!renderer) return
    const camera = renderer.getCamera()
    camera.stopInertia()
    const { expressIdByGlobalId } = indexElements(elementsRef.current)
    const scene = renderer.getScene()
    const canvas = canvasRef.current
    const restored = restoreViewpoint(restore.viewpoint, camera, {
      frame: frameOf(renderer),
      expressIdByGlobalId,
      boxOf: (id) => scene.getEntityBoundingBox(id),
      aspect: canvas && canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : undefined,
    })
    requestFrame()
    bridgeRef.current?.onRestored(restored)
  }, [restore, ready, rendererRef, elementsRef, canvasRef, requestFrame])

  const pins = bridge?.pins
  const pointsRef = useRef<{ at: (cutAt: number) => ReturnType<typeof pinPoints>; cutAt: number; points: ReturnType<typeof pinPoints> } | null>(null)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    return onCameraFrameOf(canvas, ({ project }) => {
      const layer = pinLayerRef.current
      const held = pointsRef.current
      const cutAt = heightOf(controllerRef.current.shownSectionRef.current)
      if (held && held.cutAt !== cutAt) Object.assign(held, { cutAt, points: held.at(cutAt) })
      if (layer && project) placePins(layer, held?.points ?? new Map(), project, { width: canvas.clientWidth, height: canvas.clientHeight })
    })
  }, [canvasRef, pinLayerRef])
  useEffect(() => {
    const renderer = rendererRef.current
    if (!ready || !renderer || !pins) {
      pointsRef.current = null
      return
    }
    const { expressIdByGlobalId } = indexElements(elementsRef.current)
    const scene = renderer.getScene()
    const boxOf = (globalId: string) => {
      const id = expressIdByGlobalId.get(globalId)
      return id === undefined ? null : scene.getEntityBoundingBox(id)
    }
    const at = (cutAt: number) => pinPoints(pins, frameOf(renderer), boxOf, cutAt)
    const cutAt = heightOf(controllerRef.current.shownSectionRef.current)
    pointsRef.current = { at, cutAt, points: at(cutAt) }
    requestFrame()
  }, [pins, ready, rendererRef, elementsRef, requestFrame])
}
