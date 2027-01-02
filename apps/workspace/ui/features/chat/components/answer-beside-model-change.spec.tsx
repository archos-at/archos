import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { chatCopy } from '@/i18n/namespaces/chat'
import { CAD_CHANGE_APPLY } from '@/shared/cards/model-change'
import { resetDecidedProposals, useDecidedProposals } from '@/features/cards/decided-proposals'
import { resetMovedOn, useMovedOn } from '@/features/cad'
import { CadClientProvider } from '@/features/cad/hooks/client-context'
import { HTTP_CAD_CLIENT } from '@/features/cad/lib/client'
import { cadCopy } from '@/i18n/namespaces/cad'
import { changeMovedOn } from '@/features/cad/hooks/moved-on'
import type { AnswerMeta } from '@/lib/conversations/message-answer-meta'
import type { ProposedChangeView } from '@/lib/proposals/types'
import type { AnswerCard } from '@/shared/cards/schemas'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '../store'
import { AgentResponse } from './AgentResponse'

vi.mock('../hooks/use-paced-text', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/use-paced-text')>()
  return {
    ...actual,
    usePacedText: (...[text, streaming, , ...rest]: Parameters<typeof actual.usePacedText>) =>
      actual.usePacedText(text, streaming, true, ...rest),
  }
})
const chat = vi.hoisted(() => ({ state: {} as Record<string, unknown> }))
vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) => {
    const state: DeepPartial<ChatStoreWithHydration> = { currentConversation: null, projectId: null, patchConversationMessage: vi.fn(), ...chat.state }
    return selector ? selector(asStoreState<ChatStoreWithHydration>(state)) : state
  }),
}))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ accessToken: null }) }))
vi.mock('@/features/cards/components/AnswerCards', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/cards/components/AnswerCards')>()),
  AnswerCardItem: ({ card }: { card: AnswerCard }) => <div data-testid="card">{card.type}</div>,
}))
vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span data-testid="prose">{content}</span>,
}))

const ID = '5f5b7a5c-1f0e-4a9d-9c3a-2f2f9a1b7c11'
const proposal = (operation: string): AnswerCard => ({ type: 'operation_proposal', title: 'Move walls', operation, input: {}, proposal_id: ID })
const change = proposal(CAD_CHANGE_APPLY)
const reported: AnswerMeta = { v: 1, kind: 'work', work: { proposed: [{ text: 'Move ten walls', ref: ID }] } }
const { answerSources, cards: cardCopy } = chatCopy.messages.en

beforeEach(() => {
  resetDecidedProposals()
  resetMovedOn()
  chat.state = {}
})

describe('an answer beside a model change', () => {
  test('does not say that a search found no sources; another proposal still does', () => {
    const { rerender } = render(<AgentResponse content="Vorbereitet." cards={[change]} lookupFoundNothing />)
    expect(screen.queryByText(answerSources.lookupFoundNothing)).toBeNull()

    rerender(<AgentResponse content="Vorbereitet." cards={[proposal('folder-rename')]} lookupFoundNothing />)
    expect(screen.getByText(answerSources.lookupFoundNothing)).toBeInTheDocument()
  })

  test('does not repeat the proposal its card shows', () => {
    render(<AgentResponse content="Vorbereitet." cards={[change]} answerMeta={reported} />)
    expect(screen.getByTestId('card')).toBeInTheDocument()
    expect(screen.queryByText(cardCopy.workReport.eyebrow)).toBeNull()
  })

  test('lists a proposal without a card until it is decided', async () => {
    render(<AgentResponse content="Vorbereitet." answerMeta={reported} />)
    expect(screen.getByText('Move ten walls')).toBeInTheDocument()

    act(() => useDecidedProposals.getState().record({ id: ID, status: 'applied' } as ProposedChangeView))
    await waitFor(() => expect(screen.queryByText(cardCopy.workReport.eyebrow)).not.toBeInTheDocument())
  })
})

