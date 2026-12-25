import { beforeEach, describe, expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { useDocumentsStore } from '@/features/documents/store'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { MessageFiles } from './MessageFiles'

const tracked = {
  id: 'local-1',
  serverFileId: 'doc-1',
  fileName: 'Grundriss_EG.pdf',
  fileSize: 3,
  status: 'success' as const,
  progress: 100,
  collectionName: 's_chat',
}

describe('MessageFiles', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useFilePreviewStore.getState().close()
    useDocumentsStore.setState({ trackedFiles: [tracked] })
  })

  test('opens the file the message arrived with', async () => {
    render(<MessageFiles files={[{ id: 'local-0', fileName: 'Grundriss_EG.pdf' }]} conversationId="s_chat" />)
    await userEvent.click(screen.getByRole('button', { name: /Grundriss_EG\.pdf/ }))
    expect(useFilePreviewStore.getState().file?.id).toBe('doc-1')
  })

  test('still names a file the chat no longer holds, and offers nothing to open', () => {
    render(<MessageFiles files={[{ id: 'gone', fileName: 'Schnitt.pdf' }]} conversationId="s_chat" />)
    expect(screen.getByTestId('message-files')).toHaveTextContent('Schnitt.pdf')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
