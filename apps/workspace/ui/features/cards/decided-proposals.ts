import { create } from 'zustand'
import type { ProposedChangeView } from '@/lib/proposals/types'

export type DecidedProposals = Readonly<Record<string, ProposedChangeView>>

interface DecidedProposalsState {
  byId: DecidedProposals
  /** Allowed by the reader a moment ago, and not finished yet. */
  runningId: string | null
  record: (proposal: ProposedChangeView) => void
  setRunning: (proposalId: string | null) => void
}

export const useDecidedProposals = create<DecidedProposalsState>()((set) => ({
  byId: {},
  runningId: null,
  record: (proposal) => {
    if (proposal.status === 'proposed') return
    set((state) => (state.byId[proposal.id] === proposal ? state : { byId: { ...state.byId, [proposal.id]: proposal } }))
  },
  setRunning: (proposalId) => set({ runningId: proposalId }),
}))

export const resetDecidedProposals = (): void => useDecidedProposals.setState({ byId: {}, runningId: null })
