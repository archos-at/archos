import { useEffect } from 'react'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'
import type { IfcViewerCut } from './use-ifc-viewer-cut'
import type { StageGlide } from './use-stage-glide'
import { withReceded } from '../lib/plan-cut'

export function useIfcViewerScene(viewer: IfcViewerState & StageGlide & IfcViewerFrame & IfcViewerCut) {
  const {
    canvasRef,
    colorOverrides,
    drawnVersion,
    drawFrame,
    glassy,
    boxedExpressId,
    hiddenExpressIds,
    isolatedExpressIds,
    ready,
    receded,
    rendererRef,
    requestFrame,
    selectedExpressId,
    xrayKeepIds,
    pickedExpressIds,
  } = viewer
  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer || !ready) return
    const device = renderer.getGPUDevice()
    const pipeline = renderer.getPipeline()
    if (!device || !pipeline) return
    const overrides = withReceded(colorOverrides, glassy ? null : receded)
    if (overrides) {
      renderer.getScene().setColorOverrides(overrides, device, pipeline)
    } else {
      renderer.getScene().clearColorOverrides()
    }
    requestFrame()
  }, [colorOverrides, drawnVersion, glassy, receded, ready, requestFrame])

  useEffect(() => {
    if (ready) requestFrame()
  }, [isolatedExpressIds, hiddenExpressIds, boxedExpressId, selectedExpressId, xrayKeepIds, pickedExpressIds, ready, requestFrame])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(() => drawFrame(false))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [drawFrame])
}
