import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor } from '@/test-utils'
import { resetDecidedProposals, useDecidedProposals } from '@/features/cards/decided-proposals'
import type { InboxItemView } from '@/lib/inbox/types'
import type { ProposalResponse, ProposedChangeView } from '@/lib/proposals/types'
import { InboxProposalDecision, type InboxProposalClient } from './InboxProposalDecision'

const toast = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const change = (id: string, status: ProposedChangeView['status'] = 'proposed'): ProposedChangeView =>
  ({ id, status, kind: 'memory', projectId: 'p1', canDecide: true, results: null, payload: { content: 'State areas as net floor area' } }) as unknown as ProposedChangeView
const asked = (id: string) => ({ id: `item-${id}`, type: 'agent.proposal_waiting', anchorId: id, resourceType: 'conversation', href: '/app/chat?session=c1' }) as InboxItemView & { anchorId: string }

const client = (overrides: Partial<InboxProposalClient> = {}): InboxProposalClient => ({
  read: vi.fn(async (id: string) => ({ proposal: change(id) }) as ProposalResponse),
  dismiss: vi.fn(async (id: string) => ({ proposal: change(id, 'dismissed') }) as ProposalResponse),
  ...overrides,
})

const decide = (status: ProposedChangeView['status']): void => act(() => useDecidedProposals.getState().record(change('one', status)))

beforeEach(resetDecidedProposals)
afterEach(() => vi.clearAllMocks())

test('a no is meant for every chat that asked the same', async () => {
  const api = client()
  const onDecided = vi.fn()
  render(<InboxProposalDecision item={asked('one')} same={[asked('two'), asked('three')]} onDecided={onDecided} client={api} />)
  expect(await screen.findByTestId('inbox-proposal-same')).toHaveTextContent('3')
  decide('dismissed')
  await waitFor(() => expect(onDecided).toHaveBeenCalledWith([asked('one'), asked('two'), asked('three')]))
  expect(vi.mocked(api.dismiss).mock.calls).toEqual([['two'], ['three']])
})

test('a yes is only for the chat it was given in', async () => {
  const api = client()
  const onDecided = vi.fn()
  render(<InboxProposalDecision item={asked('one')} same={[asked('two')]} onDecided={onDecided} client={api} />)
  await screen.findByTestId('inbox-proposal-decision')
  decide('applied')
  await waitFor(() => expect(onDecided).toHaveBeenCalledWith([asked('one')]))
  expect(api.dismiss).not.toHaveBeenCalled()
})

test('one that could not be turned down stays open, and the reader hears of it', async () => {
  const onDecided = vi.fn()
  render(<InboxProposalDecision item={asked('one')} same={[asked('two')]} onDecided={onDecided} client={client({ dismiss: vi.fn(async () => Promise.reject(new Error('offline'))) })} />)
  await screen.findByTestId('inbox-proposal-decision')
  decide('dismissed')
  await waitFor(() => expect(onDecided).toHaveBeenCalledWith([asked('one')]))
  expect(toast.mock.calls.at(-1)?.[1]).toHaveProperty('description')
})

test('a change that failed is not settled', async () => {
  const onDecided = vi.fn()
  render(<InboxProposalDecision item={asked('one')} onDecided={onDecided} client={client()} />)
  await screen.findByTestId('inbox-proposal-decision')
  decide('failed')
  expect(onDecided).not.toHaveBeenCalled()
})
