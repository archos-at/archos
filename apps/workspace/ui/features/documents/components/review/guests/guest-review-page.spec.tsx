import { describe, expect, it } from 'vitest'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { render, screen } from '@/test-utils'
import { server } from '@/mocks/server'
import { GuestReviewPage } from './guest-review-page'

describe('the page behind a guest link', () => {
  it('does not call a link dead because the server failed, and tries again', async () => {
    let answers = 0
    server.use(http.get('/api/guest/session', () => new HttpResponse(null, { status: answers++ === 0 ? 500 : 404 })))
    render(<GuestReviewPage refused={false} />)

    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await screen.findByTestId('guest-link-closed')).toBeInTheDocument()
  })
})
