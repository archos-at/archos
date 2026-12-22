import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MeshData } from '@ifc-lite/geometry'
import { capturePosthogException } from '@/lib/analytics/posthog'
import { cutPercent } from '../lib/viewer-camera'
import { capPolygons, meshesAcross, recededColours, type CutVisibility } from '../lib/plan-cut'
import { observeViewerTheme, readViewerTheme, type ViewerTheme } from '../lib/viewer-scene'
import type { Rgba } from '../lib/model-index'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { axisOf, extentOf, rendererAxis, type CutAxis } from '../lib/section-axis'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'

type DrawingModule = typeof import('@ifc-lite/drawing-2d')

interface CutRequest {
  renderer: RendererLike
  atMetres: number
  flipped: boolean
  axis: CutAxis
  theme: ViewerTheme
  visibility: CutVisibility
}

function allMeshes(renderer: RendererLike): MeshData[] {
  const meshes: MeshData[] = []
  renderer.getScene().forEachMeshData((mesh) => meshes.push(mesh))
  return meshes
}

/** The renderer only clips: the cut faces it fills are the polygons drawing-2d's cutter traces through the meshes. */
export function useIfcViewerCut(viewer: IfcViewerState & IfcViewerFrame) {
  const { drawnVersion, hiddenExpressIds, isolatedExpressIds, ready, rendererRef, requestFrame, section } = viewer
  const [theme, setTheme] = useState<ViewerTheme>(readViewerTheme)
  useEffect(() => observeViewerTheme(setTheme), [])

  const drawingRef = useRef<Promise<DrawingModule> | null>(null)
  const wantedRef = useRef<CutRequest | null>(null)
  const busyRef = useRef(false)
  const cappedRef = useRef<RendererLike | null>(null)
  const atMetres = section?.atMetres ?? null
  const flipped = section?.flipped ?? false
  const axis = section ? axisOf(section) : 'y'

  const cutNewestHeight = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      for (let request = wantedRef.current; request; request = wantedRef.current) {
        const { renderer } = request
        const drawing = (drawingRef.current ??= import('@ifc-lite/drawing-2d'))
        const { cutMeshesStreaming } = await drawing
        const across = meshesAcross(allMeshes(renderer), request.axis, request.atMetres, request.visibility)
        const cut = await cutMeshesStreaming(
          across,
          { axis: request.axis, position: request.atMetres, flipped: request.flipped },
          { yieldIntervalMs: 8 }
        )
        if (rendererRef.current === renderer && wantedRef.current !== null) {
          const bounds = extentOf(renderer.getModelBounds(), request.axis)
          renderer.uploadSection2DOverlay(
            capPolygons(cut.polygons, request.theme),
            [],
            rendererAxis(request.axis),
            cutPercent(request.atMetres, bounds),
            bounds ? { min: bounds.minMetres, max: bounds.maxMetres } : undefined,
            request.flipped
          )
          cappedRef.current = renderer
          requestFrame()
        }
        if (wantedRef.current === request) wantedRef.current = null
      }
    } catch (error) {
      wantedRef.current = null
      capturePosthogException(error, { source: 'ifc-viewer-cut' })
    } finally {
      busyRef.current = false
    }
  }, [requestFrame])

  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer || !ready) return
    if (atMetres === null) {
      wantedRef.current = null
      if (cappedRef.current !== renderer) return
      cappedRef.current = null
      renderer.clearSection2DOverlay()
      requestFrame()
      return
    }
    wantedRef.current = {
      renderer,
      atMetres,
      flipped,
      axis,
      theme,
      visibility: { hidden: hiddenExpressIds, isolated: isolatedExpressIds },
    }
    void cutNewestHeight()
  }, [atMetres, flipped, axis, hiddenExpressIds, isolatedExpressIds, cutNewestHeight, drawnVersion, ready, requestFrame, theme])

  const cutting = atMetres !== null
  const receded = useMemo((): Map<number, Rgba> | null => {
    const renderer = rendererRef.current
    if (!renderer || !ready || !cutting) return null
    try {
      return recededColours(allMeshes(renderer), theme)
    } catch (error) {
      capturePosthogException(error, { source: 'ifc-viewer-recede' })
      return null
    }
  }, [cutting, drawnVersion, ready, theme])

  return { receded }
}

export type IfcViewerCut = ReturnType<typeof useIfcViewerCut>
