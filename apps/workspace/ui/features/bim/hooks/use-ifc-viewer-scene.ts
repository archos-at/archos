import { useEffect } from 'react'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'

export function useIfcViewerScene(viewer: IfcViewerState & IfcViewerFrame) {
  const {
    canvasRef,
    colorOverrides,
    drawFrame,
    hiddenExpressIds,
    isolatedExpressIds,
    ready,
    rendererRef,
    requestFrame,
    selectedExpressId,
    xrayKeepIds,
  } = viewer
  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer || !ready) return
    const device = renderer.getGPUDevice()
    const pipeline = renderer.getPipeline()
    if (!device || !pipeline) return
    if (colorOverrides && colorOverrides.size > 0) {
      renderer.getScene().setColorOverrides(colorOverrides, device, pipeline)
    } else {
      renderer.getScene().clearColorOverrides()
    }
    requestFrame()
  }, [colorOverrides, ready, requestFrame])

  useEffect(() => {
    if (ready) requestFrame()
  }, [isolatedExpressIds, hiddenExpressIds, selectedExpressId, xrayKeepIds, ready, requestFrame])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new ResizeObserver(() => drawFrame(false))
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [drawFrame])
}
