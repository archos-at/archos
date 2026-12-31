import { http, HttpResponse } from 'msw'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@/test-utils'
import { server } from '@/mocks/server'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { resetDecidedProposals } from '../decided-proposals'
import { OperationProposalReceipt } from './operation-receipts'
import { decidedByAnna, PROPOSAL_ID, proposalBase, resetKit, serve } from './proposal-test-kit'

const askThroughComposer = vi.fn()
const setComposerPrefill = vi.fn()
vi.mock('@/features/chat/store', () => {
  const state = {
    projectId: 'proj-1',
    currentConversation: { id: 'conv-1', messages: [] },
    conversations: [],
    setCardDecision: vi.fn(),
    askThroughComposer: (text: string) => askThroughComposer(text),
    setComposerPrefill: (text: string) => setComposerPrefill(text),
  }
  const useChatStore = (selector: (s: typeof state) => unknown) => selector(state)
  useChatStore.getState = () => state
  return { useChatStore }
})
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'user_me', name: 'Mia Huber' }, isAuthenticated: true }) }))

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>

const input = {
  params: { id: 'proj-1' },
  body: {
    name: 'Offene Punkte',
    prompt: 'Sammle die offenen Punkte.',
    grounding: { documents: [{ documentId: 'd1', name: 'Protokoll 12' }], guidelines: [] },
    brief: {
      output: { format: 'excel', template: 'Punkteliste', structure: ['Punkt', 'Frist'] },
      rules: [{ text: 'Nach Frist sortieren.', assumed: true }],
      criteria: [{ text: 'Jeder Punkt nennt sein Protokoll.' }],
      missing: ['Protokoll 13'],
      folder: 'Protokolle',
      scope: 'project',
    },
  },
}

const proposal = (patch: Partial<OperationProposal> = {}): OperationProposal =>
  ({
    ...proposalBase(),
    kind: 'operation',
    payload: { operation: 'task-create', input, summary: 'Offene Punkte' },
    ...patch,
  }) as OperationProposal

const card = <OperationProposalReceipt proposalId={PROPOSAL_ID} title="Offene Punkte" operation="task-create" input={input} />

/** The list of members is refused to an editor. */
const refusePeople = () => server.use(http.get('/api/projects/proj-1/members', () => HttpResponse.json({ error: 'Forbidden' }, { status: 403 })))

let applied: unknown[]

beforeEach(() => {
  applied = []
  vi.clearAllMocks()
  server.use(
    http.get('/api/projects/proj-1/members', () => HttpResponse.json({ members: [] })),
    http.post(`/api/proposals/${PROPOSAL_ID}/apply`, async ({ request }) => {
      applied.push(await request.json())
      return HttpResponse.json({ proposal: proposal(decidedByAnna('applied')) })
    }),
  )
})

afterEach(() => {
  resetKit()
  cleanup()
  resetDecidedProposals()
})

