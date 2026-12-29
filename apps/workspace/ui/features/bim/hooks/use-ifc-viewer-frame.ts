import { capturePosthog, capturePosthogException } from '@/lib/analytics/posthog'
import { useCallback, useEffect, useRef } from 'react'
import type { RenderOptions } from '@ifc-lite/renderer'
import { rendererSectionPlane } from '../lib/viewer-camera'
import { sectionBoxAround } from '../lib/section-box'
import { axisOf, extentOf } from '../lib/section-axis'
import { capStyle, selectedCapHighlight } from '../lib/plan-cut'
import { notifyCameraFrame, pixelsPerMetre } from '../lib/camera-frame'
import { drawHiddenIds, pickHiddenIds, volumeIds } from '../lib/pick-through'
import type { Vec3 } from '../lib/viewpoint'
import { interactiveFrameOptions } from '../lib/viewer-performance'
import { FramePace, type FramePaceSummary } from '../lib/frame-pace'
import {
  observeViewerTheme,
  VIEWER_CLEAR_COLOR,
  viewerEnhancement,
  viewerEnhancementCompact,
  viewerEnvironment,
  viewerOverlayTheme,
} from '../lib/viewer-scene'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import type { IfcViewerState } from './use-ifc-viewer-state'
import type { StageGlide } from './use-stage-glide'

/** How long after a frame the renderer's own redraw requests are honoured: shaders, LOD builds and restored batches land asynchronously. */
const RENDER_REQUEST_WATCH_MS = 3000

function reportPace(renderer: RendererLike, pace: FramePaceSummary): void {
  const stats = renderer.getFrameStats()
  capturePosthog('ifc_viewer_frame_pace', {
    frames: pace.frames,
    p50_ms: pace.p50Ms,
    p95_ms: pace.p95Ms,
    slow_share: pace.slowShare,
    draw_calls: stats?.drawCalls ?? null,
    batches_drawn: stats?.batchesDrawn ?? null,
    gpu_mb: Math.round(renderer.getScene().getResidentGpuBytes().total / 1_048_576),
  })
}

function unpainted(): (marked: ReadonlySet<number> | null | undefined, coloured: ReadonlyMap<number, unknown> | undefined) => Set<number> | null {
  let held: { marked: unknown; coloured: unknown; ids: Set<number> } | null = null
  return (marked, coloured) => {
    if (!marked || marked.size === 0) return null
    if (held?.marked !== marked || held.coloured !== coloured) held = { marked, coloured, ids: new Set([...marked].filter((id) => !coloured?.has(id))) }
    return held.ids.size > 0 ? held.ids : null
  }
}

