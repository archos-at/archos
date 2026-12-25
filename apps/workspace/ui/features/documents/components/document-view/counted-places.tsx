'use client'

import type { JSX } from 'react'
import { hoverAnswerPlace, leaveAnswerPlace, pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import type { PlaceMark, SheetSize } from '@/components/place-marks'
import { cn } from '@/lib/utils'
import type { AnswerRing } from '@/shared/cards/answer-places'
import { box } from '../../lib/review-overlay-geometry'

const RING_PAD = 0.35
const RING_MIN = 0.008
export function ringedBox({ box: [x, y, w, h] }: AnswerRing, { width, height }: SheetSize): PlaceMark['box'] {
  const upright = height > 0 ? width / height : 1
  const padX = Math.max(Math.max(w, h / upright) * RING_PAD, RING_MIN)
  const padY = padX * upright
  return { x: x - padX, y: y - padY, w: w + 2 * padX, h: h + 2 * padY }
}

const ONE_BY_ONE_MS = 22
const ALL_WITHIN_MS = 420

const lands = (index: number, of: number): string => `${Math.round(Math.min(index * ONE_BY_ONE_MS, (index / of) * ALL_WITHIN_MS))}ms`

/** A ring round every place a count found. They land one after the other when the count is shown, as if counted once more. */
export function CountedPlaces({ messageId, rings, size, ready, lit }: { messageId: string; rings: readonly AnswerRing[]; size: SheetSize; ready: boolean; lit: string | null }): JSX.Element {
  const shownAgain = useAnswerOnPlan(({ pointed }) => (pointed && rings.some((ring) => ring.count === pointed.letter) ? pointed : null))
  return (
    <>
      {rings.map((ring, index) => {
        const { key, count, unsure } = ring
        const { x, y, w, h } = ringedBox(ring, size)
        const again = ready && shownAgain?.letter === count ? shownAgain.key : 0
        return (
          <button
            key={`${key}:${again}`}
            type="button"
            aria-hidden
            tabIndex={-1}
            data-testid="plan-answer-ring"
            data-attr="plan-answer-ring"
            data-unsure={unsure || undefined}
            data-quiet={(lit !== null && lit !== key && lit !== count) || undefined}
            className={cn(
              'plan-evidence pointer-events-auto absolute z-20 cursor-pointer rounded-full transition-opacity duration-base ease-out data-quiet:opacity-35 motion-reduce:transition-none',
              !ready && 'opacity-0',
              again > 0 && 'animate-count-lands motion-reduce:animate-none',
            )}
            style={{ ...box(x, y, w, h), animationDelay: again > 0 ? lands(index, rings.length) : undefined }}
            onPointerEnter={(event) => event.pointerType === 'mouse' && hoverAnswerPlace(messageId, key)}
            onPointerLeave={() => leaveAnswerPlace(messageId, key)}
            onClick={() => pointAnswerPlace(messageId, key, 'plan')}
          />
        )
      })}
    </>
  )
}
