import { useEffect, useMemo, useState } from 'react'
import { supportsWebGpu } from '../lib/model-index'
import type { IfcViewerStatus } from '../components/ifc-viewer-canvas-contract'
import { useBimElements, useBimModelSource } from './use-bim-model'
import { useShownVersion } from './use-shown-version'

/** The version of the model on the stage, and the one that takes its place once it can be drawn. */
export function useStageVersion(modelId: string | null, readAt: string | null) {
  const elements = useBimElements(modelId, readAt)
  const webGpu = useMemo(() => supportsWebGpu(), [])
  const source = useBimModelSource(modelId, webGpu, readAt)
  const [canvasFailed, setCanvasFailed] = useState(false)
  const shown = useShownVersion(modelId, elements, source, webGpu && !canvasFailed)
  return {
    ...shown,
    source,
    elementsLoading: elements.isLoading,
    elementsError: elements.error,
    reloadElements: elements.reload,
    setCanvasFailed,
  }
}

/** A canvas that could not draw the older version has nothing to keep: the newer one is opened from the start. */
export function useCanvasFailure({ setCanvasFailed }: { setCanvasFailed: (failed: boolean) => void }, phase: IfcViewerStatus['phase']): void {
  const failed = phase === 'error'
  useEffect(() => setCanvasFailed(failed), [failed, setCanvasFailed])
}
