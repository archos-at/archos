import './excalidraw-assets'
import { convertToExcalidrawElements, exportToSvg, getCommonBounds, restoreElements } from '@excalidraw/excalidraw'
import type { DrawingView } from '@/lib/plan-drawings/wire'
import { onPage } from './plan-scene'

type Skeletons = Parameters<typeof convertToExcalidrawElements>[0]
type SceneElements = ReturnType<typeof convertToExcalidrawElements>

const PADDING = 4
/** How far a pen's ink stands out from its line, in stroke widths. */
const PEN_REACH = 2.5

export function sceneOf(drawing: Pick<DrawingView, 'form' | 'elements'>, aspect: number): SceneElements {
  if (drawing.form === 'scene') return restoreElements(drawing.elements as unknown as SceneElements, null) as SceneElements
  return convertToExcalidrawElements(drawing.elements.map((element, index) => onPage(element, aspect, index)) as unknown as Skeletons, { regenerateIds: true })
}

export interface DrawingPicture {
  svg: Blob
  /** In thousandths of the page width. */
  box: { x: number; y: number; width: number; height: number }
}

export async function drawingPicture(drawing: Pick<DrawingView, 'form' | 'elements'>, aspect: number): Promise<DrawingPicture> {
  const elements = sceneOf(drawing, aspect)
  const [left, , right, bottom] = getCommonBounds(elements)
  const padding = PADDING + Math.max(...elements.map((element) => element.strokeWidth)) * PEN_REACH
  const svg = await exportToSvg({ elements, appState: { exportBackground: false, exportWithDarkMode: false }, files: null, exportPadding: padding })
  const height = svg.viewBox.baseVal.height
  return {
    svg: new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
    box: { x: left - padding, y: bottom + padding - height, width: right - left + 2 * padding, height },
  }
}
