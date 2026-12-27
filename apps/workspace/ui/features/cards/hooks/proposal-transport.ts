'use client'

import { createContext, useContext } from 'react'
import { applyProposal, applyProposals, dismissProposal, getProposal } from '@/lib/proposals/client'
import type { TaskChoices } from '@/lib/tasks/brief'
import type { ApplyManyResponse } from '@/lib/proposals/apply-many-wire'
import type { ApplyProposalRequest, ProposalResponse } from '@/lib/proposals/types'

/** `without`: elements of a model change the person took out of it. */
export type ApplyDecision = ApplyProposalRequest & { without?: readonly string[]; task?: TaskChoices }

export interface ProposalTransport {
  get(id: string): Promise<ProposalResponse>
  apply(id: string, body?: ApplyDecision): Promise<ProposalResponse>
  dismiss(id: string): Promise<ProposalResponse>
  applyMany?(ids: string[]): Promise<ApplyManyResponse>
  readonly live: boolean
}

export const HTTP_PROPOSAL_TRANSPORT: ProposalTransport = {
  get: (id) => getProposal(id),
  apply: (id, body) => (body ? applyProposal(id, body) : applyProposal(id)),
  dismiss: (id) => dismissProposal(id),
  applyMany: (ids) => applyProposals(ids),
  live: true,
}

const ProposalTransportContext = createContext<ProposalTransport>(HTTP_PROPOSAL_TRANSPORT)

export const ProposalTransportProvider = ProposalTransportContext.Provider

export function useProposalTransport(): ProposalTransport {
  return useContext(ProposalTransportContext)
}
