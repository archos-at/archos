import { render } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { WorkspaceData } from './workspace-data'

const layoutState = {
  fetchDataSources: vi.fn(),
  availableDataSources: null as Array<{ id: string }> | null,
  setEnabledDataSources: vi.fn(),
}

const chatState = {
  currentConversation: null as { id: string; enabledDataSourceIds?: string[] } | null,
  loadServerConversations: vi.fn(),
}

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: (selector: (state: typeof layoutState) => unknown) => selector(layoutState),
}))

vi.mock('@/features/chat/store', () => ({
  useChatStore: Object.assign((selector: (state: typeof chatState) => unknown) => selector(chatState), {
    getState: () => chatState,
  }),
}))

vi.mock('@/features/chat/hooks/use-unsaved-chats', () => ({ useUnsavedChats: vi.fn() }))
vi.mock('@/features/documents/pages/hooks/use-unsent-pages', () => ({ useUnsentPages: vi.fn() }))

describe('WorkspaceData', () => {
  afterEach(() => {
    vi.clearAllMocks()
    layoutState.availableDataSources = null
    chatState.currentConversation = null
  })

  test('loads the sources and the chats once', () => {
    const { rerender } = render(<WorkspaceData />)
    rerender(<WorkspaceData />)

    expect(layoutState.fetchDataSources).toHaveBeenCalledOnce()
    expect(chatState.loadServerConversations).toHaveBeenCalledOnce()
  })

  describe('the sources of the open chat, once the source list is there', () => {
    test.each([
      ['its own selection', ['ris'], ['ris']],
      ['every source, when it saved an empty one', [], ['ris', 'web_search']],
    ])('are %s', (_which, saved, asked) => {
      layoutState.availableDataSources = [{ id: 'ris' }, { id: 'web_search' }]
      chatState.currentConversation = { id: 's_open', enabledDataSourceIds: saved }

      render(<WorkspaceData />)

      expect(layoutState.setEnabledDataSources).toHaveBeenCalledWith(asked)
    })
  })
})
