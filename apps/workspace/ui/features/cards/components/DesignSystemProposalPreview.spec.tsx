import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import brandDesign from '@/shared/document-design/default/design.json'
import { server } from '@/mocks/server'
import { PRODUCT_NAME } from '@/lib/brand'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { DesignSystemProposalReceipt } from './DesignSystemProposalPreview'
import { hasOwnReceipt, OperationProposalReceipt } from './operation-receipts'
import {
  PROPOSAL_ID,
  proposalBase,
  requests,
  resetKit,
  serve,
  startRecording,
} from './proposal-test-kit'

const chat = vi.hoisted(() => ({
  currentConversation: null as null | { messages: { cards: unknown[] }[] },
  setComposerPrefill: vi.fn(),
}))
vi.mock('@/features/chat/store', () => {
  const state = {
    projectId: null,
    get currentConversation() {
      return chat.currentConversation
    },
    setComposerPrefill: chat.setComposerPrefill,
    conversations: [],
    setCardDecision: vi.fn(),
  }
  const useChatStore = (selector: (s: typeof state) => unknown) => selector(state)
  useChatStore.getState = () => state
  return { useChatStore }
})
vi.mock('@/features/chat/hooks/use-project-facts', () => ({
  invalidateProjectFacts: vi.fn(),
  useProjectFacts: () => null,
}))

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>

const SYSTEM_ID = '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44'
const saved = (): DesignJson => ({
  ...(structuredClone(brandDesign) as unknown as DesignJson),
  name: 'Büro Berger',
})
const README = '# Regeln\n'

function proposedDesign(edit: (design: DesignJson) => void): DesignJson {
  const design = saved()
  edit(design)
  return design
}

const proposal = (
  input: Record<string, unknown>,
  operation = 'design-system-update'
): OperationProposal => ({
  ...proposalBase(),
  kind: 'operation',
  payload: { operation, input, summary: 'Change a design system’s slots or rules' },
  targets: [],
})

function serveSaved() {
  server.use(
    http.get(`/api/design-systems/${SYSTEM_ID}`, () =>
      HttpResponse.json({
        designSystem: {
          id: SYSTEM_ID,
          name: 'Büro Berger',
          scope: 'organization',
          revision: 'r',
          design: saved(),
          readme: README,
          manifest: {},
          files: [],
        },
      })
    )
  )
}

const renderCard = (input: Record<string, unknown>, operation = 'design-system-update') =>
  render(
    <DesignSystemProposalReceipt
      proposalId={PROPOSAL_ID}
      title="Change a design system’s slots or rules"
      operation={operation}
      input={input}
    />
  )

beforeEach(() => startRecording())
afterEach(() => {
  resetKit()
  chat.currentConversation = null
  chat.setComposerPrefill.mockClear()
})

