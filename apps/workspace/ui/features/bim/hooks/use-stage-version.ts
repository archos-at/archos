import { useEffect, useMemo, useState } from 'react'
import { supportsWebGpu } from '../lib/model-index'
import type { IfcViewerStatus } from '../components/ifc-viewer-canvas-contract'
import type { BimModelHeaderView } from '../lib/model-header'
import { useBimElements, useBimModelSource } from './use-bim-model'
import { useShownVersion } from './use-shown-version'

/** What the list said about the drawn version, while it already speaks of a newer one. */
export function useDrawnHeader(listed: BimModelHeaderView | null, readAt: string | null): BimModelHeaderView | null {
  const [seen, setSeen] = useState<readonly BimModelHeaderView[]>([])
  if (listed && seen[0] !== listed) {
    setSeen([listed, ...seen.filter(({ id, extractedAt }) => id === listed.id && extractedAt !== listed.extractedAt)])
  }
  return seen.find(({ id, extractedAt }) => id === listed?.id && extractedAt === readAt) ?? listed
}

/** The version of the model on the stage, and the one that takes its place once a person asks for it. */
export function useStageVersion(modelId: string | null, listed: BimModelHeaderView | null) {
  const readAt = listed?.extractedAt ?? null
  const elements = useBimElements(modelId, readAt)
  const webGpu = useMemo(() => supportsWebGpu(), [])
  const source = useBimModelSource(modelId, webGpu, readAt)
  const [canvasFailed, setCanvasFailed] = useState(false)
  const shown = useShownVersion(modelId, elements, source, webGpu && !canvasFailed)
  const header = useDrawnHeader(listed, shown.readAt)
  return {
    ...shown,
    header,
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
