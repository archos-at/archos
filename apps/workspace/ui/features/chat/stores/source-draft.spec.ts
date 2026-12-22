import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/features/documents/discard-session-resources', () => ({ discardSessionDocumentsResources: vi.fn() }))

import { useLayoutStore } from '@/features/layout/store'
import { useChatStore } from '../store'
import type { Conversation } from '../types'

const ALL = ['ris', 'web_search']
const picked = (): string[] => useLayoutStore.getState().enabledDataSourceIds
const pick = (ids: string[]): void => {
  useLayoutStore.getState().setEnabledDataSources(ids)
  useChatStore.getState().saveDataSourcesToConversation(ids)
}

const restricted: Conversation = {
  id: 's_restricted',
  userId: 'u1',
  title: 'Nur RIS',
  messages: [],
  enabledDataSourceIds: ['ris'],
  createdAt: new Date(0),
  updatedAt: new Date(0),
}

beforeEach(() => {
  useLayoutStore.setState({ availableDataSources: ALL.map((id) => ({ id, name: id })) })
  useChatStore.setState({ currentUserId: 'u1', projectId: null, currentConversation: null, conversations: [] })
  useChatStore.getState().startNewSessionDraft()
})

describe('the sources picked in a chat not sent yet are a draft', () => {
  it('picking them creates no conversation, and the chat the first words create keeps them', () => {
    pick(['ris'])
    expect(useChatStore.getState().conversations).toEqual([])

    useChatStore.getState().ensureSession()

    expect(useChatStore.getState().currentConversation?.enabledDataSourceIds).toEqual(['ris'])
    expect(picked()).toEqual(['ris'])
  })

  it('pressing New chat again starts from every source', () => {
    pick(['ris'])
    useChatStore.getState().startNewSessionDraft()
    expect(picked()).toEqual(ALL)
  })

  it('however an open chat goes away, its sources do not pass to the next one', () => {
    useChatStore.setState({ conversations: [restricted] })
    useChatStore.getState().selectConversation('s_restricted')
    expect(picked()).toEqual(['ris'])

    useChatStore.setState({ currentConversation: null })

    expect(picked()).toEqual(ALL)
  })
})
