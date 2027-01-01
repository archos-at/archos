import type { BimCameraView, BimSection } from '../lib/viewer-camera'
import type { BimViewerElement, Rgba } from '../lib/model-index'
import type { Measured } from '../lib/viewer-measure'
import type { LoadFailureCause } from '../lib/load-failure'
import type { ViewerBridge } from '../lib/viewpoint-bridge'
import type { StoreyLevel } from '../lib/elevation-marks'
import type { WorldBox } from '@/lib/annotations/view-frame'
import type { RoomStamp } from '../lib/room-stamps'
import type { PlanExport } from '../lib/plan-export'

export interface ModelHeights {
  minMetres: number
  maxMetres: number
  storeyBaseMetres: number
  box?: WorldBox
}

export interface IfcViewerCanvasProps {
  sourceUrl: string
  newerSourceUrl?: string | null
  onNewerShown?: () => void
  onNewerFailed?: () => void
  elements: readonly BimViewerElement[]
  colorOverrides?: Map<number, Rgba>
  isolatedExpressIds?: Set<number> | null
  framedExpressIds?: ReadonlySet<number> | null
  isolatedByPersonExpressIds?: ReadonlySet<number> | null
  hiddenExpressIds?: ReadonlySet<number> | null
  boxedExpressId?: number | null
  selectedExpressId?: number | null
  xrayKeepIds?: Set<number> | null
  pickedExpressIds?: ReadonlySet<number> | null
  onSelect?: (element: BimViewerElement | null, how?: { add: boolean }) => void
  onSelectMany?: (elements: BimViewerElement[]) => void
  onHover?: (hover: ViewerHover | null) => void
  /** Where a context menu is about to open: the canvas then lets the menu open, and without this it never does. */
  onContextTarget?: (target: ViewerContextTarget) => void
  onStatus?: (status: IfcViewerStatus) => void
  view?: BimCameraView
  orthographic?: boolean
  planar?: boolean
  levels?: readonly StoreyLevel[]
  rooms?: readonly RoomStamp[]
  planExport?: PlanExport
  section?: BimSection | null
  onBounds?: (bounds: ModelHeights | null) => void
  viewNonce?: number
  fitNonce?: number
  zoomToSelection?: boolean
  glides?: boolean
  /** The stage hides the picture for now: the camera lands on each view instead of travelling there. */
  veiled?: boolean
  focusNonce?: number
  compact?: boolean
  measuring?: boolean
  measurements?: readonly Measured[]
  onMeasure?: (measurement: Measured) => void
  onMeasureTakenBack?: (id: string | null) => void
  measureUndoNonce?: number
  onMeasurePending?: (pending: boolean) => void
  walking?: boolean
  onWalkStand?: (standing: boolean) => void
  captureNonce?: number
  onCapture?: (dataUrl: string | null) => void
  bridge?: ViewerBridge
  onCubeView?: (view: BimCameraView) => void
  className?: string
}

/** What a right-click, a long press or the context-menu key is about: the element under it, and the height it touched. */
export interface ViewerContextTarget {
  x: number
  y: number
  element: BimViewerElement | null
  atMetres: number | null
}

export interface ViewerHover {
  element: BimViewerElement
  x: number
  y: number
}

export interface IfcViewerStatus {
  phase: 'idle' | 'downloading' | 'parsing' | 'ready' | 'error'
  percent: number | null
  meshCount: number
  cause?: LoadFailureCause
  bytes?: { loaded: number; total: number }
}
