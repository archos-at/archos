'use client'

import { useEffect, useMemo, useRef, type JSX } from 'react'
import { hoverAnswerPlace, leaveAnswerPlace, letGoOfAnswerPlaceHere, pointAnswerPlace, returnFromAnswerPlace, showAnswersOn, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import { useChatStore } from '@/features/chat/store'
import { BARE_SHEET, PlaceMarks, type PlaceMark, type SheetInk, type SheetSize, type SheetView } from '@/components/place-marks'
import { typing } from '@/components/ui/typing-target'
import { cn } from '@/lib/utils'
import { useTranslations, type Translator } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { firstSpot, nextToCheck, pointedAt, shownAnswer, type AnswerOnPlan, type AnswerRing, type PlanBox, type PlanRevision } from '@/shared/cards/answer-places'
import { placeWords } from '@/lib/text/place-words'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import type { PageRegion } from '@/shared/page-region'
import { shownDocument } from '../../lib/open-subject-file'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { useSheetRevisions } from '../../hooks/use-sheet-revisions'
import { box } from '../../lib/review-overlay-geometry'
import { CountedPlaces, ringedBox } from './counted-places'
import type { PlanFocus, PlanMarks } from './use-plan-marks'

const PRESSES_ITSELF = 'button, a, input, textarea, [role="button"], [role="dialog"]'
const DRAGGED_PX = 4

/** A click on the drawing itself, not on a mark, a control or the end of a drag. */
function onBareSheet(run: () => void): () => void {
  let down: { x: number; y: number } | null = null
  const press = (event: PointerEvent): void => {
    down = { x: event.clientX, y: event.clientY }
  }
  const click = (event: MouseEvent): void => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-page]') || event.target.closest(PRESSES_ITSELF)) return
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) <= DRAGGED_PX) run()
  }
  document.addEventListener('pointerdown', press, true)
  document.addEventListener('click', click)
  return () => {
    document.removeEventListener('pointerdown', press, true)
    document.removeEventListener('click', click)
  }
}

function onEscape(run: () => void): () => void {
  const key = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || typing(event.target)) return
    event.preventDefault()
    run()
  }
  document.addEventListener('keydown', key)
  return () => document.removeEventListener('keydown', key)
}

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
  const onScreen = useFilePreviewStore((state) => shownDocument(state) === documentId)
  useEffect(() => {
    const { answer: current } = latest.current
    if (!onScreen || !pointed || pointed.from !== 'text' || current?.messageId !== pointed.messageId) return
    if (pointed.documentId !== null && pointed.documentId !== documentId) return
    const at = pointedAt(current, pointed.letter)
    if (!at) return
    const focus = { ...fitOn(at.page, at.boxes, `letter:${pointed.key}`), alone: at.boxes.length === 1 }
    look(focus, focus.key)
  }, [onScreen, pointed, shownId, documentId, look])
  const left = useAnswerOnPlan((state) => state.left)
  useEffect(() => {
    const { answer: current } = latest.current
    if (!left || current?.messageId !== left.messageId) return
    const at = pointedAt(current, left.letter)
    if (at) look({ page: at.page, y: at.boxes[0][1], back: left.stays ? 'stay' : 'home' }, `back:${left.key}`)
  }, [left, look])
  const held = pointed !== null && pointed.messageId === shownId
  useEffect(() => {
    if (!held) return
    const stops = [onBareSheet(letGoOfAnswerPlaceHere), onEscape(returnFromAnswerPlace)]
    return () => stops.forEach((stop) => stop())
  }, [held])
  return answer
}

const NOTHING_SAID: ReadonlyMap<string, string> = new Map()

const countedWords = (t: Translator, { unsure, what, position, of }: AnswerRing): string => {
  if (unsure && of === 1) return what ? t('markdown.uncertainOne', { what }) : t('markdown.uncertainOneUnnamed')
  if (what) return t(unsure ? 'markdown.uncertainPlace' : 'markdown.countedPlace', { what, position, of })
  return t(unsure ? 'markdown.uncertainPlaceUnnamed' : 'markdown.countedPlaceUnnamed', { position, of })
}

export const ringSign = ({ unsure, position }: AnswerRing): string | number => (unsure ? '?' : position)

