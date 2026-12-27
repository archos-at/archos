import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '@/components/motion'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { alongFlight, heldWhileWidening, settling, type FlightPose } from '../lib/camera-flight'
import { extentOf } from '../lib/section-axis'
import { layStill, type StillFrame } from '../lib/still-frame'
import type { WorldBox } from '@/lib/annotations/view-frame'
import type { BimSection } from '../lib/viewer-camera'
import type { IfcViewerState } from './use-ifc-viewer-state'

const GLIDE_MS = 700
const TO_GLASS_MS = 200
const TO_SOLID_MS = 260
/** How long the building turns to glass before anything moves. */
const LEAD_MS = 140
const RECOLOUR_MS = 180
const FLAT_METRES = 0.6
const GLASS_ALPHA = 0.1

const between = (from: number, to: number, share: number): number => from + (to - from) * share

function useGlide(): { run: (leadMs: number, step: (settled: number) => void, done?: () => void) => void; stop: () => void } {
  const frame = useRef<number | null>(null)
  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
  }, [])
  const run = useCallback(
    (leadMs: number, step: (settled: number) => void, done?: () => void) => {
      stop()
      if (prefersReducedMotion()) {
        step(1)
        done?.()
        return
      }
      const start = performance.now() + leadMs
      const tick = (now: number): void => {
        const share = Math.min(1, Math.max(0, (now - start) / GLIDE_MS))
        step(settling(share))
        frame.current = share < 1 ? requestAnimationFrame(tick) : null
        if (share === 1) done?.()
      }
      frame.current = requestAnimationFrame(tick)
    },
    [stop],
  )
  useEffect(() => stop, [stop])
  return useRef({ run, stop }).current
}

interface Glass {
  keep: Set<number> | null
  alpha: number
  flatsTheCutPasses?: ReadonlySet<number>
}

function flatAbove(cutAt: number, elements: readonly { expressId: number }[], boxOf: (expressId: number) => WorldBox | null): Set<number> {
  const flat = elements.filter(({ expressId }) => {
    const box = boxOf(expressId)
    return box !== null && box.min.y >= cutAt && box.max.y - box.min.y < FLAT_METRES
  })
  return new Set(flat.map(({ expressId }) => expressId))
}

