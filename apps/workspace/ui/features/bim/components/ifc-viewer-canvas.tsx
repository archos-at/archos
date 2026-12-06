'use client'

import { useRef, type JSX } from 'react'

import {
  useIfcViewerCanvasController,
  type IfcViewerCanvasProps,
} from './use-ifc-viewer-canvas-controller'
import { IfcViewerCanvasView } from './ifc-viewer-canvas-view'
import { useViewpointBridge } from './use-viewpoint-bridge'
export type { IfcViewerCanvasProps, IfcViewerStatus } from './use-ifc-viewer-canvas-controller'

export function IfcViewerCanvas({ bridge, ...props }: IfcViewerCanvasProps): JSX.Element {
  const controller = useIfcViewerCanvasController(props)
  const pinLayerRef = useRef<HTMLDivElement | null>(null)
  useViewpointBridge(controller, bridge, pinLayerRef)
  return (
    <IfcViewerCanvasView
      controller={controller}
      pins={bridge?.pinNodes}
      pinLayerRef={pinLayerRef}
    />
  )
}

export default IfcViewerCanvas
