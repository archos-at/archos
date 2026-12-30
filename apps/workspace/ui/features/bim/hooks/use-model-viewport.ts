'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  buildColorOverrides,
  expressIdsForStorey,
  hasVisibilityEdits,
  NOTHING_HIDDEN,
  resolveHighlights,
  resolveIsolation,
  sameIdSet,
  sameVisibility,
  selectionSurvives,
  supportsWebGpu,
  type BimHighlightGroup,
  type BimViewerElement,
  type ResolvedHighlight,
  type ViewerVisibility,
} from '../lib/model-index'
import {
  clampCut,
  defaultCameraState,
  defaultCut,
  type BimCameraView,
  type BimSection,
  type BimViewerCameraState,
} from '../lib/viewer-camera'
import { addMeasurement, takeBackMeasurement, type Measured } from '../lib/viewer-measure'
import { modeOf } from '../lib/plan-mode'
import { buildingAmong } from '../lib/element-framing'
import { extentOf, sectionFacing, type Extent } from '../lib/section-axis'
import { renumbering, renumberedVisibility } from '../lib/renumbering'
import { NO_PICKS, gatherPicks, togglePick, type PickStep } from '../lib/model-picks'
import type { IfcViewerCanvasProps, IfcViewerStatus } from '../components/ifc-viewer-canvas'
import type { ModelHeights } from '../components/ifc-viewer-canvas-contract'

const EMPTY_MEASUREMENTS: readonly Measured[] = []

export interface UseModelViewportOptions {
  sourceUrl: string | null
  newerSourceUrl?: string | null
  onNewerShown?: () => void
  onNewerFailed?: () => void
  elements: readonly BimViewerElement[]
  highlights?: readonly BimHighlightGroup[]
  isolatedStorey?: string | null
  selectedGlobalId?: string | null
  onSelect?: (element: BimViewerElement | null) => void
  xray?: boolean
  camera?: BimViewerCameraState
  onCameraChange?: (camera: BimViewerCameraState) => void
  compact?: boolean
  onCapture?: (dataUrl: string | null) => void
  onVisibilityEdit?: (previous: ViewerVisibility) => void
  onReload?: () => void
}

export interface ModelMeasuring {
  active: boolean
  pending: boolean
  measurements: readonly Measured[]
  setActive: (active: boolean) => void
  takeBack: () => void
  clear: () => void
}

export interface ModelWalking {
  active: boolean
  standing: boolean
  setActive: (active: boolean) => void
}

export interface ModelVisibility extends ViewerVisibility {
  edited: boolean
  hide: (expressId: number) => void
  hideAll: (expressIds: Iterable<number>) => void
  isolate: (expressIds: readonly number[]) => void
  showEverything: () => void
  clearIsolation: () => void
  box: (expressId: number) => void
  clearBox: () => void
  restore: (edits: ViewerVisibility) => void
}

export interface ModelDownload {
  cancelled: boolean
  cancel: () => void
  restart: () => void
}

export interface ModelViewport {
  webGpu: boolean
  status: IfcViewerStatus
  download: ModelDownload
  bounds: ModelHeights | null
  section: BimSection | null
  selectedExpressId: number | null
  selectedElementExpressId: number | null
  camera: BimViewerCameraState
  highlights: ResolvedHighlight[]
  canvasProps: IfcViewerCanvasProps | null
  setView: (view: BimCameraView) => void
  selectInPlace: (element: BimViewerElement | null) => void
  setSection: (section: BimSection | null) => void
  applyCamera: (camera: BimViewerCameraState) => void
  previewCut: (atMetres: number) => void
  setOrthographic: (orthographic: boolean) => void
  fit: () => void
  focus: () => void
  defaultCut: (storeyElevation: number | null) => number
  /** The cut the Schnitt tool opens: a building section in an elevation, else a horizontal cut at this height. */
  cutFacing: (height: number) => BimSection
  cutExtent: Extent | null
  measure: ModelMeasuring
  walk: ModelWalking
  visibility: ModelVisibility
  picks: ModelPicks
  capture: () => void
}

export interface ModelPicks {
  ids: ReadonlySet<number>
  clear: () => void
  select: (expressIds: readonly number[], primary: number) => void
}

