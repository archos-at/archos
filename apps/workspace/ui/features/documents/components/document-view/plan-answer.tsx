'use client'

import { useEffect, useMemo, useRef, type JSX } from 'react'
import { hoverAnswerPlace, leaveAnswerPlace, pointAnswerPlace, showAnswersOn, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import { PlaceDot } from '@/components/ui/place-dot'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { firstSpot, shownAnswer, type AnswerOnPlan, type PlanBox, type PlanRevision } from '@/shared/cards/answer-places'
import { placeWords } from '@/lib/text/place-words'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import type { PageRegion } from '@/shared/page-region'
import { useSheetRevisions } from '../../hooks/use-sheet-revisions'
import { letterTag, type TagLayout } from '../../lib/plan-tag-layout'
import { at, box } from '../../lib/review-overlay-geometry'
import { ledAt, TagLeader } from '../review/review-page-layer/tag-leader'
import type { PlanFocus, PlanMarks } from './use-plan-marks'

const RING_PAD = 0.35
const RING_MIN = 0.012

const jumped = new Set<string>()

type Corners = NonNullable<PlanFocus['box']>

const cornersOf = (boxes: readonly PlanBox[]): Corners => [
  Math.min(...boxes.map(([x]) => x)),
  Math.min(...boxes.map(([, y]) => y)),
  Math.max(...boxes.map(([x, , w]) => x + w)),
  Math.max(...boxes.map(([, y, , h]) => y + h)),
]

const fitOn = (page: number, boxes: readonly PlanBox[], key: string): PlanFocus => {
  const corners = cornersOf(boxes)
  return { page, x: (corners[0] + corners[2]) / 2, y: (corners[1] + corners[3]) / 2, key, box: corners }
}

export function citedFocus(page: number, regions: readonly PageRegion[], key: string): PlanFocus | null {
  if (regions.length === 0) return null
  const box: Corners = [
    Math.min(...regions.map((region) => region.box[0])),
    Math.min(...regions.map((region) => region.box[1])),
    Math.max(...regions.map((region) => region.box[2])),
    Math.max(...regions.map((region) => region.box[3])),
  ]
  return { page, x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, key, box }
}

export function answerFocus(answer: AnswerOnPlan, key: string): PlanFocus | null {
  const spot = firstSpot(answer)
  if (!spot) return null
  const onPage = [...answer.places, ...answer.rings].filter((entry) => entry.page === spot.page)
  return fitOn(spot.page, onPage.map((entry) => entry.box), key)
}

export function planRevisionOf(revisions: readonly SheetRevision[] | null, shown: SheetRevision | null): PlanRevision | null {
  if (!revisions || !shown) return null
  const next = revisions.filter((revision) => revision.number > shown.number).sort((a, b) => a.number - b.number)[0]
  return { versionId: shown.versionId, from: new Date(shown.currentFrom), until: next ? new Date(next.currentFrom) : null }
}

export const REVISIONS_LOADING = 'loading'

export function usePlanRevision(
  documentId: string,
  { enabled, olderShown }: { enabled: boolean; olderShown: SheetRevision | null }
): PlanRevision | null | typeof REVISIONS_LOADING {
  const { revisions, failed, loading } = useSheetRevisions(documentId, { enabled })
  return useMemo(() => {
    if (!enabled || loading || failed || !revisions) return REVISIONS_LOADING
    const shown = olderShown
      ? (revisions.find((revision) => revision.versionId === olderShown.versionId) ?? olderShown)
      : (revisions.find((revision) => revision.current) ?? null)
    return planRevisionOf(revisions, shown)
  }, [enabled, loading, failed, revisions, olderShown])
}

export interface PlanAnswerOptions {
  enabled: boolean
  look: PlanMarks['look']
  /** The revision on screen; null where there is none to tell, REVISIONS_LOADING until the list is known. */
  revision: PlanRevision | null | typeof REVISIONS_LOADING
  targeted: boolean
}

export function usePlanAnswer(documentId: string, { enabled, look, revision, targeted }: PlanAnswerOptions): AnswerOnPlan | null {
  const picked = useAnswerOnPlan((state) => state.picked)
  const pointed = useAnswerOnPlan((state) => state.pointed)
  const messages = useChatStore((state) => (enabled ? state.currentConversation?.messages : undefined))
  const answer = useMemo(
    () => (messages && revision !== REVISIONS_LOADING ? shownAnswer(messages, documentId, picked, revision) : null),
    [messages, documentId, picked, revision]
  )
  const latest = useRef({ answer, targeted })
  useEffect(() => {
    latest.current = { answer, targeted }
  })
  useEffect(
    () => (enabled && revision !== REVISIONS_LOADING ? showAnswersOn(documentId, revision) : undefined),
    [enabled, documentId, revision]
  )
  const shownId = answer?.messageId ?? null
  useEffect(() => {
    const { answer: current, targeted: held } = latest.current
    if (!current) return
    const key = `${documentId}:${current.messageId}`
    if (jumped.has(key)) return
    jumped.add(key)
    const lettered = useAnswerOnPlan.getState().pointed
    const byLetter =
      lettered?.from === 'text' &&
      lettered.messageId === current.messageId &&
      (lettered.documentId === null || lettered.documentId === documentId)
    if (held || byLetter) return
    const focus = answerFocus(current, `answer:${key}`)
    if (focus) look(focus, focus.key)
  }, [shownId, documentId, look])
  useEffect(() => {
    const { answer: current } = latest.current
    if (!pointed || pointed.from !== 'text' || current?.messageId !== pointed.messageId) return
    if (pointed.documentId !== null && pointed.documentId !== documentId) return
    const place = current.places.find((entry) => entry.letter === pointed.letter)
    if (!place) return
    const focus = fitOn(place.page, [place.box], `letter:${pointed.key}`)
    look(focus, focus.key)
  }, [pointed, shownId, documentId, look])
  return answer
}

const NOTHING_SAID: ReadonlyMap<string, string> = new Map()

/** What the answer on the plan says about each of its lettered places. */
export function useAnswerWords(answer: AnswerOnPlan | null): ReadonlyMap<string, string> {
  const said = useChatStore((state) =>
    answer ? state.currentConversation?.messages.find((message) => message.id === answer.messageId)?.content : undefined
  )
  return useMemo(() => (said ? placeWords(said) : NOTHING_SAID), [said])
}

export function AnswerPlacesLayer({
  page,
  answer,
  tags = null,
}: {
  page: number
  answer: AnswerOnPlan | null
  tags?: TagLayout | null
}): JSX.Element | null {
  const t = useTranslations(commonCopy)
  const pointed = useAnswerOnPlan((state) => state.pointed)
  const hovered = useAnswerOnPlan((state) => state.hovered)
  const words = useAnswerWords(answer)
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
            className="plan-evidence absolute z-20 rounded-full"
            style={box(x - padX, y - padY, w + 2 * padX, h + 2 * padY)}
          />
        )
      })}
      {places.map((place) => {
        const [x, y, w, h] = place.box
        const lit = pointed?.messageId === answer.messageId && pointed.letter === place.letter
        const hinted = hovered?.messageId === answer.messageId && hovered.letter === place.letter
        const said = words.get(place.letter)
        const name = t('markdown.placeLetter', { letter: place.letter })
        const [px, py] = place.point ?? [x, y]
        const spot = tags?.get(letterTag(place.letter))
        const end = spot?.end ?? null
        return (
          <span key={place.letter} className="contents">
            {!place.point && (
              <span
                aria-hidden
                data-testid="plan-answer-region"
                className="plan-evidence absolute z-20 rounded-[3px]"
                style={box(x, y, w, h)}
              />
            )}
            {end && <TagLeader x={px} y={py} end={end} ink="var(--evidence-ink)" className="z-30" />}
            <button
              type="button"
              data-testid="plan-answer-letter"
              data-letter={place.letter}
              data-led={end ? true : undefined}
              data-attr="plan-answer-letter"
              aria-pressed={lit}
              aria-label={said ? `${place.letter}: ${said}` : name}
              title={said ?? name}
              onPointerEnter={(event) => event.pointerType === 'mouse' && hoverAnswerPlace(answer.messageId, place.letter)}
              onPointerLeave={() => leaveAnswerPlace(answer.messageId, place.letter)}
              onClick={() => pointAnswerPlace(answer.messageId, place.letter, 'plan')}
              className="pointer-events-auto absolute z-30 flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring/60 pointer-coarse:size-11"
              style={spot && end ? ledAt(px, py, spot) : at(px, py)}
            >
              <PlaceDot mark={place.letter} onPlan active={lit || hinted} className="shadow-sm" />
            </button>
          </span>
        )
      })}
    </div>
  )
}
