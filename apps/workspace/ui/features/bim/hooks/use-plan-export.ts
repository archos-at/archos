'use client'

import { useEffect, useRef } from 'react'
import { capturePosthogException } from '@/lib/analytics/posthog'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import type { BimViewerElement } from '../lib/model-index'
import { drawPlan, drawSection } from '../lib/plan-drawing'
import { clearSpot, labelObstacles } from '../lib/plan-label-spot'
import type { Line2D } from '@ifc-lite/drawing-2d'
import { planRoomLabels, planToWorld, sectionToWorld, type PlanExport, type PlanRoomLabel } from '../lib/plan-export'
import type { PlanOpenings } from '../lib/plan-openings'
import { frameOf } from '../lib/render-frame'
import type { RoomStamp } from '../lib/room-stamps'
import type { BimSection } from '../lib/viewer-camera'

const ROOM_NAME_METRES = 0.25
const ROOM_AREA_METRES = 0.2

const CHARACTER_EM = 0.6

function roomTexts(rooms: readonly PlanRoomLabel[], obstacles: readonly Line2D[]) {
  return rooms.flatMap(({ name, area, at: middle, span }) => {
    const width = Math.max(name.length * ROOM_NAME_METRES, (area?.length ?? 0) * ROOM_AREA_METRES) * CHARACTER_EM
    const at = clearSpot(middle, span, { width, height: ROOM_NAME_METRES + ROOM_AREA_METRES + 0.1 }, obstacles)
    return [
    { position: { x: at.x, y: at.y - 0.05 }, text: name, height: ROOM_NAME_METRES, hAlign: 'center' as const, vAlign: 'bottom' as const },
    ...(area ? [{ position: { x: at.x, y: at.y + 0.05 }, text: area, height: ROOM_AREA_METRES, hAlign: 'center' as const, vAlign: 'top' as const }] : []),
    ]
  })
}

/** Hands the Grundriss the viewer shows back as DXF or PDF with its rooms named, or the Schnitt an elevation cuts. */
export function usePlanExport({
  rendererRef,
  openingsRef,
  request,
  cut,
  hidden,
  isolated,
  rooms,
  elements,
}: {
  rendererRef: { current: RendererLike | null }
  openingsRef: { current: PlanOpenings | null }
  request: PlanExport | undefined
  cut: BimSection | null
  hidden: ReadonlySet<number> | null | undefined
  isolated?: ReadonlySet<number> | null
  rooms: readonly RoomStamp[]
  elements: readonly BimViewerElement[]
}): void {
  const answered = useRef(0)
  useEffect(() => {
    if (!request || request.nonce === 0 || request.nonce === answered.current) return
    answered.current = request.nonce
    const renderer = rendererRef.current
    if (!renderer || cut === null) return request.onPlan(null)
    const { axis, atMetres, flipped } = cut
    const scene = renderer.getScene()
    const labels = axis ? [] : planRoomLabels(rooms, elements, (id) => scene.getEntityBoundingBox(id), atMetres, hidden)
    const drawn = axis ? drawSection(renderer, { axis, atMetres, flipped }, { hidden, isolated }) : drawPlan(renderer, atMetres, { hidden, isolated }, openingsRef.current)
    void drawn
      .then(async (drawing) => {
        if (request.format === 'pdf') {
          const { planPdf } = await import('../lib/plan-pdf')
          return new Blob([new Uint8Array(await planPdf(drawing, request.title, labels))], { type: 'application/pdf' })
        }
        const { encodeDxfCp1252, exportToDXF } = await import('@ifc-lite/drawing-2d')
        const dxf = exportToDXF(drawing, {
          coordinateTransform: axis ? sectionToWorld(frameOf(renderer), { axis, atMetres, flipped }) : planToWorld(frameOf(renderer), atMetres),
          showHiddenLines: false,
          textLayers: labels.length > 0 ? [{ name: 'IFC-ROOMS', color: '#000000', texts: roomTexts(labels, labelObstacles(drawing)) }] : [],
        })
        return new Blob([new Uint8Array(encodeDxfCp1252(dxf).bytes)], { type: 'application/dxf' })
      })
      .then(request.onPlan, (error: unknown) => {
        capturePosthogException(error, { source: 'ifc-viewer-plan-export' })
        request.onPlan(null)
      })
  }, [rendererRef, openingsRef, request, cut, hidden, isolated, rooms, elements])
}
