import { renderHook } from '@/test-utils'
import { expect, it } from 'vitest'
import { useChatStore } from '../store'
import { carryFilesToChat } from '@/shared/carried-files'
import { useCarriedFiles } from './use-carried-files'

it('files picked on another page wait for the new chat, and are attached once', () => {
  const file = new File(['x'], 'Letter.docx')
  carryFilesToChat([file])
  const { rerender } = renderHook(({ waiting }) => useCarriedFiles(waiting), { initialProps: { waiting: true } })
  expect(useChatStore.getState().filesToAttach).toEqual([])

  rerender({ waiting: false })
  expect(useChatStore.getState().filesToAttach).toEqual([file])

  useChatStore.getState().attachFiles([])
  rerender({ waiting: true })
  rerender({ waiting: false })
  expect(useChatStore.getState().filesToAttach).toEqual([])
})
