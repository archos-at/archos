import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import type { ChatMessage } from '@/features/chat/types'
import { useHandback } from './use-handback'

const asked = (id: string, authorUserId: string, users: string[]): ChatMessage =>
  ({ id, role: 'user', content: id, timestamp: new Date(0), authorUserId, addressees: { agent: false, users } }) as ChatMessage

const thread = [asked('m1', 'me', ['anna']), asked('m2', 'anna', [])]

const offer = () =>
  renderHook(() =>
    useHandback({
      shared: true,
      authorOf: () => null,
      currentUserId: 'me',
      threadAwaitsHuman: false,
      displayableMessages: thread,
      tCollaboration: ((key: string) => key) as never,
    })
  ).result

beforeEach(() => {
  useChatStore.setState({ currentConversation: { id: 'chat-1', messages: thread } as never, composerDrafts: {}, composerPrefill: null })
})

test('the offer goes once its text can stand in the empty field', () => {
  const hook = offer()
  expect(hook.current.showHandback).toBe(true)
  act(() => hook.current.handleHandback())
  expect(useChatStore.getState().composerPrefill?.text).toContain('mentions.handback.prefill')
  expect(hook.current.showHandback).toBe(false)
})

test('the offer stays when a draft keeps its text out of the field', () => {
  useChatStore.setState({ composerDrafts: { 'chat-1': 'half a sentence' } })
  const hook = offer()
  act(() => hook.current.handleHandback())
  expect(hook.current.showHandback).toBe(true)
})
