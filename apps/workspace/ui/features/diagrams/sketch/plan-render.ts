import './excalidraw-assets'
import { convertToExcalidrawElements, exportToSvg, getCommonBounds, restoreElements } from '@excalidraw/excalidraw'
import type { DrawingView } from '@/lib/plan-drawings/wire'
import { onPage } from './plan-scene'

type Skeletons = Parameters<typeof convertToExcalidrawElements>[0]
type SceneElements = ReturnType<typeof convertToExcalidrawElements>

const PADDING = 4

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
  const [left, top, right, bottom] = getCommonBounds(elements)
  const svg = await exportToSvg({ elements, appState: { exportBackground: false, exportWithDarkMode: false }, files: null, exportPadding: PADDING })
  return {
    svg: new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
    box: { x: left - PADDING, y: top - PADDING, width: right - left + 2 * PADDING, height: bottom - top + 2 * PADDING },
  }
}
