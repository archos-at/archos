import { capturePosthogException } from '@/lib/analytics/posthog'
import { useCallback, useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../lib/reduced-motion'
import type { BimViewerElement } from '../lib/model-index'
import type { Vec3 } from '../lib/viewpoint'
import { quietUnderfoot } from '../lib/pick-through'
import { useIfcViewerMarquee } from './use-ifc-viewer-marquee'
import { continuesWheelGesture, dragSlopFor, isDoubleTap, keyboardCameraStep, pointerDragged, wheelZoomDelta, wheelZooms } from '../lib/viewer-camera'
import { completeMeasurement } from '../lib/viewer-measure'
import { HOVER_BUDGET_MS, KEY_ORBIT_PX, KEY_PAN_PX } from '../components/ifc-viewer-canvas-helpers'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { IfcViewerFrame } from './use-ifc-viewer-frame'
import type { IfcViewerCamera } from './use-ifc-viewer-camera'
import type { IfcViewerMeasure } from './use-ifc-viewer-measure'
import type { IfcViewerWalk } from './use-ifc-viewer-walk'

export function useIfcViewerInput(viewer: IfcViewerState & IfcViewerFrame & IfcViewerCamera & IfcViewerMeasure & IfcViewerWalk) {
  const {
    anchorRef,
    cameraLoopRef,
    canvasRef,
    compact,
    cursorRef,
    elementsRef,
    fitModel,
    frameElement,
    hiddenPickOption,
    hoveredIdRef,
    interactingRef,
    isolatedRef,
    measureAt,
    measuringRef,
    onMeasurePendingRef,
    onMeasureRef,
    onSelectRef,
    onSelectManyRef,
    onHoverRef,
    onContextTargetRef,
    overlayRef,
    planarRef,
    placeMeasurePoint,
    ready,
    rendererRef,
    requestFrame,
    runCameraLoop,
    seedMeasureCursor,
    selectedRef,
    setDragging,
    setHovering,
    sourceUrl,
    walkingRef,
    standingRef,
    standAt,
    lookBy,
    stepBy,
    walkKeyDown,
  } = viewer
  const dragRef = useRef<{
    x: number
    y: number
    originX: number
    originY: number
    button: number
    moved: boolean
    pointerType: string
    pivoted?: boolean
    marquee?: boolean
  } | null>(null)
  const { marqueeRef, showMarquee, hideMarquee, finishMarquee } = useIfcViewerMarquee({
    rendererRef,
    canvasRef,
    isolatedRef,
    hiddenPickOption,
    elementsRef,
    onSelectManyRef,
  })
  const wheelPivotRef = useRef<{ at: number; x: number; y: number; point: Vec3 | null } | null>(null)
  const lastTapRef = useRef<{ at: number; x: number; y: number } | null>(null)
  const touchFramedAtRef = useRef(0)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<{ distance: number; centreX: number; centreY: number } | null>(null)

  const pinchState = (): { distance: number; centreX: number; centreY: number } | null => {
    const [a, b] = [...pointersRef.current.values()]
    if (!a || !b) return null
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      centreX: (a.x + b.x) / 2,
      centreY: (a.y + b.y) / 2,
    }
  }

  const endPointer = (event: React.PointerEvent<HTMLCanvasElement>): void => {
    pointersRef.current.delete(event.pointerId)
    if (pointersRef.current.size < 2) {
      pinchRef.current = null
    } else {
      pinchRef.current = pinchState()
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (pointersRef.current.size === 0) {
      interactingRef.current = false
      setDragging(false)
      if (cameraLoopRef.current === null) requestFrame()
      return
    }
    if (pointersRef.current.size === 1 && dragRef.current === null) {
      const [survivor] = [...pointersRef.current.values()]
      if (survivor) {
        dragRef.current = {
          x: survivor.x,
          y: survivor.y,
          originX: survivor.x,
          originY: survivor.y,
          button: 0,
          moved: true,
          pointerType: 'touch',
        }
      }
    }
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    wheelPivotRef.current = null
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    interactingRef.current = true
    setDragging(true)
    endHover()
    if (pointersRef.current.size >= 2) {
      pinchRef.current = pinchState()
      dragRef.current = null
      return
    }
    if ((event.pointerType || 'mouse') !== 'mouse') stageContextTarget(event.clientX, event.clientY)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      originX: event.clientX,
      originY: event.clientY,
      button: event.button,
      moved: false,
      pointerType: event.pointerType || 'mouse',
      marquee:
        (event.pointerType || 'mouse') === 'mouse' &&
        event.button === 0 &&
        (event.metaKey || event.ctrlKey) &&
        !measuringRef.current,
    }
  }

  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null
    hideMarquee()
    endPointer(event)
  }

  const hoverAffordableRef = useRef(true)
  const hoverFrameRef = useRef<number | null>(null)

  const outline = useCallback(
    (expressId: number | null) => {
      if (hoveredIdRef.current === expressId) return
      hoveredIdRef.current = expressId
      requestFrame()
    },
    [requestFrame]
  )

  const endHover = useCallback(() => {
    setHovering(false)
    onHoverRef.current?.(null)
    outline(null)
  }, [setHovering, onHoverRef, outline])

  const testHover = useCallback((clientX: number, clientY: number) => {
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    if (!renderer?.raycastScene || !canvas || !hoverAffordableRef.current) return
    if (hoverFrameRef.current !== null) return
    hoverFrameRef.current = requestAnimationFrame(() => {
      hoverFrameRef.current = null
      const active = rendererRef.current
      if (!active?.raycastScene) return
      const rect = canvas.getBoundingClientRect()
      const started = performance.now()
      try {
        const hit = active.raycastScene(clientX - rect.left, clientY - rect.top, {
          isolatedIds: isolatedRef.current,
          ...hiddenPickOption(),
        })
        const expressId = hit?.intersection?.expressId
        const found = expressId === undefined ? null : elementsRef.current.find((candidate) => candidate.expressId === expressId)
        const element = found && !quietUnderfoot(found.ifcType, planarRef.current) ? found : null
        setHovering(element !== null)
        outline(element?.expressId ?? null)
        onHoverRef.current?.(element ? { element, x: clientX - rect.left, y: clientY - rect.top } : null)
      } catch {
        hoverAffordableRef.current = false
        endHover()
      }
      if (performance.now() - started > HOVER_BUDGET_MS) {
        hoverAffordableRef.current = false
        endHover()
      }
    })
  }, [hiddenPickOption, endHover, outline])

  useEffect(() => {
    hoverAffordableRef.current = !compact
    return () => {
      if (hoverFrameRef.current !== null) cancelAnimationFrame(hoverFrameRef.current)
      hoverFrameRef.current = null
    }
  }, [compact, sourceUrl])

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current
    if (!renderer) return

    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }

    const previous = pinchRef.current
    if (previous) {
      const current = pinchState()
      if (!current) return
      pinchRef.current = current
      const rect = event.currentTarget.getBoundingClientRect()
      if (previous.distance > 0 && current.distance > 0) {
        renderer
          .getCamera()
          .zoom(
            Math.log(previous.distance / current.distance) * 1000,
            false,
            current.centreX - rect.left,
            current.centreY - rect.top,
            rect.width,
            rect.height
          )
      }
      renderer.getCamera().pan(current.centreX - previous.centreX, current.centreY - previous.centreY)
      requestFrame()
      return
    }

    const drag = dragRef.current
    if (!drag) {
      if (!ready) return
      if (measuringRef.current) {
        outline(null)
        cursorRef.current = measureAt(event.clientX, event.clientY)
        overlayRef.current?.setPending(anchorRef.current, cursorRef.current)
        requestFrame()
        return
      }
      testHover(event.clientX, event.clientY)
      return
    }
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    const wasMoved = drag.moved
    if (
      pointerDragged(
        { x: drag.originX, y: drag.originY },
        { x: event.clientX, y: event.clientY },
        dragSlopFor(drag.pointerType)
      )
    ) {
      drag.moved = true
    }
    if (drag.marquee) {
      if (drag.moved) showMarquee({ x: drag.originX, y: drag.originY }, { x: event.clientX, y: event.clientY })
      return
    }
    if (drag.pointerType !== 'mouse' && !drag.moved) return
    drag.x = event.clientX
    drag.y = event.clientY
    if (drag.pointerType !== 'mouse' && !wasMoved) return
    if (walkingRef.current && standingRef.current) {
      lookBy(dx, dy)
      return
    }
    if (planarRef.current || drag.button === 1 || drag.button === 2 || event.shiftKey) {
      renderer.getCamera().pan(dx, dy)
    } else {
      if (!drag.pivoted) {
        drag.pivoted = true
        if (selectedRef.current === null) renderer.getCamera().setOrbitCenter(surfaceAt(drag.originX, drag.originY))
      }
      renderer.getCamera().orbit(dx, dy)
    }
    runCameraLoop()
  }

  const pickAt = useCallback(async (clientX: number, clientY: number): Promise<BimViewerElement | null> => {
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    if (!renderer || !canvas) return null
    const rect = canvas.getBoundingClientRect()
    const hit = await renderer.pick(
      Math.round(clientX - rect.left),
      Math.round(clientY - rect.top),
      { isolatedIds: isolatedRef.current, ...hiddenPickOption() }
    )
    const expressId = hit?.expressId
    if (expressId === undefined) return null
    return elementsRef.current.find((candidate) => candidate.expressId === expressId) ?? null
  }, [hiddenPickOption])

  const surfaceAt = useCallback((clientX: number, clientY: number): Vec3 | null => {
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    if (!renderer?.raycastScene || !canvas) return null
    const rect = canvas.getBoundingClientRect()
    try {
      const hit = renderer.raycastScene(clientX - rect.left, clientY - rect.top, {
        isolatedIds: isolatedRef.current,
        ...hiddenPickOption(),
      })
      return hit ? { ...hit.intersection.point } : null
    } catch {
      return null
    }
  }, [hiddenPickOption])

  const handlePointerUp = async (event: React.PointerEvent<HTMLCanvasElement>) => {
    const wasPinching = pinchRef.current !== null
    const drag = dragRef.current
    dragRef.current = null
    endPointer(event)
    if (wasPinching) return
    if (drag?.marquee && drag.moved) {
      await finishMarquee({ x: drag.originX, y: drag.originY }, { x: event.clientX, y: event.clientY })
      return
    }
    if (!rendererRef.current || !drag || drag.moved) return
    if (drag.button === 2) {
      openMenuAt(event.currentTarget, event.clientX, event.clientY)
      return
    }
    if (drag.button !== 0) return

    if (measuringRef.current) {
      placeMeasurePoint(event.clientX, event.clientY)
      return
    }
    if (walkingRef.current && standAt(event.clientX, event.clientY)) return

    if (drag.pointerType !== 'mouse') {
      const tap = { at: performance.now(), x: event.clientX, y: event.clientY }
      const doubled = isDoubleTap(lastTapRef.current, tap)
      lastTapRef.current = doubled ? null : tap
      if (doubled) {
        touchFramedAtRef.current = tap.at
        await frameAt(event.clientX, event.clientY)
        return
      }
    }

    try {
      const add = event.shiftKey || event.metaKey || event.ctrlKey
      onSelectRef.current?.(await pickAt(event.clientX, event.clientY), { add })
    } catch {
      onSelectRef.current?.(null)
    }
  }

  const frameAt = async (clientX: number, clientY: number) => {
    const renderer = rendererRef.current
    if (!renderer || !ready) return
    if (measuringRef.current || walkingRef.current) return
    try {
      const element = await pickAt(clientX, clientY)
      if (!element) {
        fitModel()
        return
      }
      onSelectRef.current?.(element)
      frameElement(element.expressId)
    } catch (error) {
      capturePosthogException(error, { source: 'ifc-viewer-pick' })
    }
  }

  const stageContextTarget = (clientX: number, clientY: number): void => {
    const renderer = rendererRef.current
    const canvas = canvasRef.current
    const stage = onContextTargetRef.current
    if (!renderer || !canvas || !stage) return
    const rect = canvas.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    let hit: ReturnType<NonNullable<typeof renderer.raycastScene>> = null
    try {
      hit = renderer.raycastScene(x, y, { isolatedIds: isolatedRef.current, ...hiddenPickOption() })
    } catch {
      hit = null
    }
    const expressId = hit?.intersection.expressId
    stage({
      x,
      y,
      element: expressId === undefined ? null : (elementsRef.current.find((candidate) => candidate.expressId === expressId) ?? null),
      atMetres: hit ? hit.intersection.point.y : null,
    })
  }

  const stageSelectionTarget = (): void => {
    const selected = selectedRef.current ?? null
    const element = selected === null ? null : (elementsRef.current.find((candidate) => candidate.expressId === selected) ?? null)
    onContextTargetRef.current?.({ x: 0, y: 0, element, atMetres: null })
  }

  const openMenuAt = (canvas: HTMLCanvasElement, clientX: number, clientY: number): void => {
    if (!onContextTargetRef.current) return
    canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, button: 2 }))
  }

  const handleContextMenu = (event: React.MouseEvent<HTMLCanvasElement>): void => {
    const native = event.nativeEvent
    const pointerType = 'pointerType' in native ? String(native.pointerType) : ''
    const releaseDecides = native.isTrusted && native.button === 2 && pointerType !== 'touch' && pointerType !== 'pen'
    if (releaseDecides || !ready || !onContextTargetRef.current) {
      event.preventDefault()
      return
    }
    endHover()
    if (!native.isTrusted || pointerType === 'touch' || pointerType === 'pen') stageContextTarget(event.clientX, event.clientY)
    else stageSelectionTarget()
  }

  const handleDoubleClick = async (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (performance.now() - touchFramedAtRef.current < 600) return
    await frameAt(event.clientX, event.clientY)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      const renderer = rendererRef.current
      if (!renderer) return
      if (!wheelZooms(event, compact, document.activeElement === canvas)) return
      event.preventDefault()
      if (walkingRef.current && standingRef.current) {
        stepBy(event.deltaY)
        return
      }
      const rect = canvas.getBoundingClientRect()
      const at = { at: event.timeStamp, x: event.clientX, y: event.clientY }
      const previous = wheelPivotRef.current
      const reuse = continuesWheelGesture(previous, at) && previous !== null
      const point = reuse ? previous.point : surfaceAt(event.clientX, event.clientY)
      wheelPivotRef.current = reuse ? { ...previous, at: at.at } : { ...at, point }
      renderer
        .getCamera()
        .zoom(
          wheelZoomDelta(event.deltaY, event.deltaMode, rect.height, event.ctrlKey),
          false,
          event.clientX - rect.left,
          event.clientY - rect.top,
          rect.width,
          rect.height,
          false,
          point ?? undefined
        )
      runCameraLoop()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [runCameraLoop, compact, surfaceAt, stepBy])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    wheelPivotRef.current = null
    const renderer = rendererRef.current
    if (!renderer || !ready || walkKeyDown(event)) return
    const step = keyboardCameraStep(event.key)
    if (step === null) {
      if ((event.key === 'f' || event.key === 'F' || event.key === 'Home') && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        fitModel()
      }
      if ((event.key === 'Enter' || event.key === ' ') && measuringRef.current) {
        event.preventDefault()
        const cursor = cursorRef.current ?? seedMeasureCursor()
        if (cursor) {
          const pending = anchorRef.current
          if (!pending) {
            anchorRef.current = cursor
            onMeasurePendingRef.current?.(true)
          } else {
            const measurement = completeMeasurement(pending, cursor)
            if (measurement) {
              anchorRef.current = null
              onMeasurePendingRef.current?.(false)
              onMeasureRef.current?.(measurement)
            }
          }
          overlayRef.current?.setPending(anchorRef.current, cursor)
          requestFrame()
        }
        return
      }
      if (event.key === 'Escape' && measuringRef.current && anchorRef.current) {
        event.preventDefault()
        event.stopPropagation()
        anchorRef.current = null
        onMeasurePendingRef.current?.(false)
        overlayRef.current?.setPending(null, cursorRef.current)
        requestFrame()
      }
      return
    }
    event.preventDefault()
    const camera = renderer.getCamera()
    if (step.kind === 'zoom') {
      const rect = event.currentTarget.getBoundingClientRect()
      camera.zoom(step.amount, !prefersReducedMotion(), rect.width / 2, rect.height / 2, rect.width, rect.height)
    } else if (planarRef.current || event.shiftKey) {
      camera.pan(step.x * KEY_PAN_PX, step.y * KEY_PAN_PX, !prefersReducedMotion())
    } else {
      camera.orbit(step.x * KEY_ORBIT_PX, step.y * KEY_ORBIT_PX, !prefersReducedMotion())
    }
    runCameraLoop()
  }

  return {
    marqueeRef,
    dragRef,
    lastTapRef,
    touchFramedAtRef,
    pointersRef,
    pinchRef,
    pinchState,
    endPointer,
    handlePointerDown,
    handlePointerCancel,
    handlePointerMove,
    pickAt,
    handlePointerUp,
    frameAt,
    handleDoubleClick,
    hoverAffordableRef,
    hoverFrameRef,
    testHover,
    endHover,
    handleKeyDown,
    handleContextMenu,
  }
}
