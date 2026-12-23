import { ChevronRight } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useId, useState, type JSX } from 'react'
import { HeightArrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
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

export interface TextBeforeDecision {
  folds: boolean
  open: boolean
  setOpen: (open: boolean) => void
  id: string
}

/** Once every proposal that leads the answer is decided, the text written before it folds away, and opens again on request. */
export function useTextBeforeDecision(cards: StandaloneCardsProps['cards'], hasText: boolean): TextBeforeDecision {
  const indices = leadingIndices(cards)
  const isDecided = useDecidedProposals(
    ({ byId }) => indices.length > 0 && indices.every((index) => byId[storedProposalOf(cards?.[index]) ?? ''])
  )
  const [open, setOpen] = useState(false)
  return { folds: hasText && isDecided, open, setOpen, id: useId() }
}

export const hidesText = ({ folds, open }: TextBeforeDecision): boolean => folds && !open

export interface LeadingCardsProps extends Omit<StandaloneCardsProps, 'indices'> {
  text: TextBeforeDecision
}

export function LeadingCards({ text, ...props }: LeadingCardsProps): JSX.Element {
  const t = useTranslations(chatCopy)
  const indices = leadingIndices(props.cards)
  return (
    <AnimatePresence initial={false}>
      {indices.length > 0 && (
        <HeightArrival key="leading-cards">
          <StandaloneCards indices={indices} {...props} />
          {text.folds && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-foreground group/fold mt-4 -ml-2 self-start px-2 text-sm font-normal"
              aria-expanded={text.open}
              aria-controls={text.id}
              data-state={text.open ? 'open' : 'closed'}
              data-testid="text-before-decision"
              data-attr="answer-text-before-decision"
              onClick={() => text.setOpen(!text.open)}
            >
              <ChevronRight
                className="duration-quick transition-transform ease-out group-data-[state=open]/fold:rotate-90 motion-reduce:transition-none"
                aria-hidden
              />
              {t('cards.textBeforeDecision')}
            </Button>
          )}
        </HeightArrival>
      )}
    </AnimatePresence>
  )
}
