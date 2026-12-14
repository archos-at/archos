import { afterEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'

import { FeedbackDigest } from './feedback-digest'

const digest = (overrides: Record<string, unknown> = {}) => ({
  digest: {
    headline: 'Most answers landed this month.',
    strengths: ['Energy questions are answered well.'],
    concerns: ['Escape-route answers are cited wrongly.'],
    recommendation: 'Review the fire-safety citations.',
    generatedAt: new Date().toISOString(),
    windowDays: 30,
    votes: 147,
    ...overrides,
  },
  error: null,
})

const stubFetch = (body: unknown, ok = true): void => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 }))
  )
}

const lastUrl = (): string => String(vi.mocked(globalThis.fetch).mock.calls.at(-1)?.[0] ?? '')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FeedbackDigest', () => {
  it('says how it was written, when, and on what', async () => {
    stubFetch(digest())
    render(<FeedbackDigest search="days=30" />)

    expect(await screen.findByTestId('feedback-digest-age')).toHaveTextContent(/Written by AI/)
    expect(screen.getByText(/147 voluntary ratings over 30 days/)).toBeInTheDocument()
    expect(screen.getByText(/describes the people who rated/)).toBeInTheDocument()
  })

  it('re-asks the server when refreshed, bypassing the cached text', async () => {
    stubFetch(digest())
    const user = userEvent.setup()
    render(<FeedbackDigest search="days=30" />)

    await screen.findByTestId('feedback-digest')
    expect(lastUrl()).not.toContain('refresh=1')

    await user.click(screen.getByRole('button', { name: 'Write a new summary' }))
    await waitFor(() => expect(lastUrl()).toContain('refresh=1'))
  })

  it('ignores a stale response that a newer request has already replaced', async () => {
    const answer: Array<(body: unknown) => void> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer.push((body) => resolve(new Response(JSON.stringify(body), { status: 200 })))
          })
      )
    )

    const { rerender } = render(<FeedbackDigest search="days=30" />)
    await waitFor(() => expect(answer).toHaveLength(1))

    rerender(<FeedbackDigest search="days=7" />)
    await waitFor(() => expect(answer).toHaveLength(2))

    answer[1](digest({ headline: 'The last seven days went well.' }))
    expect(await screen.findByText('The last seven days went well.')).toBeInTheDocument()

    answer[0](digest({ headline: 'The last thirty days went well.' }))
    await waitFor(() =>
      expect(screen.getByText('The last seven days went well.')).toBeInTheDocument()
    )
    expect(screen.queryByText('The last thirty days went well.')).not.toBeInTheDocument()
  })
})

describe('FeedbackDigest — when there are no sentences', () => {
  it('says a young window is young, not broken', async () => {
    stubFetch({ digest: null, error: 'too_few_votes' })
    render(<FeedbackDigest search="days=30" />)

    const empty = await screen.findByTestId('feedback-digest-empty')
    expect(empty).toHaveTextContent(/Too few ratings/)
  })

  it('distinguishes an empty window from a thin one', async () => {
    stubFetch({ digest: null, error: 'no_feedback' })
    render(<FeedbackDigest search="days=30" />)

    expect(await screen.findByTestId('feedback-digest-empty')).toHaveTextContent(
      /nothing to summarise yet/
    )
  })
})
