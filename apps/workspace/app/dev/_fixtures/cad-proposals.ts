import type { ProposalTransport } from '@/features/cards/hooks/proposal-transport'
import type { ChangeOnCard } from '@/features/cad'
import type { CadFiledView, CadWorkView } from '@/lib/cad/wire'
import { ProposalRequestError } from '@/lib/proposals/client'
import type { ProposedChangeStatus, ProposedChangeView } from '@/lib/proposals/types'
import { PROJECT_ID } from './cad'

export interface DecidedChange {
  change: ChangeOnCard
  decided: ProposedChangeStatus
}

export const proposalIdOf = ({ id }: { id: string }): string => `proposal-${id}`

const proposalOf = ({ change: { id, title }, decided }: DecidedChange): ProposedChangeView =>
  ({
    id: proposalIdOf({ id }),
    kind: 'operation',
    projectId: PROJECT_ID,
    status: decided,
    canDecide: decided === 'proposed',
    payload: {
      operation: 'cad-change-apply',
      input: { params: { id: PROJECT_ID, changeId: id } },
      summary: title,
    },
    results: null,
    decidedAt: decided === 'proposed' ? null : new Date().toISOString(),
    decidedByName: decided === 'proposed' ? null : 'Anna Berger',
  }) as unknown as ProposedChangeView

const COUNTED: CadFiledView['coverage'] = [
  { type: 'Wall', inModel: 255, inFile: 255 },
  { type: 'Door', inModel: 83, inFile: 83 },
  { type: 'Slab', inModel: 24, inFile: 24 },
  { type: 'Zone', inModel: 61, inFile: 61 },
]
const SHORT: CadFiledView['coverage'] = COUNTED.map((one) =>
  one.type === 'Wall' ? { ...one, inFile: 238 } : one.type === 'Zone' ? { ...one, inFile: 0 } : one
)
const filed = (complete: boolean | null, coverage: CadFiledView['coverage']): CadWorkView => ({
  status: 'filed',
  document: { documentId: 'doc-1', filename: 'Lindengasse 12.ifc', complete, coverage },
})

export const FILINGS: Readonly<Record<string, CadWorkView>> = {
  'filed-complete': filed(true, COUNTED),
  'filed-incomplete': filed(false, SHORT),
  'filed-uncounted': filed(null, null),
  'filed-demo': { status: 'failed', reason: 'unlicensed', message: 'dev' },
  'filed-running': { status: 'running', callId: 'call-1' },
}

export const filingProposal = (id: string, answer: CadWorkView): ProposedChangeView =>
  ({
    id,
    kind: 'operation',
    projectId: PROJECT_ID,
    status: 'applied',
    canDecide: false,
    payload: { operation: 'cad-publish', input: { params: { id: PROJECT_ID } }, summary: 'IFC' },
    results: [{ label: 'IFC', ok: true, keptAnswer: answer }],
    decidedAt: new Date().toISOString(),
    decidedByName: 'Anna Berger',
  }) as unknown as ProposedChangeView

export const refusedAs = (status: number, reason: string): ProposalRequestError =>
  new ProposalRequestError(status, reason.toUpperCase(), 'dev', { reason })

function applyTo(changes: ChangeOnCard[], changeId: string, without: readonly string[]): void {
  const at = changes.findIndex(({ id }) => id === changeId)
  const found = changes[at]
  if (!found) return
  const kept = found.changes.filter(({ guid }) => !guid || !without.includes(guid))
  changes[at] = {
    ...found,
    status: 'applied',
    changes: kept,
    leftOutByPerson: [...without],
    revertible: true,
    outcome: { verified: kept.length, unverified: 0, undoName: found.title },
  }
}

export function transportFor(
  shown: readonly DecidedChange[],
  changes: ChangeOnCard[] = []
): ProposalTransport {
  const held = new Map(shown.map((entry) => [proposalIdOf(entry.change), proposalOf(entry)]))
  for (const [id, answer] of Object.entries(FILINGS)) held.set(id, filingProposal(id, answer))
  const decide = (id: string, status: ProposedChangeStatus) => {
    const proposal = {
      ...held.get(id),
      status,
      canDecide: false,
      decidedAt: new Date().toISOString(),
    } as ProposedChangeView
    held.set(id, proposal)
    return new Promise<{ proposal: ProposedChangeView }>((resolve) =>
      setTimeout(() => resolve({ proposal }), 1_000)
    )
  }
  return {
    live: false,
    get: async (id) => {
      const proposal = held.get(id)
      if (!proposal || id === 'proposal-replaced') throw new ProposalRequestError(404, 'NOT_FOUND', 'dev')
      return { proposal }
    },
    apply: async (id, body) => {
      if (id === 'proposal-together') throw refusedAs(422, 'inseparable')
      const answer = await decide(id, 'applied')
      applyTo(changes, id.replace('proposal-', ''), body?.without ?? [])
      return answer
    },
    dismiss: (id) => decide(id, 'dismissed'),
  }
}
