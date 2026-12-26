import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import type { DocumentActions } from './document-actions'

const api = vi.hoisted(() => ({ getQuarantineReviewAccess: vi.fn(), releaseQuarantinedDocument: vi.fn() }))
vi.mock('@/adapters/api/upload-screening-client', async (original) => ({ ...(await original<object>()), ...api }))

import { HeldReview } from './held-review'

const INTRO = 'Nobody has checked this e-mail.'

function mount() {
  const onReleased = vi.fn()
  render(
    <HeldReview
      documentId="d1"
      scope="project"
      actions={{ name: 'Anfrage.eml', isDeleting: false } as DocumentActions}
      onReleased={onReleased}
      intro={INTRO}
    />
  )
  return onReleased
}

describe('HeldReview for a filed e-mail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lets a project lead release it, and is gone once released', async () => {
    api.getQuarantineReviewAccess.mockResolvedValue({ canReview: true, canAskForReview: false })
    api.releaseQuarantinedDocument.mockResolvedValue({ id: 'd1', status: 'stored' })
    const onReleased = mount()
    expect(await screen.findByText(INTRO)).toBeInTheDocument()

    await userEvent.click(screen.getByTestId('preview-held-release'))
    expect(await screen.findByText(/does not read it/)).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('preview-held-release-confirm'))

    await waitFor(() => expect(onReleased).toHaveBeenCalledWith('stored'))
    expect(screen.queryByText(INTRO)).toBeNull()
  })

  it('lets its uploader ask for the release', async () => {
    api.getQuarantineReviewAccess.mockResolvedValue({ canReview: false, canAskForReview: true })
    mount()
    expect(await screen.findByTestId('preview-held-request-review')).toBeInTheDocument()
    expect(screen.getByText(INTRO)).toBeInTheDocument()
  })

  it('says nothing about an e-mail that is already released', async () => {
    api.getQuarantineReviewAccess.mockResolvedValue({ canReview: false, canAskForReview: false })
    mount()
    await waitFor(() => expect(api.getQuarantineReviewAccess).toHaveBeenCalled())
    expect(screen.queryByText(INTRO)).toBeNull()
  })
})
