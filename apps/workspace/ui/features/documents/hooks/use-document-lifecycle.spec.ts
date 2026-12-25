import { createElement, type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { I18nProvider } from '@/i18n'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { DocumentLifecycleError, type DocumentLifecycleClient } from '@/lib/documents/lifecycle-client'
import type { DocumentVersionView } from '@/lib/documents/lifecycle-types'
import { pageOpened } from '../pages/lib/open-pages'
import { useDocumentLifecycle, type DocumentLifecycleSummary } from './use-document-lifecycle'

const German = ({ children }: { children: ReactNode }) => {
  const inGerman = { initialLocale: 'de', children } as const
  return createElement(I18nProvider, inGerman)
}
const listing = (state: DocumentVersionView['state']) => ({ lifecycle: 'active', versions: [{ id: 'v1', versionNumber: 1, state, contentHash: 'h1' }] })

async function open(state: DocumentVersionView['state'], refused = false, details?: unknown, onChanged?: (summary: DocumentLifecycleSummary) => void) {
  const done: string[] = []
  const step = (name: string) =>
    vi.fn(async () => {
      done.push(name)
      if (refused) throw new DocumentLifecycleError(409, 'CONFLICT', 'refused', details)
    })
  const listVersions = vi.fn(async () => listing(state))
  const client = { listVersions, submit: step('submit'), withdraw: step('withdraw'), restore: step('restore') } as unknown as DocumentLifecycleClient
  const closed = pageOpened('page-1', { flush: async () => void done.push('saved'), refresh: async () => void done.push('refreshed') })
  const { result, unmount } = renderHook(() => useDocumentLifecycle({ documentId: 'page-1', client, onChanged }), { wrapper: German })
  await waitFor(() => expect(result.current.listing).not.toBeNull())
  return {
    done,
    result,
    listVersions,
    act: (gesture: 'submit' | 'withdraw') => act(() => result.current.act(gesture)),
    restore: () => act(() => result.current.restore('v0')),
    close: () => {
      unmount()
      closed()
    },
  }
}

describe('a page that is open while it is handed in', () => {
  it('saves what was typed first, and looks at once whether it may still be written on', async () => {
    const { done, act: does, close } = await open('draft')
    await does('submit')
    expect(done).toEqual(['saved', 'submit', 'refreshed'])
    close()
  })

  it('looks again when it is taken back', async () => {
    const { done, act: does, close } = await open('in_review')
    await does('withdraw')
    expect(done).toEqual(['withdraw', 'refreshed'])
    close()
  })

  it('is left alone when handing it in was refused', async () => {
    const { done, act: does, close } = await open('draft', true)
    await does('submit')
    expect(done).toEqual(['saved', 'submit'])
    close()
  })
})

describe('a page that is open while an older version is brought back', () => {
  it('saves what was typed first, so that it stays in the history, and then shows the older text', async () => {
    const { done, restore, close } = await open('draft')
    await restore()
    expect(done).toEqual(['saved', 'restore', 'refreshed'])
    close()
  })

  it('says that a review is running when that is why it was refused', async () => {
    const said = vi.spyOn(toast, 'error')
    const { restore, close } = await open('in_review', true, { reason: 'in-review', next: 'withdraw' })
    await restore()
    expect(said.mock.calls).toEqual([[translatorFor(filesCopy, 'de')('lifecycle.errors.inReview')]])
    close()
  })
})

describe('a step that worked, whose new history could not be read', () => {
  const unread = () => translatorFor(filesCopy, 'de')('lifecycle.errors.loadFailed')

  it('stands as done, here and in the list, and only the history is said to be missing', async () => {
    const said = vi.spyOn(toast, 'error').mockClear()
    const onChanged = vi.fn()
    const { result, listVersions, act: does, close } = await open('draft', false, undefined, onChanged)
    listVersions.mockRejectedValueOnce(new Error('offline'))
    await does('submit')
    expect(result.current.listing?.versions[0]?.state).toBe('in_review')
    expect(result.current.pending).toBeNull()
    expect(onChanged).toHaveBeenCalledWith({ documentId: 'page-1', state: 'in_review', versionCount: 1, lifecycle: 'active' })
    expect(said.mock.calls).toEqual([[unread()]])
    close()
  })

  it('does not say that bringing a version back failed', async () => {
    const said = vi.spyOn(toast, 'error').mockClear()
    const { listVersions, restore, close } = await open('draft')
    listVersions.mockRejectedValueOnce(new Error('offline'))
    await restore()
    expect(said.mock.calls).toEqual([[unread()]])
    close()
  })
})
