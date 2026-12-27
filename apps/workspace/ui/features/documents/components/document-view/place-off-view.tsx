'use client'

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react'
import { edgeAt, edgeChoice, PlaceMarker, roomFor, useSettled, type EdgeChoice } from '@/components/place-marks'
import { pointAnswerPlace, tellOffView, useAnswerOnPlan } from '@/features/chat/answer-on-plan'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import { drawnWordsOn, useOffView, type OffView, type PlaceOnPage } from '../../hooks/use-off-view'
import { ringSign } from './counted-places'
import { useAnswerWords } from './plan-answer'

const PRESS_HALF = 22

const placeCalled = ({ places, rings }: AnswerOnPlan, key: string | null): PlaceOnPage | null => {
  const ring = rings.find((entry) => entry.key === key)
  return ring ? { letter: ring.key, sign: ringSign(ring), page: ring.page, box: ring.box } : (places.find(({ letter }) => letter === key) ?? null)
}

export function PlaceOffView({ answer }: { answer: AnswerOnPlan }): JSX.Element {
  const anchor = useRef<HTMLSpanElement | null>(null)
  const pointed = useAnswerOnPlan((state) => state.pointed)
  const hovered = useAnswerOnPlan((state) => state.hovered)
  const { messageId } = answer
  const held = pointed?.messageId === messageId ? pointed.letter : null
  const lit = hovered?.messageId === messageId ? hovered.letter : held
  const place = useMemo(() => placeCalled(answer, lit), [answer, lit])
  const off = useOffView(anchor, place)
  const told = off ? lit : null
  useLayoutEffect(() => {
    tellOffView(told)
    return () => tellOffView(null)
  }, [told])
  const words = useAnswerWords(answer)
  return (
    <span ref={anchor} className="pointer-events-none absolute inset-0 z-[9] overflow-hidden" data-testid="place-off-view">
      {place && off && (
        <EdgePill
          key={place.letter}
          place={place}
          off={off}
          words={words.get(place.letter)}
          light={held !== null && held !== place.letter}
          press={() => pointAnswerPlace(messageId, place.letter, 'text')}
        />
      )}
    </span>
  )
}

function EdgePill({ place, off, words, light, press }: { place: PlaceOnPage; off: OffView; words?: string; light: boolean; press: () => void }): JSX.Element {
  const rested = useSettled(off)
  const [width, setWidth] = useState(0)
  const measured = useCallback((_: string, across: number) => setWidth(across), [])
  const stood = useRef<EdgeChoice | null>(null)
  const choice = useMemo(() => edgeChoice(rested.view, rested.spot, width, drawnWordsOn(rested, place), stood.current), [rested, place, width])
  useLayoutEffect(() => {
    if (width > 0) stood.current = choice
  }, [choice, width])
  const { x, y, towards, grows } = edgeAt(off.view, off.spot, choice)
  return (
    <button
      type="button"
      aria-hidden
      tabIndex={-1}
      data-slot="place-edge"
      data-letter={place.letter}
      data-attr="plan-answer-edge"
      className="animate-arrive pointer-events-auto absolute size-11 cursor-pointer duration-base transition-[left,top] ease-entrance motion-reduce:animate-none motion-reduce:transition-none"
      style={{ left: x - PRESS_HALF, top: y - PRESS_HALF }}
      onClick={press}
    >
      <PlaceMarker
        mark={place.sign ?? place.letter}
        label={words}
        light={light}
        open
        opens={choice.opens}
        grows={grows}
        room={roomFor({ x, y }, choice.opens, off.view)}
        towards={towards}
        onMeasure={measured}
        style={{ left: PRESS_HALF, top: PRESS_HALF }}
      />
    </button>
  )
}
