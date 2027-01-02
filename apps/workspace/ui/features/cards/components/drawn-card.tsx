import type { FC } from 'react'
import type { AnswerCard } from '@/shared/cards/schemas'
import type { DrawnCardType } from '@/shared/cards/drawn-cards'
import { CalculationCard } from './CalculationCard'
import { FormulaCard } from './FormulaCard'

export const DrawnCard: FC<{ card: Extract<AnswerCard, { type: DrawnCardType }> }> = ({ card }) => {
  switch (card.type) {
    case 'formula':
      return <FormulaCard {...card} />
    case 'calculation':
      return <CalculationCard {...card} steps={card.steps ?? []} />
  }
}