export function useIfcViewerFrame(viewer: IfcViewerState & StageGlide) {
  const {
    boxedRef,
    canvasRef,
    colouredRef,
    compactRef,
    drawRef,
    elementsRef,
    flyingRef,
    glassRef,
    hiddenRef,
    hoveredIdRef,
    interactingRef,
    isolatedRef,
    overlayBaseRef,
    overlayRef,
    paintRef,
    pickedRef,
    rendererRef,
    selectedRef,
    shownSectionRef,
    streamingRef,
    themeRef,
    xrayRef,
  } = viewer
  const drawnPastRef = useRef<{ elements: unknown; hidden: unknown; isolated: unknown; selected: number | null; picked: unknown; coloured: unknown; passed: unknown; isCut: boolean; volumes: ReadonlySet<number>; ids: Set<number> } | null>(null)
  const drawHiddenOption = useCallback((): { hiddenIds?: Set<number> } => {
    const elements = elementsRef.current
    const hidden = hiddenRef.current
    const isolated = isolatedRef.current
    const selected = selectedRef.current
    const picked = pickedRef.current
    const isCut = shownSectionRef.current !== null
    const coloured = glassRef.current.alpha < 1 && glassRef.current.keep ? colouredRef.current : undefined
    const { flatsTheCutPasses: passed } = glassRef.current
    const cached = drawnPastRef.current
    if (cached?.elements !== elements || cached.hidden !== hidden || cached.isolated !== isolated || cached.selected !== selected || cached.picked !== picked || cached.coloured !== coloured || cached.passed !== passed || cached.isCut !== isCut) {
      const volumes = cached?.elements === elements ? cached.volumes : volumeIds(elements)
      const shown = [...(picked ?? []), ...(coloured?.keys() ?? []), ...(selected === null || (isCut && colouredRef.current?.has(selected)) ? [] : [selected])]
      drawnPastRef.current = { elements, hidden, isolated, selected, picked, coloured, passed, isCut, volumes, ids: new Set([...drawHiddenIds(hidden, volumes, isolated, shown), ...(passed ?? [])]) }
    }
    const ids = drawnPastRef.current?.ids
    return ids && ids.size > 0 ? { hiddenIds: ids } : {}
  }, [])
  const pickedPastRef = useRef<{ elements: unknown; hidden: unknown; isolated: unknown; volumes: ReadonlySet<number>; ids: Set<number> } | null>(null)
  const hiddenPickOption = useCallback((): { hiddenIds?: Set<number> } => {
    const elements = elementsRef.current
    const hidden = hiddenRef.current
    const isolated = isolatedRef.current
    const cached = pickedPastRef.current
    if (cached?.elements !== elements || cached.hidden !== hidden || cached.isolated !== isolated) {
      const volumes = cached?.elements === elements ? cached.volumes : volumeIds(elements)
      pickedPastRef.current = { elements, hidden, isolated, volumes, ids: pickHiddenIds(hidden, volumes, isolated) }
    }
    const ids = pickedPastRef.current?.ids
    return ids && ids.size > 0 ? { hiddenIds: ids } : {}
  }, [])

  const raycastAt = useCallback(
    (clientX: number, clientY: number, options?: Parameters<RendererLike['raycastScene']>[2]) => {
      const renderer = rendererRef.current
      const canvas = canvasRef.current
      if (!renderer || !canvas) return null
      const rect = canvas.getBoundingClientRect()
      return renderer.raycastScene(clientX - rect.left, clientY - rect.top, { isolatedIds: isolatedRef.current, ...hiddenPickOption(), ...options })
    },
    [hiddenPickOption]
  )

  const renderFailedRef = useRef(false)
  const drawOverlay = useCallback((renderer: RendererLike) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    try {
      const camera = renderer.getCamera()
      const project = (point: Vec3) => camera.projectToScreen(point, width, height)
      overlayRef.current?.update(project)
      const pose = { position: camera.getPosition(), target: camera.getTarget(), up: camera.getUp() }
      notifyCameraFrame(canvas, { ...pose, pixelsPerMetre: pixelsPerMetre(pose, project), project })
    } catch {
      // A camera mid-teardown is a frame without an overlay, not a crash.
    }
  }, [])

  const capHighlightRef = useRef<{ key: string; value: ReturnType<typeof selectedCapHighlight> }>({
    key: '',
    value: null,
  })
  const capHighlight = useCallback((selectedId: number | null, theme: 'light' | 'dark') => {
    const key = `${theme}:${selectedId}`
    if (capHighlightRef.current.key !== key)
      capHighlightRef.current = { key, value: selectedCapHighlight(selectedId, theme) }
    return capHighlightRef.current.value
  }, [])

  const boxRef = useRef<{ id: number | null; box: ReturnType<typeof sectionBoxAround> }>({ id: null, box: null })
  const sectionBox = useCallback((renderer: RendererLike | null) => {
    const id = boxedRef.current
    if (boxRef.current.id !== id || (id !== null && boxRef.current.box === null))
      boxRef.current = { id, box: id === null ? null : sectionBoxAround(renderer?.getScene().getEntityBoundingBox(id)) }
    return boxRef.current.box
  }, [])

  const markedRef = useRef(unpainted())
  const frameOptions = useCallback((): RenderOptions => {
    const renderer = rendererRef.current
    const theme = themeRef.current
    const section = shownSectionRef.current
    const { keep, alpha } = glassRef.current
    const box = sectionBox(renderer)
    const coloured = colouredRef.current
    const picks = markedRef.current(xrayRef.current?.size ? xrayRef.current : pickedRef.current, coloured)
    const selected = selectedRef.current
    const painted = selected !== null && coloured?.has(selected) === true
    const hovered = hoveredIdRef.current
    return {
      isolatedIds: isolatedRef.current,
      ...drawHiddenOption(),
      selectedId: painted ? null : selected,
      hoverOutline: hovered !== null && hovered !== selected ? { id: hovered } : painted ? { id: selected } : null,
      ghostExceptIds: keep && keep.size > 0 ? keep : null,
      ...(picks ? { selectedIds: picks } : {}),
      ghostAlpha: alpha,
      clearColor: VIEWER_CLEAR_COLOR[theme],
      environment: viewerEnvironment(theme),
      visualEnhancement: compactRef.current ? viewerEnhancementCompact() : viewerEnhancement(),
      sectionPlane: section
        ? { ...rendererSectionPlane(section, extentOf(renderer?.getModelBounds(), axisOf(section))), capStyle: capStyle(theme) }
        : undefined,
      capHighlight: section ? capHighlight(painted ? null : selected, theme) : null,
      ...(box ? { clipBox: box } : {}),
    }
  }, [capHighlight, drawHiddenOption, sectionBox])

  const frameRef = useRef<number | null>(null)
  const cameraLoopRef = useRef<number | null>(null)
  const watchRef = useRef<{ frame: number | null; until: number }>({ frame: null, until: 0 })
  const drawFrameRef = useRef<(interacting?: boolean) => void>(() => {})
  const watchRequests = useCallback(() => {
    const watch = watchRef.current
    watch.until = performance.now() + RENDER_REQUEST_WATCH_MS
    if (watch.frame !== null) return
    const tick = (now: number) => {
      watch.frame = null
      const renderer = rendererRef.current
      if (!renderer) return
      const busy = frameRef.current !== null || cameraLoopRef.current !== null
      if (!busy && renderer.consumeRenderRequest?.()) {
        drawFrameRef.current()
        return
      }
      if (now < watch.until) watch.frame = requestAnimationFrame(tick)
    }
    watch.frame = requestAnimationFrame(tick)
  }, [])

  const paceRef = useRef(new FramePace())
  const drawFrame = useCallback(
    (interacting: boolean = interactingRef.current) => {
      const renderer = rendererRef.current
      if (!renderer) return false
      let drawn = false
      try {
        drawn = renderer.renderWithResult({
          ...frameOptions(),
          isStreaming: streamingRef.current,
          isInteracting: interacting,
          ...interactiveFrameOptions(),
        })
      } catch (error) {
        if (!renderFailedRef.current) {
          renderFailedRef.current = true
          capturePosthogException(error, { source: 'ifc-viewer-render' })
        }
      }
      const pace = paceRef.current.note(performance.now(), interacting)
      if (pace) reportPace(renderer, pace)
      drawOverlay(renderer)
      watchRequests()
      return drawn
    },
    [drawOverlay, frameOptions, watchRequests]
  )
  drawFrameRef.current = drawFrame

  const requestFrame = useCallback(() => {
    if (frameRef.current !== null) return
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      drawFrame(interactingRef.current || flyingRef.current)
    })
  }, [drawFrame])

  /** A glide changes what the next frame shows; a flying camera draws that frame anyway, so nothing is drawn twice. */
  drawRef.current = () => {
    if (cameraLoopRef.current === null) requestFrame()
  }

  paintRef.current = () => drawFrame(false)

  const stopFrames = useCallback(() => {
    for (const ref of [frameRef, cameraLoopRef]) {
      if (ref.current !== null) cancelAnimationFrame(ref.current)
      ref.current = null
    }
    const watch = watchRef.current
    if (watch.frame !== null) cancelAnimationFrame(watch.frame)
    watch.frame = null
  }, [])

  useEffect(
    () =>
      observeViewerTheme((theme) => {
        themeRef.current = theme
        const base = overlayBaseRef.current
        if (base) rendererRef.current?.setOverlayTheme(viewerOverlayTheme(base, theme))
        requestFrame()
      }),
    [requestFrame]
  )

  const lastFrameRef = useRef(0)
  const onRestRef = useRef<(() => void) | null>(null)
  const runCameraLoop = useCallback((onRest?: (() => void) | null) => {
    if (onRest !== undefined) onRestRef.current = onRest
    if (cameraLoopRef.current !== null) return
    lastFrameRef.current = performance.now()
    const step = (now: number) => {
      const deltaSeconds = Math.min((now - lastFrameRef.current) / 1000, 0.1)
      lastFrameRef.current = now
      const renderer = rendererRef.current
      if (!renderer) {
        cameraLoopRef.current = null
        return
      }
      let moving = false
      try {
        moving = renderer.getCamera().update(deltaSeconds)
      } catch {
        moving = false
      }
      drawFrame(interactingRef.current || moving)
      cameraLoopRef.current = moving ? requestAnimationFrame(step) : null
      if (moving) return
      onRestRef.current?.()
      onRestRef.current = null
    }
    cameraLoopRef.current = requestAnimationFrame(step)
  }, [drawFrame])

  return {
    hiddenPickOption,
    raycastAt,
    frameOptions,
    drawFrame,
    requestFrame,
    cameraLoopRef,
    runCameraLoop,
    stopFrames,
  }
}

export type IfcViewerFrame = ReturnType<typeof useIfcViewerFrame>
