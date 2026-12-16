'use client'

import { useEffect, useMemo, useRef, type JSX, type RefObject } from 'react'

import { onCameraFrameOf } from '../lib/camera-frame'
import { stampAt, type RoomStamp } from '../lib/room-stamps'
import type { BimViewerElement } from '../lib/model-index'
import { freeSpanAround } from '../hooks/use-ifc-viewer-camera'
import type { RendererLike } from './ifc-viewer-canvas-helpers'

const ROOM_MIN_WIDTH_PX = 56
const ROOM_MIN_HEIGHT_PX = 30

interface PlanRoomsProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  rendererRef: RefObject<RendererLike | null>
  rooms: readonly RoomStamp[]
  elements: readonly BimViewerElement[]
  cutMetres: number | null
  hidden?: ReadonlySet<number> | null
}

/** Each room the Grundriss cuts through, stamped with its name and area as a drawn plan has it. */
export function PlanRooms({ canvasRef, rendererRef, rooms, elements, cutMetres, hidden }: PlanRoomsProps): JSX.Element | null {
  const layerRef = useRef<HTMLDivElement | null>(null)
  const expressIds = useMemo(() => {
    const byGlobalId = new Map(elements.map((element) => [element.globalId, element.expressId]))
    return rooms.map((room) => byGlobalId.get(room.globalId) ?? null)
  }, [rooms, elements])

  useEffect(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    if (!canvas || !layer || rooms.length === 0 || cutMetres === null) return
    const stamps = Array.from(layer.querySelectorAll<HTMLElement>('[data-room-stamp]'))
    return onCameraFrameOf(canvas, ({ project }) => {
      const scene = rendererRef.current?.getScene()
      if (!project || !scene) return
      const span = freeSpanAround(canvas)
      const left = span.from * canvas.clientWidth
      const right = span.to * canvas.clientWidth
      expressIds.forEach((id, index) => {
        const stamp = stamps[index]
        const box = id === null || hidden?.has(id) ? null : scene.getEntityBoundingBox(id)
        const at = stampAt(box, cutMetres)
        const centre = at && project(at)
        const corner = box && project({ x: box.min.x, y: cutMetres, z: box.min.z })
        const across = box && project({ x: box.max.x, y: cutMetres, z: box.max.z })
        const roomy =
          corner && across && Math.abs(across.x - corner.x) >= ROOM_MIN_WIDTH_PX && Math.abs(across.y - corner.y) >= ROOM_MIN_HEIGHT_PX
        const shown = Boolean(centre && roomy && centre.x > left && centre.x < right)
        if (!stamp) return
        stamp.hidden = !shown
        if (shown && centre) stamp.style.transform = `translate(${centre.x}px, ${centre.y}px) translate(-50%, -50%)`
      })
    })
  }, [canvasRef, rendererRef, rooms, expressIds, cutMetres, hidden])

  if (rooms.length === 0) return null
  return (
    <div ref={layerRef} data-testid="model-plan-rooms" aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {rooms.map((room, index) => (
        <div
          key={`${room.globalId}-${index}`}
          data-room-stamp
          hidden
          className="bg-background/85 text-foreground absolute top-0 left-0 max-w-40 rounded-sm px-1.5 py-0.5 text-center text-[11px] leading-tight shadow-xs"
        >
          <div className="truncate font-medium">{room.name}</div>
          {room.area ? <div className="text-muted-foreground text-[10px] tabular-nums">{room.area}</div> : null}
        </div>
      ))}
    </div>
  )
}
