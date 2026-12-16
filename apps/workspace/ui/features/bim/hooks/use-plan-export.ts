'use client'

import { useEffect, useRef } from 'react'
import { capturePosthogException } from '@/lib/analytics/posthog'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { drawPlan } from '../lib/plan-drawing'
import { planToWorld, type PlanExport } from '../lib/plan-export'
import type { PlanOpenings } from '../lib/plan-openings'
import { frameOf } from '../lib/render-frame'

/** Hands the Grundriss the viewer shows back as DXF or PDF. */
export function usePlanExport(
  rendererRef: { current: RendererLike | null },
  openingsRef: { current: PlanOpenings | null },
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
    void drawPlan(renderer, cutMetres, hidden, openingsRef.current)
      .then(async (drawing) => {
        if (request.format === 'pdf') {
          const { planPdf } = await import('../lib/plan-pdf')
          return new Blob([new Uint8Array(await planPdf(drawing, request.title))], { type: 'application/pdf' })
        }
        const { exportToDXF } = await import('@ifc-lite/drawing-2d')
        const dxf = exportToDXF(drawing, { coordinateTransform: planToWorld(frameOf(renderer), cutMetres), showHiddenLines: false })
        return new Blob([dxf], { type: 'application/dxf' })
      })
      .then(request.onPlan, (error: unknown) => {
        capturePosthogException(error, { source: 'ifc-viewer-plan-export' })
        request.onPlan(null)
      })
  }, [rendererRef, openingsRef, request, cutMetres, hidden])
}
