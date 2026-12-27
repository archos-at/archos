import { useEffect } from 'react'
import type { MeshData } from '@ifc-lite/geometry'
import { totalYupOffset } from '@ifc-lite/geometry/world-frame'
import { capturePosthogException } from '@/lib/analytics/posthog'
import { guardedKernel, type RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { runExclusive } from '../lib/geometry-queue'
import { ModelDownloadError } from '../lib/load-failure'
import { unwrapModelSource } from '../lib/model-source'
import { placedMeshes } from '../lib/placed-meshes'
import { axesInRenderFrame, hasGrid, type AxisLine } from '../lib/plan-axes'
import { planOpeningsOf, type PlanOpenings } from '../lib/plan-openings'
import { copyFrame, frameOf, noteGeometryEvent } from '../lib/render-frame'
import { trueNorthOf, type TrueNorth } from '../lib/true-north'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'
import type { IfcViewerState } from './use-ifc-viewer-state'

interface ReadVersion {
  meshes: MeshData[]
  frame: object
  axes: readonly AxisLine[]
  openings: PlanOpenings | null
  north: TrueNorth | null
}

async function readVersion(url: string, signal: AbortSignal): Promise<ReadVersion> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new ModelDownloadError(response.status)
  const buffer = await unwrapModelSource(new Uint8Array(await response.arrayBuffer()))
  return runExclusive(signal, async () => {
    const { GeometryProcessor } = await import('@ifc-lite/geometry')
    const kernel = guardedKernel()
    try {
      const geometry = new GeometryProcessor()
      await geometry.init()
      kernel.hold(geometry)
      const meshes: MeshData[] = []
      const frame = {}
      for await (const event of geometry.processAdaptive(buffer)) {
        signal.throwIfAborted()
        noteGeometryEvent(frame, event)
        if (event.type === 'batch') meshes.push(...placedMeshes(event.meshes))
      }
      const lines = hasGrid(buffer) ? (geometry.parseGridAxes(buffer, { x: 0, y: 0, z: 0, needsShift: false }) ?? []) : []
      return {
        meshes,
        frame,
        axes: axesInRenderFrame(lines, totalYupOffset(frameOf(frame))),
        openings: planOpeningsOf(buffer),
        north: trueNorthOf(buffer),
      }
    } finally {
      kernel.release()
    }
  })
}

function boundsFrom({ positions, origin = [0, 0, 0] }: MeshData) {
  const [x, y, z] = [0, 1, 2].map((axis) => positions[axis] + origin[axis])
  return { min: { x, y, z }, max: { x, y, z } }
}

function replaceDrawn(renderer: RendererLike, next: ReadVersion): void {
  const before = totalYupOffset(frameOf(renderer))
  renderer.getScene().clear()
  const first = next.meshes.find((mesh) => mesh.positions.length > 0)
  if (first) renderer.setModelBounds(boundsFrom(first))
  renderer.addMeshes(next.meshes, true)
  copyFrame(next.frame, renderer)
  const after = totalYupOffset(frameOf(renderer))
  const moved = { x: before.x - after.x, y: before.y - after.y, z: before.z - after.z }
  if (moved.x === 0 && moved.y === 0 && moved.z === 0) return
  const camera = renderer.getCamera()
  const [position, target] = [camera.getPosition(), camera.getTarget()]
  camera.setPosition(position.x + moved.x, position.y + moved.y, position.z + moved.z)
  camera.setTarget(target.x + moved.x, target.y + moved.y, target.z + moved.z)
}

/** Reads a newer version beside the drawn one and puts it in its place in one step; one that cannot be read changes nothing. */
export function useIfcNewerVersion(viewer: IfcViewerState & IfcViewerFrame): void {
  const { drawnUrlRef, newerSourceUrl, onNewerFailedRef, onNewerShownRef, openingsRef, ready, rendererRef, requestFrame, setAxes, setDrawnVersion, setTrueNorth, streamingRef } = viewer

  useEffect(() => {
    if (!ready || !newerSourceUrl || newerSourceUrl === drawnUrlRef.current) return
    const controller = new AbortController()
    const { signal } = controller
    const run = async () => {
      const next = await readVersion(newerSourceUrl, signal)
      const renderer = rendererRef.current
      if (signal.aborted || !renderer) return
      streamingRef.current = true
      replaceDrawn(renderer, next)
      drawnUrlRef.current = newerSourceUrl
      openingsRef.current = next.openings
      setAxes(next.axes)
      setTrueNorth(next.north)
      setDrawnVersion((version) => version + 1)
      onNewerShownRef.current?.()
      const [device, pipeline] = [renderer.getGPUDevice(), renderer.getPipeline()]
      if (device && pipeline) await renderer.getScene().finalizeStreamingAsync(device, pipeline)
      streamingRef.current = false
      if (!signal.aborted) requestFrame()
    }
    run().catch((error: unknown) => {
      streamingRef.current = false
      if (signal.aborted) return
      onNewerFailedRef.current?.()
      capturePosthogException(error, { source: 'ifc-viewer-newer-version' })
    })
    return () => controller.abort()
  }, [newerSourceUrl, ready, requestFrame])
}
