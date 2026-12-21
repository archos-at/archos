import { render, screen } from '@/test-utils'
import { chatCopy } from '@/i18n/namespaces/chat'
import { vi, describe, test, expect } from 'vitest'
import { AgentResponse } from './AgentResponse'
import { asStoreState, type DeepPartial, type StoreSelector } from '@/test-utils/store-fixtures'
import type { ChatStoreWithHydration } from '../store'

vi.mock('../store', () => ({
  useChatStore: vi.fn((selector?: StoreSelector<ChatStoreWithHydration>) => {
    const state: DeepPartial<ChatStoreWithHydration> = {
      currentConversation: null,
      patchConversationMessage: vi.fn(),
    }
    return selector ? selector(asStoreState<ChatStoreWithHydration>(state)) : state
  }),
}))

vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ accessToken: null }) }))
vi.mock('@/adapters/api/skills-client', () => ({
  listInvocableSkills: vi.fn().mockResolvedValue([]),
}))
vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

const gap = chatCopy.messages.en.answerSources.gapLabel

describe.each(['default', 'inline'] as const)('the %s answer variant', (variant) => {
  test('an answer from the project file listing carries neither the warning nor the gap badge', () => {
    render(
      <AgentResponse
        content="The project contains 7 files, all at the top level."
        variant={variant}
        routingDecision="shallow"
        restsOnRecords
      />
    )

    expect(screen.queryByTestId('lookup-found-nothing')).not.toBeInTheDocument()
    expect(screen.queryByText(gap)).not.toBeInTheDocument()
  })

  test('an answer whose passage search found nothing carries both', () => {
    render(
      <AgentResponse
        content="Der HWB liegt bei 25 kWh/m²a."
        variant={variant}
        routingDecision="shallow"
        lookupFoundNothing
      />
    )

    expect(screen.getByTestId('lookup-found-nothing')).toBeInTheDocument()
    expect(screen.getByText(gap)).toBeInTheDocument()
  })
})
