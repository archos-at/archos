import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'

const api = vi.hoisted(() => ({ getQuarantineReviewAccess: vi.fn(), requestQuarantineRelease: vi.fn() }))
vi.mock('@/adapters/api/upload-screening-client', async (original) => ({ ...(await original<object>()), ...api }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))

import { HeldUploadDecision } from './held-upload-decision'

const mount = () =>
  render(<HeldUploadDecision documentId="d1" name="Plan.pdf" askTestId="ask" allowTestId="allow" />)

describe('HeldUploadDecision', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps room for its buttons while it asks who may decide, and gives it up to them', async () => {
    api.getQuarantineReviewAccess.mockResolvedValue({ canReview: true, canAskForReview: false })
    mount()
    expect(screen.getByTestId('allow-loading')).toBeInTheDocument()

    expect(await screen.findByTestId('allow')).toBeInTheDocument()
    expect(screen.queryByTestId('allow-loading')).not.toBeInTheDocument()
  })

  it('leaves no empty line behind for somebody who can neither decide nor ask', async () => {
    api.getQuarantineReviewAccess.mockResolvedValue({ canReview: false, canAskForReview: false })
    const { container } = mount()

    await waitFor(() => expect(screen.queryByTestId('allow-loading')).not.toBeInTheDocument())
    expect(container.querySelector('button')).toBeNull()
  })

  it('lands the requested label once the request is sent', async () => {
    api.getQuarantineReviewAccess.mockResolvedValue({ canReview: false, canAskForReview: true })
    api.requestQuarantineRelease.mockResolvedValue({ notified: 1 })
    mount()

    const ask = await screen.findByTestId('ask')
    ask.click()
    await waitFor(() => expect(ask.querySelector('.animate-text-lands')).not.toBeNull())
  })
})
