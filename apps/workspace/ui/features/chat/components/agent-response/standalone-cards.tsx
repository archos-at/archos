import { AnimatePresence } from 'motion/react'
import type { JSX } from 'react'
import { HeightArrival } from '@/components/motion/height-arrival'
import { AnswerCardItem } from '@/features/cards/components/AnswerCards'
import { leadingIndices } from '@/shared/cards/leading-cards'
import type { AnswerCard } from '@/shared/cards/schemas'
import { CardSlot } from '../CardSlotArrival'

export interface StandaloneCardsProps {
  indices: readonly number[]
  cards: readonly (AnswerCard | null | undefined)[] | null | undefined
  arrivalPrefix: string
  arriving: boolean
  projectId?: string | null
  messageId?: string
  decisionsMustPersist: boolean
}

export function StandaloneCards({ indices, cards, arrivalPrefix, arriving, ...item }: StandaloneCardsProps): JSX.Element {
  return (
    <>
      {indices.map((index) => {
        const card = cards?.[index]
        return (
          card && (
            <CardSlot key={index} arrivalKey={`${arrivalPrefix}:${index}`} arriving={arriving}>
              <AnswerCardItem card={card} index={index} {...item} />
            </CardSlot>
          )
        )
      })}
    </>
  )
}

/** The proposals that wait for a decision, before the text that comments on them. */
export function LeadingCards(props: Omit<StandaloneCardsProps, 'indices'>): JSX.Element {
  const indices = leadingIndices(props.cards)
  return (
    <AnimatePresence initial={false}>
      {indices.length > 0 && (
        <HeightArrival key="leading-cards">
          <StandaloneCards indices={indices} {...props} />
        </HeightArrival>
      )}
    </AnimatePresence>
  )
}
