import { useEffect } from 'react'

import { axisSegments } from '../lib/plan-axes'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'

/** The grid axes stand in the 3D model as depth-tested lines; the Grundriss draws its own. */
export function useIfcViewerAxes({ axes, planar, walking, ready, rendererRef, requestFrame }: IfcViewerState & IfcViewerFrame): void {
  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer || !ready || axes.length === 0) return
    renderer.setLineOverlay('grid', planar || walking ? null : axisSegments(axes))
    requestFrame()
  }, [axes, planar, walking, ready, rendererRef, requestFrame])
}
