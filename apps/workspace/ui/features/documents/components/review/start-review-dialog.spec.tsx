import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { render, screen } from '@/test-utils'
import { server } from '@/mocks/server'
import { StartReviewDialog } from './start-review-dialog'

const round = { review: null, start: vi.fn(), change: vi.fn(), close: vi.fn() }

const dialog = (me: { userId: string; name: string }) => (
  <StartReviewDialog open onOpenChange={vi.fn()} documentId="doc_1" subtitle="Ground floor" round={round} me={me} />
)

describe('the dialog that starts a round', () => {
  it('keeps what was typed when the page behind it renders again', async () => {
    server.use(http.get('/api/documents/:id/assignees', () => HttpResponse.json({ assignees: [] })))
    const view = render(dialog({ userId: 'user_me', name: 'Miriam Hofer' }))
    const note = await screen.findByTestId('start-review-note')
    await userEvent.type(note, 'Doors first.')

    view.rerender(dialog({ userId: 'user_me', name: 'Miriam Hofer' }))

    expect(note).toHaveValue('Doors first.')
  })
})
