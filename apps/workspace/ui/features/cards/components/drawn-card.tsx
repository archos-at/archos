import type { FC } from 'react'
import type { AnswerCard } from '@/shared/cards/schemas'
import type { DrawnCardType } from '@/shared/cards/drawn-cards'
import { CalculationCard } from './CalculationCard'
import { FormulaCard } from './FormulaCard'
import { BuildingSectionCard } from '../schematics/BuildingSectionCard'
import { StairDiagramCard } from '../schematics/StairDiagramCard'
import { DimensionDiagramCard } from '../schematics/DimensionDiagramCard'
import { SetbackPlanCard } from '../schematics/SetbackPlanCard'
import { EgressDiagramCard } from '../schematics/EgressDiagramCard'
import { DaylightIncidenceCard } from '../schematics/DaylightIncidenceCard'
import { GuardrailCheckCard } from '../schematics/GuardrailCheckCard'
import { FireAccessPlanCard } from '../schematics/FireAccessPlanCard'

export const DrawnCard: FC<{ card: Extract<AnswerCard, { type: DrawnCardType }> }> = ({ card }) => {
  switch (card.type) {
    case 'formula':
      return <FormulaCard {...card} />
    case 'calculation':
      return <CalculationCard {...card} steps={card.steps ?? []} />
    case 'building_section':
      return <BuildingSectionCard {...card} storeys={card.storeys ?? []} />
    case 'stair_diagram':
      return <StairDiagramCard {...card} />
    case 'dimension_diagram':
      return <DimensionDiagramCard {...card} dimensions={card.dimensions ?? []} />
    case 'setback_plan':
      return <SetbackPlanCard {...card} sides={card.sides ?? []} />
    case 'egress_diagram':
      return <EgressDiagramCard {...card} segments={card.segments ?? []} />
    case 'daylight_incidence':
      return <DaylightIncidenceCard {...card} />
    case 'guardrail_check':
      return <GuardrailCheckCard {...card} />
    case 'fire_access_plan':
      return <FireAccessPlanCard {...card} />
  }
}
