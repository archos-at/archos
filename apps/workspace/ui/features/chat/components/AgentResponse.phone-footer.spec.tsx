import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@/test-utils'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import type { ChatStoreWithHydration } from '../store'
import type { CitationSource } from '../types'
import { AgentResponse } from './AgentResponse'

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) => {
    const state: DeepPartial<ChatStoreWithHydration> = {
      currentConversation: null,
      projectId: 'p-1',
      patchConversationMessage: vi.fn(),
    }
    return selector ? selector(asStoreState<ChatStoreWithHydration>(state)) : state
  }),
}))

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ accessToken: null }) }))

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

const citations: CitationSource[] = [
  { id: 'c1', url: 'https://example.com/a', content: 'A', timestamp: new Date(), isCited: true, number: 1, title: 'Fire safety' },
  { id: 'c2', url: 'https://example.com/b', content: 'B', timestamp: new Date(), isCited: true, number: 2, title: 'Stairs' },
] as CitationSource[]

const answer = (
  <AgentResponse
    content="Two routes [1] and stairs [2]."
    citations={citations}
    messageId="m-phone"
    conversationId="conv-1"
    answerConfidence="high"
    timestamp={new Date('2026-07-17T10:30:00')}
  />
)

describe('the answer footer on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ feedback: [] }) }))
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({ matches: query === PHONE_QUERY, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList
    )
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  test('holds the details first, then copy, a menu and the vote, and nothing that needs a second row', () => {
    render(answer)
    const names = within(screen.getByTestId('answer-footer-actions'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
    expect(names).toEqual(['Show details for this answer', 'Copy', 'More actions', 'Mark this answer as helpful', 'Mark this answer as not helpful'])
  })

  test('one press opens the details in a sheet, which gives the focus back', async () => {
    const user = userEvent.setup()
    render(answer)
    const trigger = screen.getByTestId('answer-details-trigger')
    await user.click(trigger)
    expect(await screen.findByTestId('answer-details-sheet')).toBeVisible()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('answer-details-sheet')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  test('the source count opens every source in a sheet and takes the focus back', async () => {
    const user = userEvent.setup()
    render(answer)
    const count = screen.getByTestId('answer-sources-open')
    expect(count).toHaveTextContent('2 sources')
    await user.click(count)
    const sheet = await screen.findByTestId('answer-sources-sheet')
    expect(within(sheet).getAllByRole('listitem')).toHaveLength(2)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('answer-sources-sheet')).not.toBeInTheDocument())
    expect(count).toHaveFocus()
  })
})
