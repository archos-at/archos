'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { animate, type Transition } from 'motion/react'
import {
  motionEntrance,
  motionInstant,
  motionQuickExit,
  useMotionToken,
} from '@/components/motion'

export function FooterDrawer<P extends string>({
  id,
  panel,
  children,
}: {
  id: string
  panel: P | null
  children: (panel: P) => ReactNode
}) {
  const frameRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const enter = useMotionToken(motionEntrance)
  const exit = useMotionToken(motionQuickExit)
  const instant = enter === motionInstant
  const [shown, setShown] = useState<P | null>(panel)
  const growFrom = useRef<number | null>(null)
  const running = useRef<ReturnType<typeof animate> | null>(null)
  const generation = useRef(0)

  const run = ({ duration, ease }: Transition, onUpdate: (share: number) => void) => {
    const controls = animate(0, 1, { duration, ease, onUpdate })
    running.current = controls
    return controls
  }

  const stop = (): void => {
    running.current?.stop()
    running.current = null
  }

  const release = (frame: HTMLElement, body: HTMLElement): void => {
    frame.style.height = ''
    frame.style.overflow = ''
    body.style.opacity = ''
  }

  useLayoutEffect(() => {
    const frame = frameRef.current
    const body = bodyRef.current
    if (panel === shown) {
      if (running.current && frame && body) {
        generation.current++
        stop()
        release(frame, body)
      }
      return
    }
    const turn = ++generation.current
    stop()
    if (!frame || !body || instant) {
      if (frame && body) release(frame, body)
      setShown(panel)
      return
    }
    const height = frame.getBoundingClientRect().height
    if (shown === null) {
      growFrom.current = 0
      setShown(panel)
      return
    }
    const opacity = Number(getComputedStyle(body).opacity)
    const fade = (share: number): void => {
      body.style.opacity = `${opacity * (1 - share)}`
    }
    frame.style.overflow = 'hidden'
    frame.style.height = `${height}px`
    if (panel === null) {
      const shrink = run(exit, (share) => {
        frame.style.height = `${height * (1 - share)}px`
        fade(share)
      })
      void shrink.then(() => {
        if (generation.current !== turn) return
        setShown(null)
      })
      return
    }
    void run(exit, fade).then(() => {
      if (generation.current !== turn) return
      growFrom.current = height
      setShown(panel)
    })
  }, [panel, shown, instant, exit])

  useLayoutEffect(() => {
    const frame = frameRef.current
    const body = bodyRef.current
    if (!frame || !body) return
    if (shown === null) {
      release(frame, body)
      return
    }
    const from = growFrom.current
    if (from === null) return
    growFrom.current = null
    const turn = generation.current
    const reach = (share: number): void => {
      frame.style.height = `${from + (body.offsetHeight - from) * share}px`
      body.style.opacity = `${share}`
    }
    frame.style.overflow = 'hidden'
    reach(0)
    void run(enter, reach).then(() => {
      if (generation.current !== turn) return
      release(frame, body)
      running.current = null
    })
  }, [shown, enter])

  return (
    <div ref={frameRef} id={id} data-panel={shown ?? undefined} data-testid="answer-footer-drawer">
      <div ref={bodyRef}>
        {shown !== null && <div className="pt-2.5 pb-1">{children(shown)}</div>}
      </div>
    </div>
  )
}
