import type { ProposalTransport } from '@/features/cards/hooks/proposal-transport'
import type { CadChangeView } from '@/lib/cad/wire'
import type { ProposedChangeStatus, ProposedChangeView } from '@/lib/proposals/types'
import { PROJECT_ID } from './cad'

export interface DecidedChange {
  change: CadChangeView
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

export function transportFor(shown: readonly DecidedChange[]): ProposalTransport {
  const held = new Map(shown.map((entry) => [proposalIdOf(entry.change), proposalOf(entry)]))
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
    get: (id) => Promise.resolve({ proposal: held.get(id) as ProposedChangeView }),
    apply: (id) => decide(id, 'applied'),
    dismiss: (id) => decide(id, 'dismissed'),
  }
}
