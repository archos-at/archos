import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import type { ProposalResponse } from '@/lib/proposals/types'

vi.mock('@/features/cards', () => ({
  OperationProposalReceipt: ({ proposalId, operation }: { proposalId: string; operation: string }) => <p data-testid="own-card">{`${operation} ${proposalId}`}</p>,
}))

import { InboxProposalDecision, type InboxProposalClient } from './InboxProposalDecision'

const answering = (over: object): InboxProposalClient & { read: ReturnType<typeof vi.fn> } => {
  const proposal = { id: 'prop_1', kind: 'operation', status: 'proposed', canDecide: true, originConversationId: null, payload: { operation: 'cad-change-apply', summary: 'Two walls', input: { params: { id: 'p', changeId: 'c' } } }, ...over }
  return { read: vi.fn(async () => ({ proposal }) as unknown as ProposalResponse), apply: vi.fn(), dismiss: vi.fn() }
}

describe('InboxProposalDecision', () => {
  it('shows an Archicad change from a program outside as its own card, which no conversation shows', async () => {
    render(<InboxProposalDecision proposalId="prop_1" client={answering({})} />)
    expect(await screen.findByTestId('own-card')).toHaveTextContent('cad-change-apply prop_1')
    expect(screen.queryByTestId('inbox-proposal-apply')).toBeNull()
  })

  it.each([
    ['one from a conversation, which has the card', { originConversationId: 'conv_1' }],
    ['another action, whose line does not say it all', { payload: { operation: 'folder-rename', summary: 'Rename', input: {} } }],
  ])('offers no decision for %s', async (_, over) => {
    const client = answering(over)
    render(<InboxProposalDecision proposalId="prop_1" client={client} />)
    await waitFor(() => expect(client.read).toHaveBeenCalled())
    await Promise.resolve()
    expect(screen.queryByTestId('own-card')).toBeNull()
    expect(screen.queryByTestId('inbox-proposal-apply')).toBeNull()
  })
})