export function useAnswerWords(answer: AnswerOnPlan | null): ReadonlyMap<string, string> {
  const said = useChatStore((state) =>
    answer ? state.currentConversation?.messages.find((message) => message.id === answer.messageId)?.content : undefined
  )
  const t = useTranslations(commonCopy)
  const rings = answer?.rings
  return useMemo(() => {
    const named = said ? placeWords(said) : NOTHING_SAID
    if (!rings?.length) return named
    return new Map([...named, ...rings.map((ring) => [ring.key, countedWords(t, ring)] as const)])
  }, [said, rings, t])
}

const DOT_TAKES_THE_POINTER =
  '[&>button]:pointer-events-none [&_[data-slot=place-marker]]:pointer-events-auto ' +
  'pointer-coarse:[&_[data-slot=place-marker]]:after:absolute pointer-coarse:[&_[data-slot=place-marker]]:after:-inset-[22px]'

export function AnswerPlacesLayer({
  page,
  answer,
  size,
  ink = BARE_SHEET,
  ready = true,
  view = null,
}: {
  page: number
  answer: AnswerOnPlan | null
  size: SheetSize
  ink?: SheetInk
  ready?: boolean
  view?: SheetView | null
}): JSX.Element | null {
  const t = useTranslations(commonCopy)
  const pointed = useAnswerOnPlan((state) => state.pointed)
  const hovered = useAnswerOnPlan((state) => state.hovered)
  const offView = useAnswerOnPlan((state) => state.offView)
  const words = useAnswerWords(answer)
  if (!answer) return null
  const { messageId } = answer
  const places = answer.places.filter((place) => place.page === page)
  const rings = answer.rings.filter((ring) => ring.page === page)
  const held = pointed?.messageId === messageId ? pointed.letter : null
  const lit = hovered?.messageId === messageId ? hovered.letter : held
  if (places.length === 0 && rings.length === 0) return null
  const marks = places.map(({ letter, box: [x, y, w, h] }): PlaceMark => {
    const said = words.get(letter)
    return {
      key: letter,
      sign: letter,
      words: said,
      name: said ? `${letter}: ${said}` : t('markdown.placeLetter', { letter }),
      box: { x, y, w, h },
      active: lit === letter,
      pressed: held === letter,
      toldElsewhere: offView === letter && lit === letter,
      preview: (on) => (on ? hoverAnswerPlace : leaveAnswerPlace)(messageId, letter),
      press: () => (held === letter ? returnFromAnswerPlace() : pointAnswerPlace(messageId, letter, 'plan')),
      data: { 'data-testid': 'plan-answer-letter', 'data-attr': 'plan-answer-letter', 'data-letter': letter },
    }
  })
  const ring = rings.find(({ key }) => key === lit)
  if (ring) {
    const { key } = ring
    const said = words.get(key)
    const next = nextToCheck(answer, key)
    marks.push({
      key,
      sign: ringSign(ring),
      words: said,
      name: said ?? key,
      box: ringedBox(ring, size),
      active: true,
      arrives: held === key && pointed?.from === 'text' ? 'after-the-glide' : 'at-once',
      pressed: held === key,
      toldElsewhere: offView === key,
      preview: (on) => (on ? hoverAnswerPlace : leaveAnswerPlace)(messageId, key),
      press: () => {
        if (held !== key) pointAnswerPlace(messageId, key, 'plan')
        else if (next) pointAnswerPlace(messageId, next, 'text')
        else returnFromAnswerPlace()
      },
      data: { 'data-testid': 'plan-answer-counted', 'data-attr': 'plan-answer-counted', 'data-letter': key },
    })
  }
  return (
    <div className="pointer-events-none absolute inset-0" data-testid={`plan-answer-${page}`}>
      <CountedPlaces messageId={messageId} rings={rings} size={size} ready={ready} lit={lit} />
      {marks.length > 0 && size.width > 0 && (
        <div className={cn('absolute inset-0 z-30', DOT_TAKES_THE_POINTER)}>
          {places.map(({ letter, box: [x, y, w, h] }) => (
            <span key={letter} aria-hidden data-testid="plan-answer-region" className="border-paper-ink rounded-control absolute border opacity-40" style={box(x, y, w, h)} />
          ))}
          <PlaceMarks marks={marks} size={size} ink={ink} ready={ready} view={view} />
        </div>
      )}
    </div>
  )
}
