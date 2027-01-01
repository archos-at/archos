'use client'

import { useRef, type JSX, type ReactNode } from 'react'
import { AnimatePresence } from 'motion/react'
import { motionInstant, motionQuickExit } from '@/components/motion'
import { usePresenceAnimation, type PresenceFrames } from '@/components/motion/presence-animation'
import { cn } from '@/lib/utils'

const opacityOf = (element: HTMLElement): number => Number(getComputedStyle(element).opacity || 1)

const FADE: PresenceFrames = {
  read: (element) => ({ opacity: opacityOf(element) }),
  open: () => ({ opacity: 1 }),
  closed: () => ({ opacity: 0 }),
}

const SINK: PresenceFrames = {
  read: (element) => ({ opacity: opacityOf(element), translate: getComputedStyle(element).translate || 'none' }),
  open: () => ({ opacity: 1, translate: '0 0' }),
  closed: () => ({ opacity: 0, translate: '0 1rem' }),
}

/** A document's side panel or sheet, which gives its room back at once and fades out over what took it. */
export function SidePanelPresence({ open, side, children }: { open: boolean; side: boolean; children: ReactNode }): JSX.Element {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <PanelFrame key="panel" side={side}>
          {children}
        </PanelFrame>
      )}
    </AnimatePresence>
  )
}

function PanelFrame({ side, children }: { side: boolean; children: ReactNode }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null)
  const present = usePresenceAnimation(frame, side ? FADE : SINK, motionInstant, motionQuickExit)
  return (
    <div
      ref={frame}
      inert={!present}
      data-testid="side-panel-frame"
      data-leaving={present ? undefined : ''}
      className={cn(
        present ? 'contents' : 'pointer-events-none absolute',
        !present && (side ? 'inset-y-0 right-0 z-20 flex' : 'inset-0 z-30'),
      )}
    >
      {children}
    </div>
  )
}
