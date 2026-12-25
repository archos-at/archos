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
  const current = { ...stored }
  for (const id of Object.keys(stored)) {
    server.use(http.get(`/api/proposals/${id}`, () => HttpResponse.json({ proposal: current[id] })))
  }
  server.use(
    http.post('/api/proposals/apply-many', async ({ request }) => {
      const { proposalIds } = (await request.json()) as { proposalIds: string[] }
      applied.push(proposalIds)
      const results = proposalIds.map((id) => {
        current[id] = { ...current[id], ...decidedByAnna('applied', [{ label: 'x', ok: true }]) }
        return { id, proposal: current[id] }
      })
      return HttpResponse.json({ results })
    })
  )
}

const applied: string[][] = []

const posts = () => requests.filter((line) => line.startsWith('POST')).sort()

beforeEach(() => {
  startRecording()
  applied.length = 0
})

afterEach(() => {
  resetKit()
  resetDecidedProposals()
})

describe('several operation proposals of one answer', () => {
  it('stand under one heading, and „Apply all“ asks the server once to apply each one that can be applied as it stands', async () => {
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

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(1))
    expect(posts()).toEqual(['POST /api/proposals/apply-many'])
    expect(applied).toEqual([[SHORT, ALSO_SHORT]])
    expect(await screen.findByTestId('operation-proposal-group-waiting')).toHaveTextContent('Nothing can be applied yet')
  })

  it('says nothing can be applied yet while every proposal still has a shortened value to read', async () => {
    serveAll({ [LONG]: proposal(LONG, { note: 'Fluchtweg '.repeat(60) }), [SHORT]: proposal(SHORT, { note: 'Treppe '.repeat(60) }) })
    render(<AnswerCards cards={[card(LONG), card(SHORT)]} projectId="proj-1" messageId="msg-1" />)

    expect(await screen.findByTestId('operation-proposal-group-waiting')).toHaveTextContent('Nothing can be applied yet')
    expect(screen.getByTestId('operation-proposal-apply-all')).toBeDisabled()
  })

  it('leaves out what this person may not decide, and asks nothing when that is all of them', async () => {
    serveAll({
      [SHORT]: proposal(SHORT, { rule: 'OIB 2.3' }),
      [ALSO_SHORT]: proposal(ALSO_SHORT, { rule: 'OIB 4' }, { canDecide: false }),
      [LONG]: proposal(LONG, { rule: 'OIB 6' }, { canDecide: false, canOnlyDismiss: true }),
    })
    const user = userEvent.setup()
    render(<AnswerCards cards={[card(SHORT), card(ALSO_SHORT), card(LONG)]} projectId="proj-1" messageId="msg-1" />)
    await waitFor(() => expect(screen.getAllByTestId('proposal-unavailable')).toHaveLength(2))

    await user.click(screen.getByTestId('operation-proposal-apply-all'))

    await waitFor(() => expect(applied).toEqual([[SHORT]]))
    await waitFor(() => expect(screen.getByTestId('operation-proposal-apply-all')).toBeDisabled())
    expect(screen.queryByTestId('operation-proposal-group-waiting')).not.toBeInTheDocument()
  })

  it('groups only neighbouring operation proposals, at most 50 under one heading', () => {
    const cards = [card(SHORT), card(ALSO_SHORT), { type: 'formula' } as unknown as AnswerCard, card(LONG)]
    expect(groupProposals(cards, [0, 1, 2, 3])).toEqual([[0, 1], [2], [3]])
    const many = Array.from({ length: 51 }, () => card(SHORT))
    expect(groupProposals(many, many.map((_, index) => index)).map((group) => group.length)).toEqual([50, 1])
  })

  it('shows why an action was refused, and a lost answer as unknown rather than refused', async () => {
    serveAll({ [SHORT]: proposal(SHORT, { rule: 'OIB 2.3' }), [ALSO_SHORT]: proposal(ALSO_SHORT, { rule: 'OIB 4' }) })
    server.use(
      http.post('/api/proposals/apply-many', () =>
        HttpResponse.json({ results: [{ id: SHORT, error: 'This proposal was already decided.', code: 'CONFLICT' }] })
      )
    )
    const user = userEvent.setup()
    render(<AnswerCards cards={[card(SHORT), card(ALSO_SHORT)]} projectId="proj-1" messageId="msg-1" />)
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Apply' })).toHaveLength(2))

    await user.click(screen.getByTestId('operation-proposal-apply-all'))
    expect(await screen.findByTestId('operation-proposal-group-refused')).toHaveTextContent('This proposal was already decided.')

    server.use(http.post('/api/proposals/apply-many', () => HttpResponse.error()))
    await user.click(screen.getByTestId('operation-proposal-apply-all'))
    expect(await screen.findByTestId('operation-proposal-group-unknown')).toBeInTheDocument()
    expect(screen.queryByTestId('operation-proposal-group-refused')).toBeNull()
  })
})