export function useModelViewport({
  sourceUrl,
  newerSourceUrl = null,
  onNewerShown,
  onNewerFailed,
  elements,
  highlights = [],
  isolatedStorey = null,
  selectedGlobalId = null,
  onSelect,
  xray = false,
  camera,
  onCameraChange,
  compact = false,
  onCapture,
  onVisibilityEdit,
  onReload,
}: UseModelViewportOptions): ModelViewport {
  const [status, setStatus] = useState<IfcViewerStatus>({
    phase: 'idle',
    percent: null,
    meshCount: 0,
  })
  const [statusSource, setStatusSource] = useState<string | null>(sourceUrl)
  const current: IfcViewerStatus =
    statusSource === sourceUrl ? status : { phase: 'idle', percent: null, meshCount: 0 }

  const [cancelledSource, setCancelledSource] = useState<string | null>(null)
  const cancelled = cancelledSource !== null && cancelledSource === sourceUrl
  const download = useMemo<ModelDownload>(
    () => ({
      cancelled,
      cancel: () => setCancelledSource(sourceUrl),
      restart: () => {
        setCancelledSource(null)
        setStatusSource(sourceUrl)
        setStatus({ phase: 'idle', percent: null, meshCount: 0 })
        onReload?.()
      },
    }),
    [cancelled, sourceUrl, onReload]
  )

  const [bounds, setBounds] = useState<ModelHeights | null>(null)

  const [viewNonce, setViewNonce] = useState(0)
  const [fitNonce, setFitNonce] = useState(0)
  const [captureNonce, setCaptureNonce] = useState(0)
  const [focusNonce, setFocusNonce] = useState(0)

  const [localCamera, setLocalCamera] = useState(defaultCameraState)
  const cameraState = camera ?? localCamera

  const setCamera = useCallback(
    (patch: Partial<BimViewerCameraState>) => {
      const next = { ...cameraState, ...patch }
      if (onCameraChange) onCameraChange(next)
      else setLocalCamera(next)
    },
    [cameraState, onCameraChange]
  )

  const [liveCut, setLiveCut] = useState<number | null>(null)

  const cutExtent = useMemo(
    () => (cameraState.section?.axis ? extentOf(bounds?.box, cameraState.section.axis) : bounds),
    [cameraState.section?.axis, bounds]
  )
  const section = useMemo(() => {
    if (!cameraState.section) return null
    const atMetres = liveCut ?? cameraState.section.atMetres
    if (!cutExtent) return { ...cameraState.section, atMetres }
    return {
      ...cameraState.section,
      atMetres: clampCut(atMetres, { minY: cutExtent.minMetres, maxY: cutExtent.maxMetres }),
    }
  }, [cameraState.section, liveCut, cutExtent])

  useEffect(() => {
    if (liveCut === null) return
    if (!cameraState.section || cameraState.section.atMetres === liveCut) setLiveCut(null)
  }, [cameraState.section, liveCut])

  const setView = useCallback(
    (view: BimCameraView) => {
      setViewNonce((n) => n + 1)
      const facing = cameraState.section ? sectionFacing(view, bounds?.box) : null
      setCamera({ view, orthographic: view !== 'iso', ...(facing ? { section: facing } : {}) })
    },
    [setCamera, cameraState.section, bounds]
  )

  const setSection = useCallback((next: BimSection | null) => setCamera({ section: next }), [setCamera])
  const applyCamera = useCallback(
    (next: BimViewerCameraState) => {
      setViewNonce((n) => n + 1)
      setCamera(next)
    },
    [setCamera]
  )

  const previewCut = useCallback(
    (atMetres: number) =>
      setLiveCut(
        cutExtent
          ? clampCut(atMetres, { minY: cutExtent.minMetres, maxY: cutExtent.maxMetres })
          : atMetres
      ),
    [cutExtent]
  )
  const setOrthographic = useCallback(
    (orthographic: boolean) => setCamera({ orthographic }),
    [setCamera]
  )
  const fit = useCallback(() => setFitNonce((n) => n + 1), [])
  const capture = useCallback(() => setCaptureNonce((n) => n + 1), [])
  const focus = useCallback(() => setFocusNonce((n) => n + 1), [])

  const cutFor = useCallback(
    (storeyElevation: number | null): number => defaultCut(storeyElevation, bounds),
    [bounds]
  )
  const cutFacing = useCallback(
    (height: number): BimSection => sectionFacing(cameraState.view, bounds?.box) ?? { atMetres: height, flipped: false },
    [cameraState.view, bounds]
  )

  const [measuring, setMeasuring] = useState(false)
  const [measurePending, setMeasurePending] = useState(false)
  const [measurements, setMeasurements] = useState<readonly Measured[]>(EMPTY_MEASUREMENTS)

  const handleMeasure = useCallback((measurement: Measured) => {
    setMeasurements((existing) => addMeasurement(existing, measurement))
  }, [])

  const handleMeasureTakenBack = useCallback((id: string | null) => {
    setMeasurements((existing) => takeBackMeasurement(existing, id))
  }, [])
  const [measureUndoNonce, setMeasureUndoNonce] = useState(0)
  const takeBackMeasure = useCallback(() => setMeasureUndoNonce((n) => n + 1), [])

  const setMeasureActive = useCallback((active: boolean) => {
    setMeasuring(active)
    if (active) setWalking(false)
    if (!active) setMeasurePending(false)
  }, [])

  const [walking, setWalking] = useState(false)
  const [standing, setStanding] = useState(false)
  const setWalkActive = useCallback((active: boolean) => {
    setWalking(active)
    if (active) setMeasuring(false)
  }, [])
  const planar = modeOf(cameraState) === 'plan'
  useEffect(() => {
    if (planar) setWalking(false)
  }, [planar, sourceUrl])
  const inside = walking && standing
  const walk = useMemo<ModelWalking>(() => ({ active: walking, standing, setActive: setWalkActive }), [walking, standing, setWalkActive])

  const clearMeasurements = useCallback(() => {
    setMeasurements(EMPTY_MEASUREMENTS)
    setMeasurePending(false)
  }, [])

  const measure = useMemo<ModelMeasuring>(
    () => ({
      active: measuring,
      pending: measurePending,
      measurements,
      setActive: setMeasureActive,
      takeBack: takeBackMeasure,
      clear: clearMeasurements,
    }),
    [measuring, measurePending, measurements, setMeasureActive, takeBackMeasure, clearMeasurements]
  )

  useEffect(() => {
    setMeasurements(EMPTY_MEASUREMENTS)
    setMeasurePending(false)
  }, [sourceUrl])

  useEffect(() => {
    setBounds(null)
  }, [sourceUrl])

  const webGpu = useMemo(() => supportsWebGpu(), [])

  const resolved = useMemo(() => resolveHighlights(highlights, elements), [highlights, elements])
  const colorOverrides = useMemo(() => buildColorOverrides(resolved), [resolved])

  const [edits, setEdits] = useState<ViewerVisibility>(NOTHING_HIDDEN)

  useEffect(() => {
    setEdits(NOTHING_HIDDEN)
  }, [sourceUrl])

  const [picks, setPicks] = useState<ReadonlySet<number>>(NO_PICKS)
  const [numbered, setNumbered] = useState(elements)
  if (numbered !== elements) {
    setNumbered(elements)
    if (numbered.length > 0) {
      const renumber = renumbering(numbered, elements)
      setEdits((before) => renumberedVisibility(before, renumber))
      setPicks((before) => renumber(before))
    }
  }

  const onVisibilityEditRef = useRef(onVisibilityEdit)
  onVisibilityEditRef.current = onVisibilityEdit

  const visibility = useMemo<ModelVisibility>(() => {
    const apply = (next: ViewerVisibility): void => {
      if (sameVisibility(edits, next)) return
      onVisibilityEditRef.current?.(edits)
      setEdits(next)
    }
    return {
      ...edits,
      edited: hasVisibilityEdits(edits),
      hide: (expressId) => apply({ ...edits, hidden: new Set(edits.hidden).add(expressId) }),
      hideAll: (expressIds) => apply({ ...edits, hidden: new Set([...edits.hidden, ...expressIds]) }),
      isolate: (expressIds) => {
        const next = new Set(expressIds)
        const pressedAgain = sameIdSet(edits.isolated, next)
        apply({ ...edits, isolated: pressedAgain ? null : next })
      },
      showEverything: () => apply(NOTHING_HIDDEN),
      clearIsolation: () => apply({ ...edits, isolated: null }),
      box: (expressId) => apply({ ...edits, boxed: edits.boxed === expressId ? null : expressId }),
      clearBox: () => apply({ ...edits, boxed: null }),
      restore: (restored) => setEdits(restored),
    }
  }, [edits])

  const storeyExpressIds = useMemo(
    () => expressIdsForStorey(elements, isolatedStorey),
    [elements, isolatedStorey]
  )
  const isolatedExpressIds = useMemo(
    () => resolveIsolation(storeyExpressIds, edits.isolated),
    [storeyExpressIds, edits.isolated]
  )

  const framedExpressIds = useMemo(
    () => (edits.isolated ? isolatedExpressIds : buildingAmong(elements, isolatedExpressIds)),
    [elements, edits.isolated, isolatedExpressIds]
  )

  const selectedElementExpressId = useMemo(
    () => elements.find((element) => element.globalId === selectedGlobalId)?.expressId ?? null,
    [elements, selectedGlobalId]
  )

  const selectedExpressId = useMemo(
    () => (selectionSurvives(selectedElementExpressId, edits) ? selectedElementExpressId : null),
    [selectedElementExpressId, edits]
  )

  const xrayKeepIds = useMemo(() => {
    if (!xray) return null
    const ids = new Set<number>()
    for (const group of resolved) for (const id of group.expressIds) ids.add(id)
    if (selectedExpressId !== null) ids.add(selectedExpressId)
    return ids.size > 0 ? ids : null
  }, [xray, resolved, selectedExpressId])

  const [clickedInCanvas, setClickedInCanvas] = useState<string | null>(null)
  const elementById = useMemo(() => new Map(elements.map((element) => [element.expressId, element])), [elements])
  const applyPicks = useCallback(
    (step: PickStep) => {
      setPicks(step.picks)
      const next = step.selected === null ? null : (elementById.get(step.selected) ?? null)
      setClickedInCanvas(next?.globalId ?? null)
      if (next?.expressId !== selectedExpressId) onSelect?.(next)
    },
    [onSelect, selectedExpressId, elementById]
  )

  const handleCanvasSelect = useCallback(
    (element: BimViewerElement | null, how?: { add: boolean }) => {
      if (how?.add && element) {
        applyPicks(togglePick(picks, selectedExpressId, element.expressId))
        return
      }
      setPicks(NO_PICKS)
      setClickedInCanvas(element?.globalId ?? null)
      onSelect?.(element)
    },
    [onSelect, picks, selectedExpressId, applyPicks]
  )

  const handleCanvasSelectMany = useCallback(
    (gathered: BimViewerElement[]) =>
      applyPicks(gatherPicks(picks, selectedExpressId, gathered.map((element) => element.expressId))),
    [picks, selectedExpressId, applyPicks]
  )

  useEffect(() => {
    if (!selectedGlobalId) setPicks(NO_PICKS)
  }, [selectedGlobalId])

  useEffect(() => {
    if (clickedInCanvas !== null && selectedGlobalId !== clickedInCanvas) setClickedInCanvas(null)
  }, [selectedGlobalId, clickedInCanvas])

  const zoomToSelection = selectedGlobalId !== null && selectedGlobalId !== clickedInCanvas

  const handleStatus = useCallback(
    (next: IfcViewerStatus) => {
      setStatusSource(sourceUrl)
      setStatus(next)
    },
    [sourceUrl]
  )

  const canvasProps = useMemo<IfcViewerCanvasProps | null>(() => {
    if (!webGpu || !sourceUrl) return null
    return {
      sourceUrl,
      newerSourceUrl,
      onNewerShown,
      onNewerFailed,
      elements,
      colorOverrides,
      isolatedExpressIds: inside ? resolveIsolation(null, edits.isolated) : isolatedExpressIds,
      framedExpressIds,
      isolatedByPersonExpressIds: edits.isolated,
      hiddenExpressIds: edits.hidden,
      boxedExpressId: edits.boxed ?? null,
      selectedExpressId,
      xrayKeepIds,
      pickedExpressIds: picks.size > 0 ? picks : null,
      view: cameraState.view,
      viewNonce,
      fitNonce,
      focusNonce,
      captureNonce,
      onCapture,
      orthographic: cameraState.orthographic,
      planar,
      section: inside ? null : section,
      onBounds: setBounds,
      onSelect: handleCanvasSelect,
      onSelectMany: handleCanvasSelectMany,
      zoomToSelection,
      compact,
      measuring,
      measurements,
      onMeasure: handleMeasure,
      onMeasurePending: setMeasurePending,
      onMeasureTakenBack: handleMeasureTakenBack,
      measureUndoNonce,
      walking,
      onWalkStand: setStanding,
      onStatus: handleStatus,
      onCubeView: setView,
    }
  }, [
    webGpu,
    sourceUrl,
    newerSourceUrl,
    onNewerShown,
    onNewerFailed,
    elements,
    colorOverrides,
    isolatedExpressIds,
    framedExpressIds,
    edits.hidden,
    edits.boxed,
    selectedExpressId,
    xrayKeepIds,
    picks,
    cameraState,

    viewNonce,
    fitNonce,
    focusNonce,
    captureNonce,
    onCapture,
    section,
    handleCanvasSelect,
    zoomToSelection,
    compact,
    measuring,
    measurements,
    handleMeasure,
    handleMeasureTakenBack,
    measureUndoNonce,
    walking,
    inside,
    edits.isolated,
    planar,
    handleStatus,
    setView,
  ])

  const clearPicks = useCallback(() => setPicks(NO_PICKS), [])
  const selectPicks = useCallback(
    (expressIds: readonly number[], primary: number) => applyPicks(gatherPicks(NO_PICKS, primary, expressIds)),
    [applyPicks]
  )
  const pickState = useMemo<ModelPicks>(
    () => ({ ids: picks, clear: clearPicks, select: selectPicks }),
    [picks, clearPicks, selectPicks]
  )

  return {
    webGpu,
    status: current,
    download,
    bounds,
    section,
    selectedExpressId,
    selectedElementExpressId,
    camera: cameraState,
    highlights: resolved,
    canvasProps,
    setView,
    selectInPlace: handleCanvasSelect,
    setSection,
    applyCamera,
    previewCut,
    setOrthographic,
    fit,
    focus,
    defaultCut: cutFor,
    cutFacing,
    cutExtent,
    measure,
    walk,
    visibility,
    picks: pickState,
    capture,
  }
}
