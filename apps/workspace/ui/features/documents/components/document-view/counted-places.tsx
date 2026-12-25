'use client'

import { useEffect, useMemo, useState, type JSX, type MouseEvent } from 'react'
import { hoverAnswerPlace, leaveAnswerPlace, pointAnswerPlace, returnFromAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { PlaceMarks, type PlaceMark, type SheetInk, type SheetSize, type SheetView } from '@/components/place-marks'
import { cn } from '@/lib/utils'
import { nextToCheck, type AnswerOnPlan, type AnswerRing } from '@/shared/cards/answer-places'
import { tapsOnWhatLeft } from '../../lib/taps-on-what-left'
import { shownDocument } from '../../lib/open-subject-file'
import { box } from '../../lib/review-overlay-geometry'
import { useFilePreviewStore } from '../../stores/file-preview-store'

const RING_PAD = 0.35
const RING_MIN = 0.008
const LEAST_PX = 13
const SMALL_PX = 20
const ONE_BY_ONE_MS = 22
const ALL_WITHIN_MS = 420
const NEXT_RING_WITHIN_MS = 700

export const ringSign = ({ unsure, position }: AnswerRing): string | number => (unsure ? '?' : position)

const lands = (index: number, of: number): string => `${Math.round(Math.min(index * ONE_BY_ONE_MS, (index / of) * ALL_WITHIN_MS))}ms`

export function ringedBox({ box: [x, y, w, h] }: AnswerRing, { width, height }: SheetSize): PlaceMark['box'] {
  const upright = height > 0 ? width / height : 1
  const across = Math.max(w, h / upright)
  const least = width > 0 ? (LEAST_PX / width - across) / 2 : 0
  const padX = Math.max(across * RING_PAD, RING_MIN, least)
  const padY = padX * upright
  return { x: x - padX, y: y - padY, w: w + 2 * padX, h: h + 2 * padY }
}

/** Between two rings the others stay dim, so the sheet does not flash on the way from one to the next. */
function useCalmly(lit: string | null, isRing: (key: string | null) => boolean): string | null {
  const [kept, setKept] = useState(lit)
  const leaves = isRing(kept) && !isRing(lit)
  useEffect(() => {
    const timer = window.setTimeout(() => setKept(lit), leaves ? NEXT_RING_WITHIN_MS : 0)
    return () => window.clearTimeout(timer)
  }, [lit, leaves])
  return leaves ? kept : lit
}

const ringUnder = ({ clientX, clientY }: MouseEvent, own: string): string | undefined =>
  (document.elementsFromPoint?.(clientX, clientY) ?? [])
    .flatMap((node) => (node instanceof HTMLElement && node.dataset.ring ? [node.dataset.ring] : []))
    .find((key) => key !== own)

interface CountedPlacesProps {
  answer: AnswerOnPlan
  rings: readonly AnswerRing[]
  words: ReadonlyMap<string, string>
  size: SheetSize
  ink: SheetInk
  ready: boolean
  view: SheetView | null
  held: string | null
  lit: string | null
}

/** A ring round every place a count found. They land one after the other when the count is shown, as if counted once more. */
export function CountedPlaces({ answer, rings, words, size, ink, ready, view, held, lit }: CountedPlacesProps): JSX.Element {
  const { messageId } = answer
  const pointed = useAnswerOnPlan((state) => state.pointed)
  const offView = useAnswerOnPlan((state) => state.offView)
  const onScreen = useFilePreviewStore((state) => shownDocument(state) !== null)
  const strong = useCalmly(lit, (key) => rings.some((ring) => ring.key === key))
  const boxes = useMemo(() => rings.map((ring) => ringedBox(ring, size)), [rings, size])
  const active = rings.findIndex(({ key }) => key === lit)
  const inkAndRings = useMemo((): SheetInk => {
    const upright = size.height > 0 ? size.width / size.height : 1
    return (at, half, width) => {
      const height = width / upright
      const covers = boxes.some(({ x, y, w, h }, index) => index !== active && at.x + half > x * width && at.x - half < (x + w) * width && at.y + half > y * height && at.y - half < (y + h) * height)
      return covers ? 1 : ink(at, half, width)
    }
  }, [boxes, active, ink, size])
  const [firstShown, setFirstShown] = useState<number | null>(null)
  if (ready && firstShown === null) setFirstShown(pointed?.key ?? 0)
  const open = rings[active]
  const said = open && words.get(open.key)
  const mark: PlaceMark | null = open && onScreen ? {
    key: open.key,
    sign: ringSign(open),
    words: said,
    name: said ?? open.key,
    box: boxes[active],
    active: true,
    arrives: held === open.key && pointed?.from === 'text' ? 'after-the-glide' : 'at-once',
    pressed: held === open.key,
    toldElsewhere: offView === open.key,
    preview: (on) => (on ? hoverAnswerPlace : leaveAnswerPlace)(messageId, open.key),
    press: (event) => {
      const other = ringUnder(event, open.key)
      const next = nextToCheck(answer, open.key)
      if (other) pointAnswerPlace(messageId, other, 'plan')
      else if (held !== open.key) pointAnswerPlace(messageId, open.key, 'plan')
      else if (next) {
        pointAnswerPlace(messageId, next, 'text')
        tapsOnWhatLeft(event, () => {
          const at = useAnswerOnPlan.getState().pointed?.letter
          const further = at ? nextToCheck(answer, at) : null
          if (further) pointAnswerPlace(messageId, further, 'text')
        })
      }
      else {
        returnFromAnswerPlace()
        tapsOnWhatLeft(event, () => {})
      }
    },
    data: { 'data-testid': 'plan-answer-counted', 'data-attr': 'plan-answer-counted', 'data-letter': open.key },
  } : null
  return (
    <>
      {rings.map(({ key, count, unsure }, index) => {
        const { x, y, w, h } = boxes[index]
        const again = ready && pointed?.letter === count ? pointed.key : 0
        return (
          <button
            key={`${key}:${again}`}
            type="button"
            aria-hidden
            tabIndex={-1}
            data-testid="plan-answer-ring"
            data-attr="plan-answer-ring"
            data-ring={key}
            data-unsure={unsure || undefined}
            data-small={(size.width > 0 && w * size.width < SMALL_PX) || undefined}
            data-quiet={(strong !== null && strong !== key && strong !== count) || undefined}
            className={cn(
              'plan-evidence pointer-events-auto absolute z-20 cursor-pointer rounded-full transition-opacity duration-base ease-out data-quiet:opacity-35 motion-reduce:transition-none',
              !ready && 'opacity-0',
              again > 0 && (again === firstShown ? 'animate-count-lands' : 'animate-count-ripples'),
              'motion-reduce:animate-none',
            )}
            style={{ ...box(x, y, w, h), animationDelay: again > 0 ? lands(index, rings.length) : undefined }}
            onPointerEnter={(event) => event.pointerType === 'mouse' && hoverAnswerPlace(messageId, key)}
            onPointerLeave={() => leaveAnswerPlace(messageId, key)}
            onClick={() => pointAnswerPlace(messageId, key, 'plan')}
          />
        )
      })}
      {mark && size.width > 0 && (
        <div className={cn('absolute inset-0 z-30 [&>button]:pointer-events-none', open.unsure && '[&_[data-slot=place-marker]]:pointer-events-auto')}>
          <PlaceMarks marks={[mark]} size={size} ink={inkAndRings} ready={ready} view={view} />
        </div>
      )}
    </>
  )
}
