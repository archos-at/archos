// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { productionSources, nodesOf, parseSource, ts } from '@/test-utils/source-ast'
import { useChatStore } from '@/features/chat/store'
import { ChatArea } from '@/features/layout/components/ChatArea'

const mockFeedback = vi.hoisted(() => ({ state: null as null | { verdict: 'up' | 'down' } }))

vi.mock('@/features/chat/hooks/use-answer-feedback', () => ({
  useAnswerFeedback: () => ({ state: mockFeedback.state, setFeedback: vi.fn() }),
}))

vi.mock('@/features/collaboration/hooks/use-sharing', () => ({
  useSharing: () => ({
    state: null,
    loading: false,
    loadError: false,
    failure: null,
    dismissFailure: vi.fn(),
    saving: false,
    refresh: vi.fn(),
    setVisibility: vi.fn(async () => true),
    grant: vi.fn(async () => true),
    changeRole: vi.fn(async () => true),
    revoke: vi.fn(async () => true),
    escalate: vi.fn(async () => true),
  }),
  useShareCandidates: () => ({ candidates: [], loading: false, error: false, reload: vi.fn() }),
  useAwaitingState: vi.fn(() => ({ awaiting: null, refresh: vi.fn(), release: vi.fn() })),
  useMentionCandidates: vi.fn(() => ({ data: null, loading: false, restart: vi.fn() })),
}))

vi.mock('@/features/collaboration/hooks/use-shared-thread', () => ({
  useSharedThread: () => ({
    shared: false,
    myRole: null,
    loading: false,
    connected: false,
    turnInFlight: null,
    typists: [],
    participants: [],
    unreadAfterMessageId: null,
    lastArrival: null,
    authorOf: () => null,
    engagement: 'ask',
    engagementSuggestion: null,
    setEngagement: async () => true,
    refresh: () => {},
    clearTurnInFlight: vi.fn(),
    noteTurnActivity: vi.fn(),
  }),
}))

vi.mock('@/features/collaboration/hooks/use-spectated-turn', () => ({
  useSpectatedTurn: () => ({ turn: null, live: false }),
}))

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ isAuthenticated: true, idToken: 'test-token', authRequired: true, user: { id: 'user-1', name: 'Max Mustermann' } }),
}))

vi.mock('@/hooks/use-is-mobile', () => ({ useIsMobile: () => false }))
vi.mock('@/shared/hooks/use-connection-presence', () => ({ useConnectionPresence: () => 'connected' }))

const initialChatState = useChatStore.getState()
const question = { id: 'q1', role: 'user', content: 'Frage', messageType: 'user', timestamp: new Date('2026-10-09T08:00:00.000Z') }
const answer = { id: 'a1', role: 'assistant', content: 'Antwort', messageType: 'agent_response' }

function setConversation(messages: unknown[]): void {
  useChatStore.setState({
    currentConversation: { id: 'session-1', messages } as never,
    conversations: [],
    projectId: null,
    isStreaming: false,
    isLoading: false,
    hasHydrated: true,
    currentUserMessageId: null,
  } as never)
}

beforeEach(() => {
  mockFeedback.state = null
  useChatStore.setState(initialChatState, true)
  setConversation([])
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('thread chrome on a phone', () => {
  it.each([
    'ui/features/chat/components/AnswerActions',
    'ui/features/chat/components/AnswerFeedback',
    'ui/features/chat/components/RetryThoroughButton',
    'ui/features/runs/components/RunBlock',
    'ui/features/runs/components/run-block/run-doc-chip',
    'ui/features/runs/components/run-block/run-elapsed',
    'ui/features/runs/components/run-block/run-phase-acts',
    'ui/features/runs/components/run-block/run-round-row',
    'ui/features/runs/components/run-block/run-separator',
    'ui/features/layout/components/SessionsPanel',
    'ui/features/layout/components/sessions-panel/session-item',
    'ui/features/layout/components/sessions-panel/session-status-icon',
  ])('%s sets no text under 12px', (stem) => {
    const files = productionSources().filter((path) => path.startsWith(`${stem}.`))
    expect(files).toHaveLength(1)
    const tiny = nodesOf(parseSource(files[0]!), (node): node is ts.StringLiteralLike | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail =>
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
    )
      .map((node) => node.text)
      .filter((text) => /text-\[(?:9|10|10\.5|11)px\]/.test(text))
    expect(tiny).toEqual([])
  })

  it('the scroll-to-latest button is 44px to a finger and 36px to the eye, low in the list\'s end gap on a phone', async () => {
    setConversation([question, answer])
    const { container } = render(createElement(ChatArea, { isAuthenticated: true, onSignIn: vi.fn() }))
    const region = screen.getByRole('region')
    const spacer = container.querySelector('[aria-hidden="true"][style*="min-height"]') as HTMLElement
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const top = this === spacer ? 1500 : 0
      const bottom = this === region ? 900 : 0
      return { top, bottom, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) }
    })

    fireEvent.wheel(region)
    region.scrollTop = 0
    fireEvent.scroll(region)

    const button = container.querySelector('[data-attr="chat-scroll-to-latest"]') as HTMLElement
    expect(button).not.toBeNull()
    expect([...button.classList]).toEqual(expect.arrayContaining(['h-9', 'min-w-9', 'touch-target']))
    expect([...button.classList]).not.toContain('pointer-coarse:size-11')
    expect(container.querySelector('[data-testid="chat-scroll-to-latest-dock"]')).toHaveClass('max-sm:bottom-[calc(var(--composer-h,11rem)+0.25rem)]')
  })
})
