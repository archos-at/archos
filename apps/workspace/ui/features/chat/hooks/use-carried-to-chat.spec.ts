import { renderHook } from '@/test-utils'
import { expect, it } from 'vitest'
import { useChatStore } from '../store'
import { carryToChat } from '@/shared/carried-to-chat'
import { useCarriedToChat } from './use-carried-to-chat'

it('what was chosen on another page waits for the new chat, and is attached and asked once', () => {
  const file = new File(['x'], 'Letter.docx')
  carryToChat({ files: [file], message: 'Take our look from it.' })
  const { rerender } = renderHook(({ waiting }) => useCarriedToChat(waiting), { initialProps: { waiting: true } })
  expect(useChatStore.getState().filesToAttach).toEqual([])
  expect(useChatStore.getState().composerPrefill).toBeNull()

  rerender({ waiting: false })
  expect(useChatStore.getState().filesToAttach).toEqual([file])
  expect(useChatStore.getState().composerPrefill).toEqual({ text: 'Take our look from it.', send: true, aboutFiles: true })

  useChatStore.getState().attachFiles([])
  useChatStore.getState().consumeComposerPrefill()
  rerender({ waiting: true })
  rerender({ waiting: false })
  expect(useChatStore.getState().filesToAttach).toEqual([])
  expect(useChatStore.getState().composerPrefill).toBeNull()
})
