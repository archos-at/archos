import { PRODUCT_NAME } from '@/lib/brand'

export const RUN_PROPOSALS_LEFT_HEADER = 'x-run-proposals-left'

export const RUN_PROPOSAL_CAP = 20

export interface ProposalBudget {
  left: number
}

export function runProposalsLeftOf(request: Request): number | undefined {
  const raw = request.headers.get(RUN_PROPOSALS_LEFT_HEADER)?.trim()
  if (!raw || !/^\d{1,4}$/.test(raw)) return undefined
  return Math.min(Number(raw), RUN_PROPOSAL_CAP)
}

export const RUN_PROPOSALS_SPENT =
  `This run has filed the ${RUN_PROPOSAL_CAP} proposals one script run may file, so this change was not proposed. ` +
  'The person reads each proposal on its own card: end the run, say what is waiting for them, and propose the rest ' +
  `once they have decided. ${PRODUCT_NAME} changed nothing.`

export function takeProposal(budget: ProposalBudget | undefined): boolean {
  if (!budget) return true
  if (budget.left <= 0) return false
  budget.left -= 1
  return true
}
