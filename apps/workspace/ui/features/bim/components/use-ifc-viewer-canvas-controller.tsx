import type { IfcViewerCanvasProps } from './ifc-viewer-canvas-contract'
import { useIfcViewerState } from '../hooks/use-ifc-viewer-state'
import { useStageGlide } from '../hooks/use-stage-glide'
import { useIfcViewerFrame } from '../hooks/use-ifc-viewer-frame'
import { useIfcModelLoad } from '../hooks/use-ifc-model-load'
import { useIfcNewerVersion } from '../hooks/use-ifc-newer-version'
import { useIfcViewerScene } from '../hooks/use-ifc-viewer-scene'
import { useIfcViewerCut } from '../hooks/use-ifc-viewer-cut'
import { useIfcViewerCamera } from '../hooks/use-ifc-viewer-camera'
import { useIfcViewerMeasure } from '../hooks/use-ifc-viewer-measure'
import { useIfcViewerInput } from '../hooks/use-ifc-viewer-input'
import { useIfcViewerWalk } from '../hooks/use-ifc-viewer-walk'
import { useIfcViewerAxes } from '../hooks/use-ifc-viewer-axes'
import { useFirstPicture } from '../hooks/use-first-picture'

export type { IfcViewerCanvasProps, IfcViewerStatus } from './ifc-viewer-canvas-contract'

export function useIfcViewerCanvasController(props: IfcViewerCanvasProps) {
  const state = useIfcViewerState(props)
  const glide = useStageGlide(state)
  const viewer = { ...state, ...glide }
  const frame = useIfcViewerFrame(viewer)
  useIfcModelLoad({ ...viewer, ...frame })
  useIfcNewerVersion({ ...viewer, ...frame })
  const cut = useIfcViewerCut({ ...viewer, ...frame })
  useIfcViewerAxes({ ...viewer, ...frame })
  useIfcViewerScene({ ...viewer, ...frame, ...cut })
  const camera = useIfcViewerCamera({ ...viewer, ...frame })
  const measure = useIfcViewerMeasure({ ...viewer, ...frame })
  const walk = useIfcViewerWalk({ ...viewer, ...frame })
  const input = useIfcViewerInput({ ...viewer, ...frame, ...camera, ...measure, ...walk })
  const unpictured = useFirstPicture(state.veiled, state.ready, frame.drawFrame)
  return { ...viewer, ...frame, ...camera, ...measure, ...walk, ...input, unpictured }
}

export type IfcViewerCanvasController = ReturnType<typeof useIfcViewerCanvasController>
