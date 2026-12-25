import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '@/components/motion'
import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { alongFlight, settling, type FlightPose } from '../lib/camera-flight'
import { extentOf } from '../lib/section-axis'
import { layStill, type StillFrame } from '../lib/still-frame'
import type { BimSection } from '../lib/viewer-camera'
import type { IfcViewerState } from './use-ifc-viewer-state'

const GLIDE_MS = 700
const TO_GLASS_MS = 200
const TO_SOLID_MS = 260
/** How long the building turns to glass before anything moves. */
const LEAD_MS = 140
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

/** Cut, glass and lens move into place together: the building is glass while its cut travels, and dissolves into the storey that lies open once it has arrived. */
export function useStageGlide(viewer: IfcViewerState) {
  const { canvasRef, colouredRef, glides, rendererRef, section, xrayKeepIds } = viewer
  const drawRef = useRef<() => void>(() => {})
  const paintRef = useRef<() => void>(() => {})
  const shownSectionRef = useRef<BimSection | null>(section)
  const glassRef = useRef<{ keep: Set<number> | null; alpha: number }>({ keep: xrayKeepIds, alpha: GLASS_ALPHA })
  const stillRef = useRef<StillFrame | null>(null)
  const leadUntilRef = useRef(0)
  const [travelling, setTravelling] = useState(false)
  const travel = useGlide()
  const lens = useGlide()
  const flight = useGlide()
  const flyingRef = useRef(false)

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
    leadUntilRef.current = 0
    if (solidRef.current) {
      layStillOfNow()
      dissolveStill(TO_GLASS_MS)
      leadUntilRef.current = performance.now() + LEAD_MS
      solidRef.current = false
    }
    const start = Math.max(from, to)
    shownSectionRef.current = start === top ? null : { atMetres: start, flipped: false }
    glassRef.current = { keep: xrayKeepIds ?? new Set(colouredRef.current?.keys() ?? []), alpha: GLASS_ALPHA }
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
  const afterLead = useCallback((move: () => void) => {
    if (waiting.current !== null) clearTimeout(waiting.current)
    const left = leadUntilRef.current - performance.now()
    waiting.current = null
    if (left > 0) waiting.current = setTimeout(move, left)
    else move()
  }, [])
  useEffect(
    () => () => {
      if (waiting.current !== null) clearTimeout(waiting.current)
    },
    [],
  )

  const shiftLens = useCallback(
    (renderer: RendererLike, to: number) => {
      const camera = renderer.getCamera()
      const from = glides ? camera.getLensShift().x : to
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
    [glides, lens],
  )

  const land = useCallback((): void => {
    flight.stop()
    flyingRef.current = false
    drawRef.current()
  }, [flight])
  /** A person who takes hold of the model stops the flight where it is. */
  useEffect(() => {
    const canvas = canvasRef.current
    const take = (): void => {
      if (!flyingRef.current) return
      lens.stop()
      land()
    }
    canvas?.addEventListener('pointerdown', take)
    canvas?.addEventListener('wheel', take, { passive: true })
    return () => {
      canvas?.removeEventListener('pointerdown', take)
      canvas?.removeEventListener('wheel', take)
    }
  }, [canvasRef, land, lens])

  const flyTo = useCallback(
    (renderer: RendererLike, to: FlightPose) => {
      const camera = renderer.getCamera()
      camera.stopInertia()
      const from = { position: camera.getPosition(), target: camera.getTarget(), up: camera.getUp() }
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

  return { flyTo, flyingRef, drawRef, paintRef, shownSectionRef, glassRef, glassy: travelling || glass, travelling, shiftLens, afterLead, dissolveStill }
}

export type StageGlide = ReturnType<typeof useStageGlide>
