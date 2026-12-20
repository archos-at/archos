'use client'

import { useEffect, useMemo, useRef, type JSX, type RefObject } from 'react'

import { onCameraFrameOf, type CameraFrame } from '../lib/camera-frame'
import { stampAt, type RoomStamp } from '../lib/room-stamps'
import type { BimViewerElement } from '../lib/model-index'
import { freeSpanAround } from '../hooks/use-ifc-viewer-camera'
import type { RendererLike } from './ifc-viewer-canvas-helpers'
import { cn } from '@/lib/utils'
import type { Line2D } from '@ifc-lite/drawing-2d'
import { clearSpot } from '../lib/plan-label-spot'
import type { Vec3 } from '../lib/viewpoint'

const ROOM_MIN_WIDTH_PX = 56
const ROOM_MIN_HEIGHT_PX = 30
const NONE: readonly Line2D[] = []

function clearOf(stamp: HTMLElement, box: { min: Vec3; max: Vec3 }, at: Vec3, pixelsPerMetre: number, obstacles: readonly Line2D[]) {
  const size = { width: stamp.offsetWidth / pixelsPerMetre, height: stamp.offsetHeight / pixelsPerMetre }
  const span = { min: { x: box.min.x, y: box.min.z }, max: { x: box.max.x, y: box.max.z } }
  return clearSpot({ x: at.x, y: at.z }, span, size, obstacles)
}

interface PlanRoomsProps {
  canvasRef: RefObject<HTMLCanvasElement | null>
  rendererRef: RefObject<RendererLike | null>
  rooms: readonly RoomStamp[]
  elements: readonly BimViewerElement[]
  cutMetres: number | null
  hidden?: ReadonlySet<number> | null
  obstacles?: readonly Line2D[]
  selectedId?: number | null
  onSelect?: (element: BimViewerElement) => void
}

/** Each room the Grundriss cuts through, stamped with its name and area as a drawn plan has it. */
export function PlanRooms({ canvasRef, rendererRef, rooms, elements, cutMetres, hidden, obstacles = NONE, selectedId, onSelect }: PlanRoomsProps): JSX.Element | null {
  const layerRef = useRef<HTMLDivElement | null>(null)
  const lastFrameRef = useRef<CameraFrame | null>(null)
  const roomElements = useMemo(() => {
    const byGlobalId = new Map(elements.map((element) => [element.globalId, element]))
    return rooms.map((room) => byGlobalId.get(room.globalId) ?? null)
  }, [rooms, elements])
  const expressIds = useMemo(() => roomElements.map((element) => element?.expressId ?? null), [roomElements])

  useEffect(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    if (!canvas || !layer) return
    const zoomThrough = (event: WheelEvent) => {
      event.preventDefault()
      canvas.dispatchEvent(new WheelEvent('wheel', event))
    }
    layer.addEventListener('wheel', zoomThrough, { passive: false })
    return () => layer.removeEventListener('wheel', zoomThrough)
  }, [canvasRef, rooms.length])

  useEffect(() => {
    const canvas = canvasRef.current
    const layer = layerRef.current
    if (!canvas || !layer || rooms.length === 0 || cutMetres === null) return
    const stamps = Array.from(layer.querySelectorAll<HTMLElement>('[data-room-stamp]'))
    const place = ({ project, pixelsPerMetre }: CameraFrame) => {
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
        if (!shown || !centre || !at || !box) return
        const spot = obstacles.length > 0 && pixelsPerMetre ? clearOf(stamp, box, at, pixelsPerMetre, obstacles) : null
        const placed = (spot && project({ x: spot.x, y: cutMetres, z: spot.y })) ?? centre
        stamp.style.transform = `translate(${placed.x}px, ${placed.y}px) translate(-50%, -50%)`
      })
    }
    if (lastFrameRef.current) place(lastFrameRef.current)
    return onCameraFrameOf(canvas, (frame) => {
      lastFrameRef.current = frame
      place(frame)
    })
  }, [canvasRef, rendererRef, rooms, expressIds, cutMetres, hidden, obstacles])

  if (rooms.length === 0) return null
  return (
    <div ref={layerRef} data-testid="model-plan-rooms" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {rooms.map((room, index) => {
        const element = roomElements[index]
        const selected = element !== null && element !== undefined && element.expressId === selectedId
        return (
          <button
            key={`${room.globalId}-${index}`}
            type="button"
            data-room-stamp
            data-attr="model-plan-room"
            aria-pressed={selected}
            hidden
            disabled={!element || !onSelect}
            onClick={() => element && onSelect?.(element)}
            className={cn(
              'absolute top-0 left-0 max-w-40 rounded-sm px-1.5 py-0.5 text-center text-[11px] leading-tight shadow-xs transition-colors',
              'pointer-events-auto cursor-pointer disabled:pointer-events-none focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
              selected ? 'bg-foreground text-background' : 'bg-background/85 text-foreground hover:bg-sheet-hover'
            )}
          >
            <span className="block truncate font-medium">{room.name}</span>
            {room.area ? (
              <span className={cn('block text-[10px] tabular-nums', selected ? 'text-background/75' : 'text-muted-foreground')}>{room.area}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