/** Cut, glass and lens move into place together: the building is glass while its cut travels, and dissolves into the storey that lies open once it has arrived. */
export function useStageGlide(viewer: IfcViewerState) {
  const { canvasRef, colouredRef, elementsRef, glides, rendererRef, section, xrayKeepIds } = viewer
  const drawRef = useRef<() => void>(() => {})
  const paintRef = useRef<() => void>(() => {})
  const shownSectionRef = useRef<BimSection | null>(section)
  const glassRef = useRef<Glass>({ keep: xrayKeepIds, alpha: GLASS_ALPHA })
  const stillRef = useRef<StillFrame | null>(null)
  const leadUntilRef = useRef(0)
  const [travelling, setTravelling] = useState(false)
  const travel = useGlide()
  const lens = useGlide()
  const flight = useGlide()
  const flyingRef = useRef(false)

  /** The details beside the plan close as the check opens: the plan keeps its place on the wider stage. */
  useLayoutEffect(() => {
    if (!glides) return
    const canvas = canvasRef.current
    const camera = rendererRef.current?.getCamera()
    if (!canvas?.height || !camera || camera.getProjectionMode() !== 'orthographic') return
    const stage = { height: canvas.clientHeight, before: (canvas.width * canvas.clientHeight) / canvas.height, now: canvas.clientWidth }
    if (Math.abs(stage.now - stage.before) < 2) return
    const { position, target } = heldWhileWidening({ position: camera.getPosition(), target: camera.getTarget(), up: camera.getUp() }, camera.getOrthoSize(), stage)
    camera.setTarget(target.x, target.y, target.z)
    camera.setPosition(position.x, position.y, position.z)
    paintRef.current()
  }, [glides, canvasRef, rendererRef])
  const layStillOfNow = useCallback((): void => {
    stillRef.current?.dissolve(0)
    paintRef.current()
    stillRef.current = layStill(canvasRef.current, TO_SOLID_MS)
  }, [canvasRef])
  const dissolveStill = useCallback((ms: number = TO_SOLID_MS): void => {
    stillRef.current?.dissolve(ms)
    stillRef.current = null
  }, [])
  useEffect(() => () => dissolveStill(0), [dissolveStill])

  const { colorOverrides } = viewer
  useLayoutEffect(() => {
    if (!glides || stillRef.current) return
    layStillOfNow()
    if (!stillRef.current) return
    dissolveStill(RECOLOUR_MS)
    leadUntilRef.current = performance.now() + LEAD_MS
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only new colours are dissolved into
  }, [colorOverrides])

  const atMetres = section?.atMetres ?? null
  const level = section !== null && !section.axis
  const glass = xrayKeepIds !== null
  const solidRef = useRef(!glass)
  useLayoutEffect(() => {
    const held = shownSectionRef.current
    const top = extentOf(rendererRef.current?.getModelBounds() ?? undefined, 'y')?.maxMetres
    const from = held?.atMetres ?? top
    const to = section?.atMetres ?? top
    const arrive = (): void => {
      shownSectionRef.current = section
      glassRef.current = { keep: xrayKeepIds, alpha: glass ? GLASS_ALPHA : 1 }
      solidRef.current = !glass
      setTravelling(false)
    }
    if (!glides || held?.axis || !(level || section === null) || from === undefined || to === undefined || (from === to && solidRef.current === !glass)) {
      travel.stop()
      dissolveStill(0)
      arrive()
      return
    }
    if (solidRef.current) {
      layStillOfNow()
      dissolveStill(TO_GLASS_MS)
      leadUntilRef.current = performance.now() + LEAD_MS
      solidRef.current = false
    }
    const start = Math.max(from, to)
    shownSectionRef.current = start === top ? null : { atMetres: start, flipped: false }
    const scene = rendererRef.current?.getScene()
    glassRef.current = {
      keep: xrayKeepIds ?? new Set(colouredRef.current?.keys() ?? []),
      alpha: GLASS_ALPHA,
      flatsTheCutPasses: scene && to < start ? flatAbove(to, elementsRef.current ?? [], (id) => scene.getEntityBoundingBox(id)) : undefined,
    }
    setTravelling(true)
    travel.run(
      Math.max(0, leadUntilRef.current - performance.now()),
      (settled) => {
        shownSectionRef.current = start === top && to === top ? null : { atMetres: between(start, to, settled), flipped: false }
        drawRef.current()
      },
      () => {
        if (!glass) layStillOfNow()
        arrive()
        if (section === null) dissolveStill()
        drawRef.current()
      },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a glide starts for a new height or for glass only, not for a new object that says the same
  }, [atMetres, level, section?.axis, section?.flipped, glass, glides])

  useLayoutEffect(() => {
    if (!travelling && xrayKeepIds) glassRef.current = { keep: xrayKeepIds, alpha: GLASS_ALPHA }
  }, [travelling, xrayKeepIds])

  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null)
  const forgetWaiting = useCallback(() => {
    if (waiting.current !== null) clearTimeout(waiting.current)
    waiting.current = null
  }, [])
  const afterLead = useCallback((move: () => void, leastMs = 0) => {
    forgetWaiting()
    const left = Math.max(leastMs, leadUntilRef.current - performance.now())
    if (left > 0) waiting.current = setTimeout(move, left)
    else move()
  }, [forgetWaiting])
  useEffect(() => forgetWaiting, [forgetWaiting])

  const glidesRef = useRef(glides)
  glidesRef.current = glides
  const shiftLens = useCallback(
    (renderer: RendererLike, to: number) => {
      const camera = renderer.getCamera()
      const from = glidesRef.current ? camera.getLensShift().x : to
      if (Math.abs(from - to) < 0.001) {
        lens.stop()
        camera.setLensShift(to, 0)
        return
      }
      lens.run(0, (settled) => {
        camera.setLensShift(between(from, to, settled), 0)
        drawRef.current()
      })
    },
    [lens],
  )

  const endFlight = useCallback((): void => {
    flight.stop()
    flyingRef.current = false
  }, [flight])
  useLayoutEffect(() => {
    if (!glides) endFlight()
  }, [glides, endFlight])
  const land = useCallback((): void => {
    endFlight()
    drawRef.current()
  }, [endFlight])
  const letThePersonTakeOver = useCallback((): void => {
    forgetWaiting()
    if (!flyingRef.current) return
    lens.stop()
    land()
  }, [forgetWaiting, land, lens])
  useEffect(() => {
    const canvas = canvasRef.current
    canvas?.addEventListener('pointerdown', letThePersonTakeOver)
    canvas?.addEventListener('wheel', letThePersonTakeOver, { passive: true })
    return () => {
      canvas?.removeEventListener('pointerdown', letThePersonTakeOver)
      canvas?.removeEventListener('wheel', letThePersonTakeOver)
    }
  }, [canvasRef, letThePersonTakeOver])

  const flyTo = useCallback(
    (renderer: RendererLike, to: FlightPose) => {
      const camera = renderer.getCamera()
      camera.stopInertia()
      const from = { position: camera.getPosition(), target: camera.getTarget(), up: camera.getUp() }
      void camera.animateToWithUp(from.position, from.target, from.up, 0)
      flyingRef.current = true
      flight.run(
        0,
        (settled) => {
          const { position, target, up } = alongFlight(from, to, settled)
          camera.setUp(up.x, up.y, up.z)
          camera.setTarget(target.x, target.y, target.z)
          camera.setPosition(position.x, position.y, position.z)
          drawRef.current()
        },
        land,
      )
    },
    [flight, land],
  )

  return { flyTo, endFlight, letThePersonTakeOver, flyingRef, drawRef, paintRef, shownSectionRef, glassRef, glassy: travelling || glass, travelling, shiftLens, afterLead, dissolveStill }
}

export type StageGlide = ReturnType<typeof useStageGlide>