describe('the card of a model change inside its answer', () => {
  const boxesIn = /\boverflow-(hidden|auto|scroll|[xy]-\w+)\b/
  const boxing = (from: Element, root: Element): string[] => {
    const found: string[] = []
    for (let at = from.parentElement; at && at !== root; at = at.parentElement) {
      if (boxesIn.test(at.className)) found.push(at.className)
    }
    return found
  }

  test.each([false, true])('sits in no box that scrolls or hides on its own, so its decision can stay in sight (arriving: %s)', (isStreaming) => {
    const { container } = render(<AgentResponse content="Vorbereitet." cards={[change]} isStreaming={isStreaming} messageId="m-1" />)
    expect(boxing(screen.getByTestId('card'), container)).toEqual([])
  })
})

describe('the text beside what the person or the model has moved on from', () => {
  test('stands in full while the decision is open, and folds behind one closed line once the person decided', () => {
    render(<AgentResponse content="Am Modell ist noch nichts geändert." cards={[change]} messageId="m-1" />)
    expect(screen.queryByTestId('text-before-decision')).toBeNull()
    expect(screen.getByTestId('prose')).toBeVisible()

    act(() => useDecidedProposals.getState().record({ id: ID, status: 'applied' } as ProposedChangeView))
    const said = screen.getByTestId('text-before-decision')
    expect(said).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('prose')).not.toBeVisible()
    expect(said.compareDocumentPosition(screen.getByTestId('prose')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(said.compareDocumentPosition(screen.getByTestId('card')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()

    fireEvent.click(said)
    expect(said).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('prose')).toBeVisible()
  })

  const prepared: AnswerCard = { ...change, input: { params: { id: 'p-1', changeId: 'change-1' } } } as AnswerCard
  const folded = () => {
    expect(screen.getByTestId('text-before-decision')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('prose')).not.toBeVisible()
  }

  test.each([
    ['carried out from the program', 'applied', null],
    ['discarded', 'dismissed', null],
    ['replaced by a later one', 'superseded', null],
    ['undone', 'applied', 'change-2'],
  ] as const)('folds once the change was %s, with nobody deciding in this chat', (_, status, revertedBy) => {
    render(<AgentResponse content="Am Modell ist noch nichts geändert." cards={[prepared]} messageId="m-1" />)
    act(() => useMovedOn.getState().mark('change-1', changeMovedOn({ status, revertedBy })))
    folded()
  })

  test('folds in the moment the card turns, not while its button is still pressed', () => {
    render(<AgentResponse content="Am Modell ist noch nichts geändert." cards={[prepared]} messageId="m-1" />)
    act(() => useMovedOn.getState().press('change-1', true))
    act(() => useDecidedProposals.getState().record({ id: ID, status: 'applied' } as ProposedChangeView))
    expect(screen.queryByTestId('text-before-decision')).toBeNull()
    act(() => useMovedOn.getState().press('change-1', false))
    folded()
  })

  test('leaves the text standing while the change still waits, and for another change moving on', () => {
    render(<AgentResponse content="Am Modell ist noch nichts geändert." cards={[prepared]} messageId="m-1" />)
    act(() => useMovedOn.getState().mark('change-other', true))
    expect(screen.queryByTestId('text-before-decision')).toBeNull()
    expect(screen.getByTestId('prose')).toBeVisible()
  })

  test('leaves the words about a highlight standing once the highlight was ended in the program', async () => {
    const question = {
      id: 'q-1',
      role: 'user',
      messageType: 'user',
      content: 'Zeig die zwölf Wände',
      timestamp: new Date(0),
      thinkingSteps: [{ id: 's', userMessageId: 'q-1', timestamp: '2026-12-24T09:00:00Z', kind: 'action', isComplete: true, action: { verb: 'workspace', status: 'ok', target: 'cad-show' } }],
    }
    const answer = { id: 'm-1', role: 'assistant', messageType: 'agent_response', content: 'Ich habe die zwölf Wände markiert.', timestamp: new Date(0) }
    chat.state = { projectId: 'p1', currentConversation: { messages: [question, answer] } }
    const shown = vi.fn(() => Promise.resolve({ elements: 12, showing: false, paintedNothing: false, plan: null }))
    render(
      <CadClientProvider value={{ ...HTTP_CAD_CLIENT, live: false, shown }}>
        <AgentResponse content="Ich habe die zwölf Wände markiert." messageId="m-1" />
      </CadClientProvider>
    )
    await screen.findByRole('button', { name: cadCopy.messages.en.shown.show })
    expect(screen.queryByTestId('text-before-decision')).toBeNull()
    expect(screen.getByTestId('prose')).toBeVisible()
  })

  test('leaves showing the elements to the card of the change, with no second press for the answer', async () => {
    const question = {
      id: 'q-1',
      role: 'user',
      messageType: 'user',
      content: 'Die Fenster im 1. OG auf 90 cm',
      timestamp: new Date(0),
      thinkingSteps: [{ id: 's', userMessageId: 'q-1', timestamp: '2026-12-24T09:00:00Z', kind: 'action', isComplete: true, action: { verb: 'workspace', status: 'ok', target: 'cad-show' } }],
    }
    const answer = { id: 'm-1', role: 'assistant', messageType: 'agent_response', content: 'Die Karte ist fertig.', timestamp: new Date(0) }
    chat.state = { projectId: 'p1', currentConversation: { messages: [question, answer] } }
    const shown = vi.fn(() => Promise.resolve({ elements: 10, showing: true, paintedNothing: false, plan: null }))
    render(
      <CadClientProvider value={{ ...HTTP_CAD_CLIENT, live: false, shown }}>
        <AgentResponse content="Die Karte ist fertig." cards={[prepared]} messageId="m-1" />
      </CadClientProvider>
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(shown).not.toHaveBeenCalled()
  })

  test('does not fold an answer that proposes nothing', () => {
    render(<AgentResponse content="Die Wände sind 2,80 m hoch." messageId="m-1" />)
    expect(screen.queryByTestId('text-before-decision')).toBeNull()
    expect(screen.getByTestId('prose')).toBeVisible()
  })
})

describe('a proposal in a running answer', () => {
  test('stands from the first moment and stays while the text is still typed', async () => {
    const sentence = 'Die Karte versetzt die Wände um einen Meter. '.repeat(60)
    const { rerender } = render(<AgentResponse content="" cards={[change]} isStreaming messageId="m-1" />)
    const card = screen.getByTestId('card')

    rerender(<AgentResponse content={sentence} cards={[change]} isStreaming messageId="m-1" />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)))

    expect(screen.getByTestId('prose').textContent!.length).toBeLessThan(sentence.length)
    expect(screen.getByTestId('card')).toBe(card)
    expect(card.compareDocumentPosition(screen.getByTestId('prose')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('keeps its place before the text once the answer is done, for every proposal the call stored', () => {
    const { rerender } = render(<AgentResponse content="Vorbereitet." cards={[proposal('folder-rename')]} isStreaming messageId="m-1" />)
    const isFirst = () =>
      Boolean(screen.getByTestId('card').compareDocumentPosition(screen.getByTestId('prose')) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(isFirst()).toBe(true)
    rerender(<AgentResponse content="Vorbereitet." cards={[proposal('folder-rename')]} messageId="m-1" />)
    expect(isFirst()).toBe(true)
  })

  test('is drawn once, before the text, even where the answer names its place', () => {
    render(<AgentResponse content={'Vorbereitet.\n\n[[card:1]]\n\nBitte prüfen.'} cards={[change]} messageId="m-1" />)
    expect(screen.getAllByTestId('card')).toHaveLength(1)
  })
})
