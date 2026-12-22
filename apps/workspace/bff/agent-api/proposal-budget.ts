import { PRODUCT_NAME } from '@/lib/brand'
import { incrementCounter } from '@/lib/cache'

export const RUN_PROPOSALS_LEFT_HEADER = 'x-run-proposals-left'

export const RUN_ID_HEADER = 'x-run-id'

export const RUN_PROPOSAL_CAP = 20

const RUN_COUNTED_MS = 60 * 60 * 1000

export interface ProposalBudget {
  left: number
  run?: string
}

export function runProposalsLeftOf(request: Request): number | undefined {
  const raw = request.headers.get(RUN_PROPOSALS_LEFT_HEADER)?.trim()
  if (!raw || !/^\d{1,4}$/.test(raw)) return undefined
  return Math.min(Number(raw), RUN_PROPOSAL_CAP)
}

export function runIdOf(request: Request): string | undefined {
  const raw = request.headers.get(RUN_ID_HEADER)?.trim()
  return raw && /^[0-9a-f]{32}$/.test(raw) ? raw : undefined
}

export const RUN_PROPOSALS_SPENT =
  `This run has filed the ${RUN_PROPOSAL_CAP} proposals one script run may file, so this change was not proposed. ` +
  'The person reads each proposal on its own card: end the run, say what is waiting for them, and propose the rest ' +
  `once they have decided. ${PRODUCT_NAME} changed nothing.`

const counterOf = (run: string) => `run-proposals:${run}`

export async function takeProposal(budget: ProposalBudget | undefined): Promise<boolean> {
  if (!budget) return true
  if (budget.left <= 0) return false
  budget.left -= 1
  if (!budget.run) return true
  const filed = await incrementCounter(counterOf(budget.run), 1, RUN_COUNTED_MS)
  return filed === null || filed <= RUN_PROPOSAL_CAP
}

export async function returnProposal(budget: ProposalBudget | undefined): Promise<void> {
  if (!budget) return
  budget.left += 1
  if (budget.run) await incrementCounter(counterOf(budget.run), -1, RUN_COUNTED_MS)
}