describe('an automation proposed in the chat', () => {
  it('tells the time in the zone the schedule will run in when it names none, which is the office’s', async () => {
    const weekly = { ...input, body: { ...input.body, scheduleCron: '0 7 * * 1' } }
    serve(proposal({ timeZone: 'Asia/Tokyo', payload: { operation: 'task-create', input: weekly, summary: 'Offene Punkte' } }))
    render(card)
    await waitFor(() => expect(screen.getByTestId('task-proposal-start')).toHaveTextContent('Every Monday at 07:00 AM · Asia/Tokyo'))
  })

  it('says what it does, what is missing and what was assumed', async () => {
    serve(proposal())
    render(card)
    await screen.findByRole('button', { name: /Create and start/ })
    expect(screen.getByTestId('task-proposal-start')).toHaveTextContent('On demand')
    expect(screen.getByTestId('task-proposal-basis')).toHaveTextContent('Protokoll 12')
    expect(screen.getByTestId('task-proposal-basis')).toHaveTextContent('Missing: Protokoll 13')
    expect(screen.getByTestId('task-proposal-output')).toHaveTextContent('Punkteliste')
    expect(within(screen.getByTestId('task-proposal-rules')).getByText('Assumption')).toBeInTheDocument()
    expect(within(screen.getByTestId('task-proposal-criteria')).queryByText('Assumption')).toBeNull()
    expect(screen.getByTestId('task-proposal-approval')).toHaveTextContent('then filed in Protokolle')
  })

  it('is created and started in one press, with what was changed on the card', async () => {
    serve(proposal())
    render(card)
    const create = await screen.findByRole('button', { name: /Create and start/ })
    await userEvent.click(screen.getByRole('radio', { name: 'Only me' }))
    await userEvent.click(create)
    await waitFor(() => expect(applied).toEqual([{ task: { scope: 'me', start: true } }]))
  })

  it('names its creator as the approver once only they see it', async () => {
    const annas = { ...input, body: { ...input.body, brief: { ...input.body.brief, approverUserId: 'user_anna' } } }
    serve(proposal({ payload: { operation: 'task-create', input: annas, summary: 'Offene Punkte' } } as never))
    render(card)
    const create = await screen.findByRole('button', { name: /Create and start/ })
    await userEvent.click(screen.getByRole('radio', { name: 'Only me' }))
    expect(screen.getByRole('combobox')).toBeDisabled()
    await userEvent.click(create)
    await waitFor(() => expect(applied).toEqual([{ task: { scope: 'me', approverUserId: 'user_me', start: true } }]))
  })

  it('offers the whole office only to a person who may give it a template', async () => {
    refusePeople()
    serve(proposal({ officeWide: false }))
    render(card)
    await screen.findByRole('button', { name: /Create and start/ })
    expect(screen.getByRole('radio', { name: 'Whole office' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Only me' })).toBeEnabled()
  })

  it('falls back to the project when the office was proposed to someone who may not choose it', async () => {
    refusePeople()
    const officeWide = { ...input, body: { ...input.body, brief: { ...input.body.brief, scope: 'office' } } }
    serve(proposal({ officeWide: false, payload: { operation: 'task-create', input: officeWide, summary: 'Offene Punkte' } } as never))
    render(card)
    expect(await screen.findByText('Only an admin of the project can choose “Whole office”.')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'This project' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: /Create and start/ }))
    await waitFor(() => expect(applied).toEqual([{ task: { scope: 'project', start: true } }]))
  })

  it('offers the office at once to a person who may, without waiting for the list of people', async () => {
    refusePeople()
    const officeWide = { ...input, body: { ...input.body, brief: { ...input.body.brief, scope: 'office' } } }
    serve(proposal({ officeWide: true, payload: { operation: 'task-create', input: officeWide, summary: 'Offene Punkte' } } as never))
    render(card)
    await userEvent.click(await screen.findByRole('button', { name: /Create and start/ }))
    await waitFor(() => expect(applied).toEqual([{ task: { start: true } }]))
  })

  it('says when the first run could not start', async () => {
    const keptAnswer = { task: { id: 'def-1' }, run: { id: 'run-1', status: 'error', conversationId: null } }
    serve(proposal(decidedByAnna('applied', [{ label: 'Offene Punkte', ok: true, keptAnswer }])))
    render(card)
    expect(await screen.findByText('“Offene Punkte” is set up, but its first run could not start.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open run' })).toBeNull()
  })

  it('is only created by the second button', async () => {
    serve(proposal())
    render(card)
    await userEvent.click(await screen.findByRole('button', { name: /Only create/ }))
    await waitFor(() => expect(applied).toEqual([{ task: { start: false } }]))
  })

  it('is cancelled without creating anything, and leads back to the automations', async () => {
    serve(proposal())
    server.use(http.post(`/api/proposals/${PROPOSAL_ID}/dismiss`, () => HttpResponse.json({ proposal: proposal(decidedByAnna('dismissed')) })))
    render(card)
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('“Offene Punkte” was not created.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to Automation' })).toHaveAttribute('href', '/app/projects/proj-1/automation')
    expect(applied).toEqual([])
  })

  it('takes a schedule and any other change through the chat', async () => {
    serve(proposal())
    render(card)
    await userEvent.click(await screen.findByRole('button', { name: 'Add a schedule' }))
    expect(askThroughComposer).toHaveBeenCalledWith('With a schedule, please.')
    await userEvent.click(screen.getByRole('button', { name: 'Change something' }))
    expect(setComposerPrefill).toHaveBeenCalledWith('Please change: ')
    expect(applied).toEqual([])
  })
})
