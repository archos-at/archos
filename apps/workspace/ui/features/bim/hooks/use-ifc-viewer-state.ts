import { useId, useRef, useState } from 'react'
import { useLocale, useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import type { OverlayTheme } from '@ifc-lite/renderer'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import type { MeasureOverlay } from '../lib/measure-overlay'
import type { MeasureAnchor } from '../lib/viewer-measure'
import type { TrueNorth } from '../lib/true-north'
import type { AxisLine } from '../lib/plan-axes'
import type { PlanOpenings } from '../lib/plan-openings'
import type { IfcViewerCanvasProps } from '../components/ifc-viewer-canvas-contract'

export function useIfcViewerState(props: IfcViewerCanvasProps) {
  const {
    sourceUrl,
    newerSourceUrl = null,
    onNewerShown,
    onNewerFailed,
    elements,
    colorOverrides,
    isolatedExpressIds = null,
    framedExpressIds = isolatedExpressIds,
    hiddenExpressIds = null,
    boxedExpressId = null,
    selectedExpressId = null,
    xrayKeepIds = null,
    pickedExpressIds = null,
    onSelect,
    onSelectMany,
    onHover,
    onStatus,
    view = 'iso',
    orthographic = false,
    planar = false,
    section = null,
    onBounds,
    viewNonce = 0,
    fitNonce = 0,
    zoomToSelection = false,
    glides = false,
    veiled = false,
    focusNonce = 0,
    compact = false,
    measuring = false,
    measurements,
    onMeasure,
    onMeasurePending,
    onMeasureTakenBack,
    measureUndoNonce = 0,
    walking = false,
    captureNonce = 0,
    onCapture,
    className,
  } = props
  const t = useTranslations(bimCopy)
  const { locale } = useLocale()
  const keysId = useId()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const overlaySvgRef = useRef<SVGSVGElement | null>(null)
  const overlayLabelsRef = useRef<HTMLDivElement | null>(null)
  const rendererRef = useRef<RendererLike | null>(null)
  const overlayBaseRef = useRef<OverlayTheme | null>(null)
  const openingsRef = useRef<PlanOpenings | null>(null)
  const [ready, setReady] = useState(false)
  const [drawnVersion, setDrawnVersion] = useState(0)
  const drawnUrlRef = useRef<string | null>(null)
  const newerSourceUrlRef = useRef(newerSourceUrl)
  newerSourceUrlRef.current = newerSourceUrl
  const onNewerShownRef = useRef(onNewerShown)
  onNewerShownRef.current = onNewerShown
  const onNewerFailedRef = useRef(onNewerFailed)
  onNewerFailedRef.current = onNewerFailed
  const [trueNorth, setTrueNorth] = useState<TrueNorth | null>(null)
  const [axes, setAxes] = useState<readonly AxisLine[]>([])
  const [hovering, setHovering] = useState(false)
  const [dragging, setDragging] = useState(false)

  const isolatedRef = useRef(isolatedExpressIds)
  const framedRef = useRef(framedExpressIds)
  framedRef.current = framedExpressIds
  const hiddenRef = useRef(hiddenExpressIds)
  const boxedRef = useRef(boxedExpressId)
  boxedRef.current = boxedExpressId
  const selectedRef = useRef(selectedExpressId)
  const xrayRef = useRef(xrayKeepIds)
  const colouredRef = useRef(colorOverrides)
  colouredRef.current = colorOverrides
  const pickedRef = useRef(pickedExpressIds)
  pickedRef.current = pickedExpressIds
  const sectionRef = useRef(section)
  const planarRef = useRef(planar)
  planarRef.current = planar
  const compactRef = useRef(compact)
  sectionRef.current = section
  isolatedRef.current = isolatedExpressIds
  hiddenRef.current = hiddenExpressIds
  selectedRef.current = selectedExpressId
  xrayRef.current = xrayKeepIds
  compactRef.current = compact

  const elementsRef = useRef(elements)
  elementsRef.current = elements

  const onStatusRef = useRef(onStatus)
  onStatusRef.current = onStatus
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const onSelectManyRef = useRef(onSelectMany)
  onSelectManyRef.current = onSelectMany
  const onHoverRef = useRef(onHover)
  onHoverRef.current = onHover
  const onContextTargetRef = useRef(props.onContextTarget)
  onContextTargetRef.current = props.onContextTarget
  const hoveredIdRef = useRef<number | null>(null)
  const onBoundsRef = useRef(onBounds)
  onBoundsRef.current = onBounds
  const onMeasureRef = useRef(onMeasure)
  onMeasureRef.current = onMeasure
  const onMeasurePendingRef = useRef(onMeasurePending)
  onMeasurePendingRef.current = onMeasurePending
  const onMeasureTakenBackRef = useRef(onMeasureTakenBack)
  onMeasureTakenBackRef.current = onMeasureTakenBack
  const measuringRef = useRef(measuring)
  measuringRef.current = measuring
  const onWalkStandRef = useRef(props.onWalkStand)
  onWalkStandRef.current = props.onWalkStand
  const onCaptureRef = useRef(onCapture)
  onCaptureRef.current = onCapture

  const overlayRef = useRef<MeasureOverlay | null>(null)
  const anchorRef = useRef<MeasureAnchor | null>(null)
  const chainRef = useRef<readonly MeasureAnchor[] | null>(null)
  const cursorRef = useRef<MeasureAnchor | null>(null)

  const themeRef = useRef<'light' | 'dark'>('light')

  const interactingRef = useRef(false)
  const streamingRef = useRef(true)

  const fittedOnLoadRef = useRef(false)

  return {
    sourceUrl,
    newerSourceUrl,
    newerSourceUrlRef,
    onNewerShownRef,
    onNewerFailedRef,
    drawnUrlRef,
    drawnVersion,
    setDrawnVersion,
    colorOverrides,
    isolatedExpressIds,
    hiddenExpressIds,
    boxedExpressId,
    selectedExpressId,
    xrayKeepIds,
    pickedExpressIds,
    view,
    orthographic,
    planar,
    section,
    viewNonce,
    fitNonce,
    zoomToSelection,
    glides,
    veiled,
    focusNonce,
    compact,
    measuring,
    measurements,
    walking,
    captureNonce,
    className,
    t,
    locale,
    keysId,
    canvasRef,
    overlaySvgRef,
    overlayLabelsRef,
    rendererRef,
    ready,
    setReady,
    trueNorth,
    setTrueNorth,
    axes,
    setAxes,
    hovering,
    setHovering,
    dragging,
    setDragging,
    isolatedRef,
    framedRef,
    hiddenRef,
    boxedRef,
    selectedRef,
    xrayRef,
    pickedRef,
    colouredRef,
    sectionRef,
    planarRef,
    compactRef,
    elementsRef,
    onStatusRef,
    onSelectRef,
    onSelectManyRef,
    onHoverRef,
    onContextTargetRef,
    hoveredIdRef,
    overlayBaseRef,
    openingsRef,
    onBoundsRef,
    onMeasureRef,
    onMeasurePendingRef,
    onMeasureTakenBackRef,
    measureUndoNonce,
    measuringRef,
    onWalkStandRef,
    onCaptureRef,
    overlayRef,
    anchorRef,
    chainRef,
    cursorRef,
    themeRef,
    interactingRef,
    streamingRef,
    fittedOnLoadRef,
  }
}

export type IfcViewerState = ReturnType<typeof useIfcViewerState>
