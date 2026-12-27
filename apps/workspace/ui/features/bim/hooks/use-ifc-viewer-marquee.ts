import { useRef, type RefObject } from 'react'
import type { BimViewerElement } from '../lib/model-index'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { enclosedPicks, marqueeRect, type ScreenPoint } from '../lib/marquee'

export function useIfcViewerMarquee({
  rendererRef,
  canvasRef,
  isolatedRef,
  hiddenPickOption,
  elementsRef,
  onSelectManyRef,
}: {
  rendererRef: RefObject<RendererLike | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  isolatedRef: RefObject<Set<number> | null>
  hiddenPickOption: () => { hiddenIds?: Set<number> }
  elementsRef: RefObject<readonly BimViewerElement[]>
  onSelectManyRef: RefObject<((elements: BimViewerElement[]) => void) | undefined>
}) {
  const marqueeRef = useRef<HTMLDivElement | null>(null)

  const local = (point: ScreenPoint): ScreenPoint => {
    const rect = canvasRef.current?.getBoundingClientRect()
    return rect ? { x: point.x - rect.left, y: point.y - rect.top } : point
  }

  const showMarquee = (origin: ScreenPoint, point: ScreenPoint) => {
    const element = marqueeRef.current
    if (!element) return
    const rect = marqueeRect(local(origin), local(point))
    Object.assign(element.style, {
      left: `${rect.x0}px`,
      top: `${rect.y0}px`,
      width: `${rect.x1 - rect.x0}px`,
      height: `${rect.y1 - rect.y0}px`,
    })
    element.hidden = false
  }

  const hideMarquee = () => {
    if (marqueeRef.current) marqueeRef.current.hidden = true
  }

  const finishMarquee = async (origin: ScreenPoint, point: ScreenPoint) => {
    hideMarquee()
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    if (!renderer || !canvas) return
    const rect = marqueeRect(local(origin), local(point))
    const touched = await renderer.pickRect(Math.round(rect.x0), Math.round(rect.y0), Math.round(rect.x1), Math.round(rect.y1), {
      isolatedIds: isolatedRef.current,
      ...hiddenPickOption(),
    })
    const scene = renderer.getScene()
    const camera = renderer.getCamera()
    const ids = enclosedPicks(
      touched,
      rect,
      (id) => scene.getEntityBoundingBox(id),
      (corner) => camera.projectToScreen(corner, canvas.clientWidth, canvas.clientHeight)
    )
    const byId = new Map(elementsRef.current.map((element) => [element.expressId, element]))
    onSelectManyRef.current?.(ids.flatMap((id) => byId.get(id) ?? []))
  }

  return { marqueeRef, showMarquee, hideMarquee, finishMarquee }
}
