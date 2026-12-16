'use client'

import { useEffect, useRef } from 'react'
import type { MeshData } from '@ifc-lite/geometry'
import { capturePosthogException } from '@/lib/analytics/posthog'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { isVolume } from '../lib/plan-cut'
import { planToWorld, type PlanExport } from '../lib/plan-export'
import { frameOf } from '../lib/render-frame'

/** Draws the Grundriss the viewer shows as a plan drawing, cut and projection, and hands it back as DXF. */
export function usePlanExport(
  rendererRef: { current: RendererLike | null },
  request: PlanExport | undefined,
  cutMetres: number | null,
  hidden: ReadonlySet<number> | null | undefined
): void {
  const answered = useRef(0)
  useEffect(() => {
    if (!request || request.nonce === 0 || request.nonce === answered.current) return
    answered.current = request.nonce
    const renderer = rendererRef.current
    if (!renderer || cutMetres === null) return request.onPlan(null)
    const meshes: MeshData[] = []
    renderer.getScene().forEachMeshData((mesh) => {
      if (!hidden?.has(mesh.expressId) && !isVolume(mesh.ifcType)) meshes.push(mesh)
    })
    void import('@ifc-lite/drawing-2d')
      .then(async ({ exportToDXF, generateFloorPlan }) => {
        const drawing = await generateFloorPlan(meshes, cutMetres, { useGPU: false, includeHiddenLines: false })
        return exportToDXF(drawing, { coordinateTransform: planToWorld(frameOf(renderer), cutMetres), showHiddenLines: false })
      })
      .then(request.onPlan, (error: unknown) => {
        capturePosthogException(error, { source: 'ifc-viewer-plan-export' })
        request.onPlan(null)
      })
  }, [rendererRef, request, cutMetres, hidden])
}
