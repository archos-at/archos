import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { server } from '@/mocks/server'
import type { ProposedChangeView } from '@/lib/proposals/types'
import type { AnswerCard } from '@/shared/cards/schemas'
import { resetDecidedProposals } from '../decided-proposals'
import { AnswerCards, groupProposals } from './AnswerCards'
import { decidedByAnna, proposalBase, requests, resetKit, startRecording } from './proposal-test-kit'

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>

const SHORT = '00000000-0000-4000-8000-0000000000b1'
const ALSO_SHORT = '00000000-0000-4000-8000-0000000000b2'
const LONG = '00000000-0000-4000-8000-0000000000b3'

const proposal = (id: string, input: Record<string, unknown>, patch: Partial<OperationProposal> = {}): OperationProposal => ({
  ...proposalBase({ id }),
  kind: 'operation',
  payload: { operation: 'bim-check-confirm', input: { body: input }, summary: `Confirm ${id.slice(-2)}` },
  targets: [],
  ...patch,
})

const card = (id: string): AnswerCard =>
  ({ type: 'operation_proposal', title: `Confirm ${id.slice(-2)}`, operation: 'bim-check-confirm', input: {}, proposal_id: id }) as AnswerCard

const serveAll = (stored: Record<string, OperationProposal>) => {
  for (const [id, value] of Object.entries(stored)) {
    server.use(
      http.get(`/api/proposals/${id}`, () => HttpResponse.json({ proposal: value })),
      http.post(`/api/proposals/${id}/apply`, () =>
        HttpResponse.json({ proposal: { ...value, ...decidedByAnna('applied', [{ label: 'x', ok: true }]) } })
      )
    )
  }
}

const posts = () => requests.filter((line) => line.startsWith('POST')).sort()

beforeEach(() => {
  startRecording()
})

afterEach(() => {
  resetKit()
  resetDecidedProposals()
})

describe('several operation proposals of one answer', () => {
  it('stand under one heading, and „Apply all“ applies each one that can be applied as it stands', async () => {
    serveAll({
      [SHORT]: proposal(SHORT, { rule: 'OIB 2.3' }),
      [ALSO_SHORT]: proposal(ALSO_SHORT, { rule: 'OIB 4' }),
      [LONG]: proposal(LONG, { note: 'Fluchtweg '.repeat(60) }),
    })
    const user = userEvent.setup()
    render(<AnswerCards cards={[card(SHORT), card(ALSO_SHORT), card(LONG)]} projectId="proj-1" messageId="msg-1" />)

    const group = await screen.findByTestId('operation-proposal-group')
    expect(group).toHaveTextContent('3 actions proposed')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(3))

    await user.click(screen.getByTestId('operation-proposal-apply-all'))

    await waitFor(() =>
      expect(posts()).toEqual([`POST /api/proposals/${SHORT}/apply`, `POST /api/proposals/${ALSO_SHORT}/apply`].sort())
    )
    expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1)
  })

  it('groups only neighbouring operation proposals', () => {
    const cards = [card(SHORT), card(ALSO_SHORT), { type: 'formula' } as unknown as AnswerCard, card(LONG)]
    expect(groupProposals(cards, [0, 1, 2, 3])).toEqual([[0, 1], [2], [3]])
  })
})
