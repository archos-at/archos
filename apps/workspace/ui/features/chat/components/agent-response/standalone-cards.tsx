import { ChevronRight } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useId, useState, type JSX } from 'react'
import { HeightArrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { AnswerCardItem } from '@/features/cards'
import { useDecidedProposals } from '@/features/cards/decided-proposals'
import { proposedChangeOf } from '@/features/cards/lib/cad-proposal'
import { useMovedOn } from '@/features/cad'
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

const changeOf = (card: AnswerCard | null | undefined): string | null =>
  card?.type === 'operation_proposal' ? (proposedChangeOf(card.input)?.changeId ?? null) : null

/** The text written before the model or the person moved on folds: every leading proposal decided or its change no longer waiting, or the highlight it made ended. */
export function useTextBeforeDecision(cards: StandaloneCardsProps['cards'], hasText: boolean, answerId?: string): TextBeforeDecision {
  const indices = leadingIndices(cards)
  const decided = useDecidedProposals(({ byId }) => byId)
  const movedOn = useMovedOn(({ changes }) => changes)
  const highlightEnded = useMovedOn(({ highlights }) => answerId !== undefined && highlights[answerId] === true)
  const settled = (card: AnswerCard | null | undefined) =>
    Boolean(decided[storedProposalOf(card) ?? ''] ?? movedOn[changeOf(card) ?? ''])
  const leadingSettled = indices.length > 0 && indices.every((index) => settled(cards?.[index]))
  const [open, setOpen] = useState(false)
  return { folds: hasText && (leadingSettled || highlightEnded), open, setOpen, id: useId() }
}

export const hidesText = ({ folds, open }: TextBeforeDecision): boolean => folds && !open

export interface LeadingCardsProps extends Omit<StandaloneCardsProps, 'indices'> {
  text: TextBeforeDecision
}

export function TextBeforeDecisionToggle({ text }: { text: TextBeforeDecision }): JSX.Element {
  const t = useTranslations(chatCopy)
  return (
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
  )
}

export function LeadingCards({ text, ...props }: LeadingCardsProps): JSX.Element {
  const indices = leadingIndices(props.cards)
  return (
    <AnimatePresence initial={false}>
      {indices.length > 0 && (
        <HeightArrival key="leading-cards">
          <StandaloneCards indices={indices} {...props} />
          {text.folds && <TextBeforeDecisionToggle text={text} />}
        </HeightArrival>
      )}
    </AnimatePresence>
  )
}