describe('a proposed change to the office’s appearance, in the chat', () => {
  it.each([
    ['update', { params: { id: SYSTEM_ID } }],
    ['create', {}],
  ])('draws the look when the agent proposes it as design-system-change `act: %s`', async (act, target) => {
    const design = proposedDesign((next) => {
      ;(next.color.accent as { value: string }).value = '#1d4ed8'
    })
    const input = { act, ...target, body: { design, readme: README } }
    serve(proposal(input, 'design-system-change'))
    serveSaved()
    render(
      <OperationProposalReceipt
        proposalId={PROPOSAL_ID}
        title="Change the design system"
        operation="design-system-change"
        input={input}
      />
    )
    expect(await screen.findByTestId('design-system-proposal')).toBeInTheDocument()
    expect(screen.getByText(act === 'update' ? 'Changed look: Büro Berger' : 'New look: Büro Berger')).toBeInTheDocument()
    expect((await screen.findByTestId('design-system-sample-page')).innerHTML).toContain('#1d4ed8')
    expect(hasOwnReceipt('design-system-change', input)).toBe(true)
    expect(hasOwnReceipt('design-system-change', { act: 'file-put', path: 'logo.svg' })).toBe(false)
  })

  it('shows the look it makes and each changed colour as before and after, with no JSON in sight, and applies on one press', async () => {
    const design = proposedDesign((next) => {
      ;(next.color.accent as { value: string }).value = '#1d4ed8'
    })
    const input = { params: { id: SYSTEM_ID }, body: { design, readme: README } }
    serve(proposal(input))
    serveSaved()
    let applied = 0
    server.use(
      http.post(`/api/proposals/${PROPOSAL_ID}/apply`, () => {
        applied += 1
        return HttpResponse.json({
          proposal: { ...proposal(input), status: 'applied', results: [] },
        })
      })
    )
    const user = userEvent.setup()
    const { container } = renderCard(input)

    const changes = await screen.findByTestId('design-system-proposal')
    await waitFor(() => expect(within(changes).getByText('Accent')).toBeInTheDocument())
    expect(within(changes).getByText('from #c42b1c to #1d4ed8')).toBeInTheDocument()
    expect(within(changes).getByText('Accent ground')).toBeInTheDocument()
    expect(within(changes).getByText('from #fbe9e6 to #e8edfb')).toBeInTheDocument()
    const page = screen.getByTestId('design-system-sample-page').innerHTML
    expect(page).toContain('#1d4ed8')
    expect(page).toContain('background-color: #e8edfb')
    expect(container).not.toHaveTextContent('"color"')
    expect(container).not.toHaveTextContent('design-system-update')

    const apply = screen.getByRole('button', { name: 'Apply' })
    expect(apply).not.toHaveAttribute('aria-disabled')
    await user.click(apply)
    await waitFor(() => expect(applied).toBe(1))
    expect(requests).toContain(`GET /api/design-systems/${SYSTEM_ID}`)
  })

  it('keeps the accent ground a proposal sets beside a new accent', async () => {
    const design = proposedDesign((next) => {
      ;(next.color.accent as { value: string }).value = '#1d4ed8'
      ;(next.color.accentSoft as { value: string }).value = '#f0f4ff'
    })
    const input = { params: { id: SYSTEM_ID }, body: { design, readme: README } }
    serve(proposal(input))
    serveSaved()
    renderCard(input)

    const changes = await screen.findByTestId('design-system-proposal')
    await waitFor(() => expect(within(changes).getByText('Accent ground')).toBeInTheDocument())
    expect(within(changes).getByText('from #fbe9e6 to #f0f4ff')).toBeInTheDocument()
    expect(screen.getByTestId('design-system-sample-page').innerHTML).toContain(
      'background-color: #f0f4ff'
    )
  })

  it('keeps „Apply“ waiting until the person has opened what the picture cannot show: new guidance', async () => {
    const input = { params: { id: SYSTEM_ID }, body: { readme: '# Regeln\n\nNie Rot auf Blau.\n' } }
    serve(proposal(input))
    serveSaved()
    const user = userEvent.setup()
    renderCard(input)

    expect(await screen.findByText(`The guidance for ${PRODUCT_NAME} changes.`)).toBeInTheDocument()
    expect(screen.getByText('Colours, fonts and the name stay as they are.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Apply' })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: 'Show every detail' }))
    expect(screen.getByTestId('design-system-proposal-details')).toHaveTextContent(
      'Nie Rot auf Blau.'
    )
    expect(screen.getByRole('button', { name: 'Apply' })).not.toHaveAttribute('aria-disabled')
  })

  it('says which files it takes out of the office’s documents', async () => {
    const documentId = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'
    const input = {
      body: {
        from: SYSTEM_ID,
        design: saved(),
        fromDocuments: [
          { documentId, path: 'assets/logo.svg' },
          { documentId, path: 'fonts/Corporate-400.ttf' },
        ],
      },
    }
    serve(proposal(input, 'design-system-create'))
    serveSaved()
    renderCard(input, 'design-system-create')
    expect(await screen.findByTestId('design-system-proposal-files')).toHaveTextContent(
      'Taken from your files: logo, fonts.'
    )
  })

  it('starts the next round in the chat, and folds a draft once a newer one follows', async () => {
    const input = { params: { id: SYSTEM_ID }, body: { design: saved() } }
    const card = (proposalId: string, id = SYSTEM_ID) => ({
      type: 'operation_proposal',
      title: 't',
      operation: 'design-system-update',
      input: { params: { id }, body: {} },
      proposal_id: proposalId,
    })
    serve(proposal(input))
    serveSaved()
    chat.currentConversation = {
      messages: [{ cards: [card(PROPOSAL_ID)] }, { cards: [card('another', 'another-system')] }],
    }
    const user = userEvent.setup()
    const first = renderCard(input)
    await user.click(await screen.findByRole('button', { name: 'Ask for a change' }))
    expect(chat.setComposerPrefill).toHaveBeenCalledWith('Change the draft: ')
    first.unmount()

    chat.currentConversation.messages.push({ cards: [card('newer')] })
    renderCard(input)
    expect(screen.getByTestId('design-system-earlier-draft')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show it anyway' }))
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument()
  })

  it('compares a new system with the one it starts from', async () => {
    const design = proposedDesign((next) => {
      next.name = 'Atelier Nord'
    })
    const input = { body: { from: SYSTEM_ID, design } }
    serve(proposal(input, 'design-system-create'))
    serveSaved()
    renderCard(input, 'design-system-create')

    expect(await screen.findByText('Compared with the look in use now')).toBeInTheDocument()
    expect(await screen.findByText('Name: Atelier Nord')).toBeInTheDocument()
  })
})
