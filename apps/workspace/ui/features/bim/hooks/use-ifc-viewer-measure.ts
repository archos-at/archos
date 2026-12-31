import { useCallback, useEffect, useRef } from 'react'
import { MeasureOverlay } from '../lib/measure-overlay'
import { MEASURE_SNAP_OPTIONS, measurementId, stepChain, type MeasureAnchor, type MeasureSnapKind } from '../lib/viewer-measure'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'

const CLOSE_PX = 12
const FINGER_CLOSE_PX = 24

export function useIfcViewerMeasure(viewer: IfcViewerState & IfcViewerFrame) {
  const {
    anchorRef,
    canvasRef,
    chainRef,
    cursorRef,
    locale,
    measurements,
    measuring,
    measureUndoNonce,
    onMeasurePendingRef,
    onMeasureTakenBackRef,
    onMeasureRef,
    overlayLabelsRef,
    overlayRef,
    overlaySvgRef,
    planarRef,
    raycastAt,
    rendererRef,
    requestFrame,
    t,
  } = viewer
  useEffect(() => {
    const svg = overlaySvgRef.current
    const labels = overlayLabelsRef.current
    if (!svg || !labels) return
    const overlay = new MeasureOverlay(svg, labels, {
      horizontal: t('viewer.measure.horizontal'),
      vertical: t('viewer.measure.vertical'),
      locale,
    })
    overlayRef.current = overlay
    return () => {
      overlay.destroy()
      overlayRef.current = null
    }
  }, [t, locale])

  useEffect(() => {
    overlayRef.current?.setMeasurements(measurements ?? [])
    requestFrame()
  }, [measurements, requestFrame])

  const measureAt = useCallback((clientX: number, clientY: number): MeasureAnchor | null => {
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    const hit = raycastAt(clientX, clientY, { snapOptions: MEASURE_SNAP_OPTIONS })
    if (!renderer || !canvas || !hit) return null
    const rect = canvas.getBoundingClientRect()
    const lands = hit.snap && renderer.getCamera().projectToScreen(hit.snap.position, canvas.clientWidth, canvas.clientHeight)
    const near = lands && Math.hypot(lands.x - (clientX - rect.left), lands.y - (clientY - rect.top)) <= (MEASURE_SNAP_OPTIONS.screenSnapRadius ?? 20)
    const snapped = near ? hit.snap : null
    const point = snapped ? snapped.position : hit.intersection.point
    const level = planarRef.current ? chainRef.current?.[0]?.point.y : undefined
    return { point: level === undefined ? point : { ...point, y: level }, snap: snapped ? (snapped.type as MeasureSnapKind) : 'none' }
  }, [raycastAt])

  const seedMeasureCursor = useCallback((): MeasureAnchor | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const seeded = measureAt(rect.left + rect.width / 2, rect.top + rect.height / 2)
    if (seeded) cursorRef.current = seeded
    return seeded
  }, [measureAt])

  useEffect(() => {
    if (!measuring) {
      anchorRef.current = null
      chainRef.current = null
      cursorRef.current = null
      overlayRef.current?.setDraft(null)
      overlayRef.current?.setPending(null, null)
      onMeasurePendingRef.current?.(false)
      requestFrame()
      return
    }
    if (cursorRef.current) return
    const seeded = seedMeasureCursor()
    if (!seeded) return
    overlayRef.current?.setPending(anchorRef.current, seeded)
    requestFrame()
  }, [measuring, requestFrame, seedMeasureCursor])

  const settleChain = useCallback(
    (chain: readonly MeasureAnchor[] | null) => {
      chainRef.current = chain
      anchorRef.current = chain?.at(-1) ?? null
      onMeasurePendingRef.current?.(chain !== null)
      overlayRef.current?.setDraft(chain)
      overlayRef.current?.setPending(anchorRef.current, cursorRef.current)
      requestFrame()
    },
    [requestFrame]
  )

  const placeMeasureAnchor = useCallback(
    (anchor: MeasureAnchor, closePx = CLOSE_PX) => {
      const canvas = canvasRef.current
      const camera = rendererRef.current?.getCamera()
      const onScreen = (point: MeasureAnchor['point']) => canvas && camera?.projectToScreen(point, canvas.clientWidth, canvas.clientHeight)
      const closes = (first: MeasureAnchor) => {
        const a = onScreen(first.point)
        const b = onScreen(anchor.point)
        return Boolean(a && b && Math.hypot(a.x - b.x, a.y - b.y) <= closePx)
      }
      const step = stepChain(chainRef.current, anchor, closes, planarRef.current)
      step.done.forEach((measured) => onMeasureRef.current?.(measured))
      settleChain(step.chain)
    },
    [settleChain]
  )

  const placeMeasurePoint = useCallback(
    (clientX: number, clientY: number, finger = false) => {
      const anchor = measureAt(clientX, clientY)
      if (anchor) placeMeasureAnchor(anchor, finger ? FINGER_CLOSE_PX : CLOSE_PX)
    },
    [measureAt, placeMeasureAnchor]
  )

  const endMeasureChain = useCallback(() => settleChain(null), [settleChain])

  /** Back by one click: the last point of the chain with its length, or once no chain is open the last measurement. */
  const takeBackMeasure = useCallback(() => {
    const chain = chainRef.current
    if (!chain) {
      onMeasureTakenBackRef.current?.(null)
      return
    }
    const [before, last] = chain.slice(-2)
    if (before && last) onMeasureTakenBackRef.current?.(measurementId(before.point, last.point))
    settleChain(chain.length > 1 ? chain.slice(0, -1) : null)
  }, [settleChain])

  const undoneRef = useRef(measureUndoNonce)
  useEffect(() => {
    if (measureUndoNonce === undoneRef.current) return
    undoneRef.current = measureUndoNonce
    takeBackMeasure()
  }, [measureUndoNonce, takeBackMeasure])

  return {
    takeBackMeasure,
    measureAt,
    seedMeasureCursor,
    placeMeasureAnchor,
    placeMeasurePoint,
    endMeasureChain,
  }
}

export type IfcViewerMeasure = ReturnType<typeof useIfcViewerMeasure>
