import type { DecisionFacts, DecisionSource, ProposalDecision } from './wire'

interface DecidedRow {
  status: string
  decisionSource: DecisionSource | null
  decisionFacts: DecisionFacts | null
}

/** What the card says about how this was decided. Null where nothing but the person's click is known. */
export function decisionView({ status, decisionSource, decisionFacts }: DecidedRow, claimed: boolean, isAsker: boolean): ProposalDecision | null {
  if (!decisionFacts) return null
  const byMode = decisionSource === 'mode'
  const { asks, measured = null, differs = [], takenBack = null, wayBack } = decisionFacts
  return {
    through: decisionSource,
    running: byMode && status === 'proposed' && claimed,
    asks: [...asks],
    measured,
    differs: [...differs],
    takenBack,
    canTakeBack: isAsker && byMode && status === 'applied' && wayBack !== undefined && !takenBack && measured !== 'otherwise',
  }
}
