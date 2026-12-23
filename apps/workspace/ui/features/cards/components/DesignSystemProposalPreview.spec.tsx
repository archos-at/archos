import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import brandDesign from '@/shared/document-design/default/design.json'
import { server } from '@/mocks/server'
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
  askThroughComposer: vi.fn(),
}))
vi.mock('@/features/chat/store', () => {
  const state = {
    projectId: null,
    get currentConversation() {
      return chat.currentConversation
    },
    setComposerPrefill: chat.setComposerPrefill,
    askThroughComposer: chat.askThroughComposer,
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
    expect(await screen.findByRole('heading', { name: 'A look for Büro Berger' })).toBeInTheDocument()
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
    await waitFor(() => expect(within(changes).getByText('Colour')).toBeInTheDocument())
    expect(within(changes).getByText('from #c42b1c to #1d4ed8')).toBeInTheDocument()
    expect(within(changes).getByTestId('design-system-proposal-also')).toHaveTextContent('Also changes: lines and surfaces')
    const page = screen.getByTestId('design-system-sample-page').innerHTML
    expect(page).toContain('#1d4ed8')
    expect(container).not.toHaveTextContent('"color"')
    expect(container).not.toHaveTextContent('design-system-update')

    const apply = screen.getByRole('button', { name: 'Use this look' })
    expect(apply).not.toHaveAttribute('aria-disabled')
    await user.click(apply)
    await waitFor(() => expect(applied).toBe(1))
    expect(requests).toContain(`GET /api/design-systems/${SYSTEM_ID}`)
  })

  it('draws the choices a draft leaves out as they are saved', async () => {
    const design = proposedDesign((next) => void (next.language = { tables: 'grid' }))
    const input = { params: { id: SYSTEM_ID }, body: { design } }
    serve(proposal(input))
    server.use(
      http.get(`/api/design-systems/${SYSTEM_ID}`, () =>
        HttpResponse.json({
          designSystem: { id: SYSTEM_ID, revision: 'r', design: { ...saved(), language: { accent: 'titles', figures: 'plain' } }, readme: README, files: [] },
        })
      )
    )
    renderCard(input)
    expect(await screen.findByText('Tables: Grid')).toBeInTheDocument()
    const page = screen.getByTestId('design-system-sample-page')
    expect(page.querySelector('[data-figures]')).toHaveAttribute('data-figures', 'plain')
    expect(screen.queryByText(/^Key figures: /)).not.toBeInTheDocument()
  })

  it('shows new instructions as sentences, and needs no second press to be used', async () => {
    const readme = '# Regeln\n\n- Nie `accent` auf Blau.\n- Zwei.\n- Drei.\n- **Vier.**\n'
    const input = { params: { id: SYSTEM_ID }, body: { readme } }
    serve(proposal(input))
    serveSaved()
    const user = userEvent.setup()
    renderCard(input)

    const instructions = await screen.findByTestId('design-system-proposal-instructions')
    expect(instructions).toHaveTextContent('In words')
    expect(within(instructions).getByText('Nie accent auf Blau.')).toBeInTheDocument()
    expect(within(instructions).queryByText('Vier.')).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Use this look' })).not.toHaveAttribute('aria-disabled')
    await user.click(screen.getByRole('button', { name: 'Show all' }))
    expect(within(instructions).getByText('Vier.')).toBeInTheDocument()
  })

  it('waits when the look in use cannot be read, because then nobody sees what changes', async () => {
    const input = { params: { id: SYSTEM_ID }, body: { design: saved() } }
    serve(proposal(input))
    server.use(http.get(`/api/design-systems/${SYSTEM_ID}`, () => new HttpResponse(null, { status: 500 })))
    renderCard(input)
    expect(await screen.findByTestId('proposal-accept-blocked')).toHaveTextContent('could not be read')
    expect(screen.getByRole('button', { name: 'Use this look' })).toHaveAttribute('aria-disabled', 'true')
  })

  it.each([
    ['the file the office missed it in', [{ type: 'document_draft', title: 'Report', path: '/drafts/r.docx' }], 'Make “Report” again', 'Make “Report” again in our new look.'],
    ['a sample letter without one', [], 'Write a sample letter', 'Write a sample letter in our new look, as a Word file.'],
  ])('once used, keeps the pages and offers %s', async (_, cards, name, message) => {
    const input = { params: { id: SYSTEM_ID }, body: { design: saved() } }
    serve({ ...proposal(input), status: 'applied', results: [] })
    serveSaved()
    chat.currentConversation = { messages: [{ cards }] }
    const user = userEvent.setup()
    renderCard(input)
    expect(await screen.findByText('Büro Berger now has its own look.')).toBeInTheDocument()
    expect(await screen.findByTestId('design-system-sample-page')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name }))
    expect(chat.askThroughComposer).toHaveBeenCalledWith(message)
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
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
      'Taken from your files: logo and fonts'
    )
  })

  it('draws the logo it takes out of a document, before anything is saved', async () => {
    const documentId = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'
    const design = proposedDesign((next) => void (next.assets.logo = 'assets/logo.svg'))
    const input = { body: { from: SYSTEM_ID, design, fromDocuments: [{ documentId, path: 'assets/logo.svg' }] } }
    const asked: string[] = []
    serve(proposal(input, 'design-system-create'))
    server.use(
      http.get(`/api/design-systems/${SYSTEM_ID}`, ({ request }) => {
        const query = new URL(request.url).searchParams
        if (!query.has('path')) return HttpResponse.json({ designSystem: { id: SYSTEM_ID, revision: 'r', design: saved(), readme: README, files: [] } })
        asked.push(`${query.get('documentId')} ${query.get('path')}`)
        return new HttpResponse('<svg/>')
      })
    )
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo')
    renderCard(input, 'design-system-create')
    const page = await screen.findByTestId('design-system-sample-page')
    await waitFor(() => expect(page.querySelector('img')).toHaveAttribute('src', 'blob:logo'))
    expect(asked).toEqual([`${documentId} assets/logo.svg`])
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
    await user.click(await screen.findByRole('button', { name: 'Change something' }))
    expect(chat.setComposerPrefill).toHaveBeenCalledWith('Change the draft: ')
    first.unmount()

    chat.currentConversation.messages.push({ cards: [card('newer')] })
    renderCard(input)
    expect(screen.getByTestId('design-system-earlier-draft')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use this look' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show it' }))
    expect(await screen.findByRole('button', { name: 'Use this look' })).toBeInTheDocument()
  })
})
