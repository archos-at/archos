'use client'

import type { JSX } from 'react'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { OperationProposalReceipt } from './components/operation-receipts'
import { FileOperationReceipt, MemoryReceipt, ProfilePatchReceipt } from './components/ProposalReceipts'

/** A waiting change outside its chat, drawn and decided as the chat does; its title is the one of the page around it. A suggested standard is decided in a dialog of its own. */
export function ProposalCard({ proposal, about = null }: { proposal: ProposedChangeView; about?: string | null }): JSX.Element | null {
  switch (proposal.kind) {
    case 'operation':
      return <OperationProposalReceipt proposalId={proposal.id} title={about ?? proposal.payload.summary} operation={proposal.payload.operation} input={proposal.payload.input} />
    case 'file_operation':
      return (
        <FileOperationReceipt
          proposalId={proposal.id}
          title=""
          operation={proposal.payload.operation}
          operations={proposal.payload.operations}
          note={proposal.payload.note}
        />
      )
    case 'memory':
      return <MemoryReceipt proposalId={proposal.id} title="" {...proposal.payload} />
    case 'project_profile':
      return <ProfilePatchReceipt proposalId={proposal.id} projectId={proposal.projectId} title={proposal.payload.title} rationale={proposal.payload.rationale ?? ''} patch={proposal.payload.patch} />
    case 'office_shelf_norm':
      return null
  }
}
