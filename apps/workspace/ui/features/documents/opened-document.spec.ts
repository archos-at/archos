import { renderHook } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { mockFile } from './components/document-view/document-view.fixtures'
import { useOpenedDocument } from './opened-document'
import { useFilePreviewStore } from './stores/file-preview-store'

const markdown = { ...mockFile, filename: 'Protokoll.md', contentType: 'text/markdown', authoredBy: 'user' as const }

afterEach(() => useFilePreviewStore.setState({ file: null, context: {} }))

it.each([
  ['a page', markdown, true],
  ['what the agent filed', { ...markdown, authoredBy: 'agent' as const }, false],
  ['a mail', { ...markdown, mailThread: { entryCount: 1, lastEntryAt: null } }, false],
])('knows %s for what it is', (_what, file, isPage) => {
  useFilePreviewStore.setState({ file, hidden: false, context: { projectId: 'proj-1' } })
  expect(renderHook(() => useOpenedDocument()).result.current?.isPage).toBe(isPage)
})
