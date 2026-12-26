'use client'

import type { FC } from 'react'
import { FadeIn } from '@/components/motion'
import { FollowUpChips, usableFollowUps } from '@/features/cards/components/FollowUpChips'
import type { StoredFollowUp } from '@/lib/conversations/message-stages'
import { AnswerOffer, useOfferUnder, type AnswerUnderOffer } from './AnswerOffer'

const NO_ITEMS: StoredFollowUp[] = []
const QUESTIONS_BESIDE_AN_OFFER = 2

interface FollowUpsRailProps {
  items?: StoredFollowUp[]
  /** The answer above, once it has settled; without it nothing is offered. */
  answer?: AnswerUnderOffer
  animateIn?: boolean
}

export const FollowUpsRail: FC<FollowUpsRailProps> = ({ items = NO_ITEMS, answer, animateIn = true }) => {
  const { offer, take } = useOfferUnder(answer)
  const questions = usableFollowUps(items).slice(0, offer ? QUESTIONS_BESIDE_AN_OFFER : undefined)

  if (questions.length === 0 && !offer) return null

  return (
    <FadeIn
      distance={4}
      className="flex w-full flex-col gap-4"
      data-testid="follow-ups-rail"
      {...(animateIn ? {} : { initial: false as const })}
    >
      {offer && answer && <AnswerOffer offer={offer} answer={answer} onTake={take} />}
      <FollowUpChips items={questions} />
    </FadeIn>
  )
}
