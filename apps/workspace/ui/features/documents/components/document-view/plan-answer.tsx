'use client'

import { useEffect, useMemo, useRef, type JSX } from 'react'
import { pointAnswerPlace, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { cn } from '@/lib/utils'
import { firstSpot, shownAnswer, type AnswerOnPlan, type PlanBox } from '../../answer-places'
import { at, box } from '../../lib/review-overlay-geometry'
import type { PlanFocus } from './use-plan-marks'

const RING_PAD = 0.35
const RING_MIN = 0.012

const centre = ([x, y, w, h]: PlanBox) => ({ x: x + w / 2, y: y + h / 2 })

const focusOn = (page: number, spot: PlanBox, key: string): PlanFocus => ({ page, ...centre(spot), key })

export function usePlanAnswer(
  documentId: string,
  enabled: boolean,
  look: (focus: PlanFocus) => void
): AnswerOnPlan | null {
  const picked = useAnswerOnPlan((state) => state.picked)
  const pointed = useAnswerOnPlan((state) => state.pointed)
  const messages = useChatStore((state) => (enabled ? state.currentConversation?.messages : undefined))
  const answer = useMemo(
    () => (messages ? shownAnswer(messages, documentId, picked) : null),
    [messages, documentId, picked]
  )
  const latest = useRef(answer)
  useEffect(() => {
    latest.current = answer
  })
  const shownId = answer?.messageId ?? null
  useEffect(() => {
    const current = latest.current
    const spot = current ? firstSpot(current) : null
    if (current && spot) look(focusOn(spot.page, spot.box, `answer:${current.messageId}`))
  }, [shownId, look])
  useEffect(() => {
    const current = latest.current
    if (!pointed || pointed.from !== 'text' || current?.messageId !== pointed.messageId) return
    const place = current.places.find((entry) => entry.letter === pointed.letter)
    if (place) look(focusOn(place.page, place.box, `letter:${pointed.key}`))
  }, [pointed, shownId, look])
  return answer
}

export function AnswerPlacesLayer({ page, answer }: { page: number; answer: AnswerOnPlan | null }): JSX.Element | null {
  const t = useTranslations(commonCopy)
  const pointed = useAnswerOnPlan((state) => state.pointed)
  if (!answer) return null
  const places = answer.places.filter((place) => place.page === page)
  const rings = answer.rings.filter((ring) => ring.page === page)
  if (places.length === 0 && rings.length === 0) return null
  return (
    <div className="pointer-events-none absolute inset-0" data-testid={`plan-answer-${page}`}>
      {rings.map((ring, index) => {
        const [x, y, w, h] = ring.box
        const padX = Math.max(w * RING_PAD, RING_MIN)
        const padY = Math.max(h * RING_PAD, RING_MIN)
        return (
          <span
            key={`ring-${index}`}
            aria-hidden
            data-testid="plan-answer-ring"
            data-unsure={ring.unsure || undefined}
            className={cn('border-paper-ink absolute z-20 rounded-full border-2', ring.unsure && 'border-dashed')}
            style={box(x - padX, y - padY, w + 2 * padX, h + 2 * padY)}
          />
        )
      })}
      {places.map((place) => {
        const [x, y, w, h] = place.box
        const lit = pointed?.messageId === answer.messageId && pointed.letter === place.letter
        return (
          <span key={place.letter} className="contents">
            {!place.point && (
              <span
                aria-hidden
                data-testid="plan-answer-region"
                className="border-paper-ink absolute z-20 rounded-[3px] border-[1.5px]"
                style={box(x, y, w, h)}
              />
            )}
            <button
              type="button"
              data-testid="plan-answer-letter"
              data-letter={place.letter}
              data-attr="plan-answer-letter"
              aria-pressed={lit}
              aria-label={t('markdown.placeLetter', { letter: place.letter })}
              title={t('markdown.placeLetter', { letter: place.letter })}
              onClick={() => pointAnswerPlace(answer.messageId, place.letter, 'plan')}
              className={cn(
                'border-paper-ink pointer-events-auto absolute z-30 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[11px] font-bold shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:size-11',
                lit ? 'bg-paper-ink text-paper-ink-foreground' : 'text-paper-ink bg-paper-ink-foreground'
              )}
              style={place.point ? at(x + w / 2, y + h / 2) : at(x, y)}
            >
              {place.letter}
            </button>
          </span>
        )
      })}
    </div>
  )
}
