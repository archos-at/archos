import { AnimatePresence } from 'motion/react'
import type { JSX } from 'react'
import { HeightArrival } from '@/components/motion/height-arrival'
import { AnswerCardItem } from '@/features/cards'
import { useDecidedProposals } from '@/features/cards/decided-proposals'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { leadingIndices, storedProposalOf } from '@/shared/cards/leading-cards'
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

export interface LeadingCardsProps extends Omit<StandaloneCardsProps, 'indices'> {
  hasText: boolean
}

/** The proposals that wait for a decision, before the text that comments on them. Once decided, that text speaks of the past. */
export function LeadingCards({ hasText, ...props }: LeadingCardsProps): JSX.Element {
  const t = useTranslations(chatCopy)
  const indices = leadingIndices(props.cards)
  const isDecided = useDecidedProposals(({ byId }) => indices.every((index) => byId[storedProposalOf(props.cards?.[index]) ?? '']))
  return (
    <AnimatePresence initial={false}>
      {indices.length > 0 && (
        <HeightArrival key="leading-cards">
          <StandaloneCards indices={indices} {...props} />
          {hasText && isDecided && (
            <p className="text-muted-foreground mt-4 text-sm" data-testid="text-before-decision">
              {t('cards.textBeforeDecision')}
            </p>
          )}
        </HeightArrival>
      )}
    </AnimatePresence>
  )
}
