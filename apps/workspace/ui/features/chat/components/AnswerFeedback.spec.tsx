import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { capturePosthog } from '@/lib/analytics/posthog'
import { AnswerFeedbackReasons, AnswerFeedbackThumbs } from './AnswerFeedback'
import { __clearAnswerFeedbackCache, useAnswerFeedback } from '../hooks/use-answer-feedback'

vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { error: toastError } }))

function AnswerFeedback({ messageId, conversationId, pending }: { messageId: string; conversationId?: string; pending?: boolean }) {
  const { state, setFeedback } = useAnswerFeedback(messageId, conversationId, 'proj_1')
  return (
    <>
      <AnswerFeedbackThumbs messageId={messageId} state={state} setFeedback={setFeedback} pending={pending} />
      {state?.verdict === 'down' && (
        <AnswerFeedbackReasons messageId={messageId} state={state} setFeedback={setFeedback} />
      )}
    </>
  )
}

const okJson = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response

const mockFetch = vi.fn()

beforeEach(() => {
  vi.mocked(capturePosthog).mockClear()
  __clearAnswerFeedbackCache()
  mockFetch.mockReset()
  mockFetch.mockResolvedValue(okJson({ feedback: [] }))
  vi.stubGlobal('fetch', mockFetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const postCalls = () =>
  mockFetch.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
const deleteCalls = () =>
  mockFetch.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')

const upThumb = () => screen.getByRole('button', { name: 'Mark this answer as helpful' })
const downThumb = () => screen.getByRole('button', { name: 'Mark this answer as not helpful' })

describe('AnswerFeedback', () => {
  describe('resting state', () => {
    test('keeps a live region mounted so the confirmation is announced, not swapped in', () => {
      render(<AnswerFeedback messageId="msg_1" />)

      expect(screen.getByRole('status')).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent('')
    })
  })

  describe('while the answer is still arriving', () => {
    test('holds its place but cannot be seen, reached or pressed', () => {
      const { container } = render(<AnswerFeedback messageId="msg_1" pending />)
      const row = container.querySelector('.min-h-6') as HTMLElement
      expect(row).toHaveAttribute('inert')
      expect(row).toHaveAttribute('aria-hidden', 'true')
      expect(row.className).toContain('opacity-0')
    })
  })

  describe('up-vote path', () => {
    test('persists the vote and confirms it — with no form left open', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(upThumb())

      expect(upThumb()).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('status')).toHaveTextContent('Rating saved.')
      expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument()
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

      await waitFor(() => expect(postCalls()).toHaveLength(1))
      const [url, init] = postCalls()[0] as [string, RequestInit]
      expect(url).toBe('/api/feedback/answers')
      expect(JSON.parse(init.body as string)).toEqual({
        messageId: 'msg_1',
        verdict: 'up',
        reason: null,
        comment: null,
        expectedAnswer: null,
        conversationId: 'conv_1',
        projectId: 'proj_1',
      })
    })

    test('clicking the active thumb again retracts the vote (DELETE)', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" />)

      await user.click(upThumb())
      await user.click(upThumb())

      expect(upThumb()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByRole('status')).toHaveTextContent('')
      await waitFor(() => expect(deleteCalls()).toHaveLength(1))
      expect((deleteCalls()[0] as [string, RequestInit])[0]).toBe(
        '/api/feedback/answers?messageId=msg_1',
      )
    })

    test('a slow answer to a retracted vote does not bring the vote back', async () => {
      const user = userEvent.setup()
      const answers: (() => void)[] = []
      mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
        init?.method === 'POST' || init?.method === 'DELETE'
          ? new Promise<Response>((resolve) => answers.push(() => resolve(okJson({}))))
          : Promise.resolve(okJson({ feedback: [] })),
      )
      render(
        <StrictMode>
          <AnswerFeedback messageId="msg_1" conversationId="conv_1" />
        </StrictMode>,
      )

      await user.click(downThumb())
      await user.click(downThumb())
      expect(postCalls()).toHaveLength(1)
      expect(deleteCalls()).toHaveLength(0)

      await act(async () => answers[0]?.())
      expect(downThumb()).toHaveAttribute('aria-pressed', 'false')
      await waitFor(() => expect(deleteCalls()).toHaveLength(1))
      await act(async () => answers[1]?.())
      expect(downThumb()).toHaveAttribute('aria-pressed', 'false')
    })

    test('votes that load after a press do not undo it', async () => {
      const user = userEvent.setup()
      let loaded = (_votes: Response): void => {}
      mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
        init?.method
          ? Promise.resolve(okJson({}))
          : new Promise<Response>((resolve) => {
              loaded = resolve
            }),
      )
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(upThumb())
      await act(async () => loaded(okJson({ feedback: [{ messageId: 'msg_1', verdict: 'down', reason: null }] })))

      expect(upThumb()).toHaveAttribute('aria-pressed', 'true')
      expect(downThumb()).toHaveAttribute('aria-pressed', 'false')
    })

    test('the two thumbs are an exclusive choice, structurally', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" />)

      await user.click(upThumb())
      await user.click(downThumb())

      expect(upThumb()).toHaveAttribute('aria-pressed', 'false')
      expect(downThumb()).toHaveAttribute('aria-pressed', 'true')
    })
  })

  describe('down-vote path', () => {
    test('discloses the reasons and the note together, each optional', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())

      expect(screen.getByRole('status')).toHaveTextContent('Rating saved.')
      await waitFor(() => expect(postCalls()).toHaveLength(1))
      expect(JSON.parse((postCalls()[0] as [string, RequestInit])[1].body as string)).toMatchObject({
        verdict: 'down',
        reason: null,
      })

      const group = screen.getByRole('radiogroup')
      expect(group).toHaveAccessibleName('What was the problem?')
      for (const label of ['Inaccurate', 'Too slow', 'Wrong source', 'Other']) {
        expect(screen.getByRole('radio', { name: label })).toBeInTheDocument()
      }
      expect(screen.getByLabelText('Anything else?')).toBeInTheDocument()

      await user.click(screen.getByRole('radio', { name: 'Wrong source' }))

      expect(screen.getByRole('radio', { name: 'Wrong source' })).toHaveAttribute('aria-checked', 'true')
      await waitFor(() => expect(postCalls()).toHaveLength(2))
      expect(JSON.parse((postCalls()[1] as [string, RequestInit])[1].body as string)).toMatchObject({
        verdict: 'down',
        reason: 'wrong_source',
        comment: null,
      })

      expect(screen.getByLabelText('Anything else?')).toBeInTheDocument()
    })

    test('a note without a reason is sent with its reason left empty', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())
      await user.type(screen.getByLabelText('Anything else?'), 'Brüstungshöhe nicht gefunden.')
      await user.click(screen.getByRole('button', { name: 'Send note' }))

      await waitFor(() => expect(postCalls()).toHaveLength(2))
      expect(JSON.parse((postCalls()[1] as [string, RequestInit])[1].body as string)).toMatchObject({
        verdict: 'down',
        reason: null,
        comment: 'Brüstungshöhe nicht gefunden.',
      })
    })

    test('the expected-answer field alone enables the submit and is sent with the note', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())
      const submit = screen.getByRole('button', { name: 'Send note' })
      expect(submit).toBeDisabled()

      await user.type(
        screen.getByLabelText('What should a good answer have contained?'),
        'Parapet height 1.00 m per OIB-RL 4',
      )
      expect(submit).toBeEnabled()
      await user.click(submit)

      await waitFor(() => expect(postCalls()).toHaveLength(2))
      expect(JSON.parse((postCalls()[1] as [string, RequestInit])[1].body as string)).toMatchObject({
        verdict: 'down',
        reason: null,
        comment: null,
        expectedAnswer: 'Parapet height 1.00 m per OIB-RL 4',
      })
    })

    test('choosing a reason keeps an already-saved expected answer', async () => {
      const user = userEvent.setup()
      mockFetch.mockResolvedValue(
        okJson({
          feedback: [
            { messageId: 'msg_1', verdict: 'down', reason: null, comment: null, expectedAnswer: 'Brüstung 1,00 m' },
          ],
        }),
      )
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await waitFor(() => expect(downThumb()).toHaveAttribute('aria-pressed', 'true'))
      await user.click(screen.getByRole('radio', { name: 'Inaccurate' }))

      await waitFor(() => expect(postCalls()).toHaveLength(1))
      expect(JSON.parse((postCalls()[0] as [string, RequestInit])[1].body as string)).toMatchObject({
        reason: 'inaccurate',
        expectedAnswer: 'Brüstung 1,00 m',
      })
    })

    test('the submit is unambiguously disabled until the note has content', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())
      await user.click(screen.getByRole('radio', { name: 'Inaccurate' }))

      const submit = screen.getByRole('button', { name: 'Send note' })
      expect(submit).toBeDisabled()

      await user.type(screen.getByLabelText('Anything else?'), '   ')
      expect(submit).toBeDisabled()

      await user.type(screen.getByLabelText('Anything else?'), 'Missed OIB RL 4.')
      expect(submit).toBeEnabled()
    })

    test('sends the note, then closes the second act', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())
      await user.click(screen.getByRole('radio', { name: 'Inaccurate' }))
      await user.type(screen.getByPlaceholderText('Optional — tell us what went wrong'), 'Missed OIB RL 4.')
      await user.click(screen.getByRole('button', { name: 'Send note' }))

      await waitFor(() => expect(postCalls().length).toBeGreaterThanOrEqual(3))
      const lastBody = JSON.parse(
        (postCalls()[postCalls().length - 1] as [string, RequestInit])[1].body as string,
      )
      expect(lastBody).toMatchObject({
        verdict: 'down',
        reason: 'inaccurate',
        comment: 'Missed OIB RL 4.',
      })

      await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
      expect(screen.getByRole('radio', { name: 'Inaccurate' })).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByRole('status')).toHaveTextContent('Rating saved.')
      expect(screen.getByRole('status')).toHaveFocus()
    })

    test('retracting the down-vote takes the whole second act with it', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())
      expect(screen.getByRole('radiogroup')).toBeInTheDocument()

      await user.click(downThumb())

      await waitFor(() => expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument())
      expect(screen.getByRole('status')).toHaveTextContent('')
    })
  })

  describe('PostHog', () => {
    test('holds a down-vote for its reason and sends it once, then says a note followed, never its words', async () => {
      const user = userEvent.setup()
      mockFetch.mockImplementation(async (_url: string, init?: RequestInit) =>
        init?.method === 'POST' ? okJson({ traceId: 'trace_1' }) : okJson({ feedback: [] }),
      )
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(downThumb())
      await waitFor(() => expect(postCalls()).toHaveLength(1))
      expect(capturePosthog).not.toHaveBeenCalled()

      await user.click(screen.getByRole('radio', { name: 'Wrong source' }))
      await waitFor(() =>
        expect(capturePosthog).toHaveBeenCalledWith('answer_feedback_submitted', {
          verdict: 'down',
          reason: 'wrong_source',
          has_comment: false,
          comment_length: 0,
          message_id: 'msg_1',
          conversation_id: 'conv_1',
          trace_id: 'trace_1',
          langfuse_trace_id: 'trace_1',
        }),
      )

      await user.type(screen.getByLabelText('Anything else?'), 'Brüstungshöhe nicht gefunden.')
      await user.click(screen.getByRole('button', { name: 'Send note' }))
      await waitFor(() => expect(postCalls()).toHaveLength(3))
      await waitFor(() => expect(capturePosthog).toHaveBeenCalledTimes(2))
      expect(capturePosthog).toHaveBeenLastCalledWith(
        'answer_feedback_note_added',
        expect.objectContaining({ verdict: 'down', reason: 'wrong_source', has_comment: true, comment_length: 29 }),
      )
      expect(vi.mocked(capturePosthog).mock.calls.filter(([event]) => event === 'answer_feedback_submitted')).toHaveLength(1)
      expect(JSON.stringify(vi.mocked(capturePosthog).mock.calls)).not.toContain('Brüstungshöhe')
    })

    test('sends a down-vote without a reason when the voter leaves the page', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)
      await user.click(downThumb())
      await waitFor(() => expect(postCalls()).toHaveLength(1))
      expect(capturePosthog).not.toHaveBeenCalled()

      window.dispatchEvent(new Event('pagehide'))
      expect(capturePosthog).toHaveBeenCalledWith(
        'answer_feedback_submitted',
        expect.objectContaining({ verdict: 'down', reason: null }),
      )
    })

    test('records nothing for a retraction', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)
      await user.click(upThumb())
      await waitFor(() => expect(capturePosthog).toHaveBeenCalledTimes(1))

      vi.mocked(capturePosthog).mockClear()
      await user.click(upThumb())
      await waitFor(() => expect(deleteCalls()).toHaveLength(1))
      expect(capturePosthog).not.toHaveBeenCalled()
    })
  })

  describe('persistence', () => {
    test('reverts the optimistic vote when the server rejects it', async () => {
      const user = userEvent.setup()
      mockFetch.mockImplementation(async (_url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? ({ ok: false, status: 500, json: async () => ({}) } as unknown as Response)
          : okJson({ feedback: [] }),
      )
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await user.click(upThumb())

      await waitFor(() => expect(upThumb()).toHaveAttribute('aria-pressed', 'false'))
      expect(screen.getByRole('status')).toHaveTextContent('')
      expect(capturePosthog).not.toHaveBeenCalled()
    })

    test('shows no vote when two quick presses both fail', async () => {
      const user = userEvent.setup()
      const answers: ((response: Response) => void)[] = []
      mockFetch.mockImplementation(async (_url: string, init?: RequestInit) =>
        init?.method === 'POST' ? new Promise<Response>((resolve) => answers.push(resolve)) : okJson({ feedback: [] }),
      )
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)
      const rejected = { ok: false, status: 500, json: async () => ({}) } as unknown as Response

      await user.click(upThumb())
      await user.click(downThumb())
      await waitFor(() => expect(answers).toHaveLength(1))
      answers[0]!(rejected)
      await waitFor(() => expect(answers).toHaveLength(2))
      answers[1]!(rejected)

      await waitFor(() => expect(downThumb()).toHaveAttribute('aria-pressed', 'false'))
      expect(upThumb()).toHaveAttribute('aria-pressed', 'false')
    })

    test('keeps the written note, and says so, when the server rejects it', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)
      await user.click(downThumb())
      await waitFor(() => expect(postCalls()).toHaveLength(1))

      mockFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) } as unknown as Response)
      await user.type(screen.getByLabelText('Anything else?'), 'Brüstungshöhe nicht gefunden.')
      await user.type(screen.getByLabelText('What should a good answer have contained?'), '1,00 m')
      await user.click(screen.getByRole('button', { name: 'Send note' }))

      await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
      expect(await screen.findByLabelText('Anything else?')).toHaveValue('Brüstungshöhe nicht gefunden.')
      expect(screen.getByLabelText('What should a good answer have contained?')).toHaveValue('1,00 m')
    })

    test('keeps the written note open when a reason is pressed while it is being sent and the server rejects both', async () => {
      const user = userEvent.setup()
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)
      await user.click(downThumb())
      await waitFor(() => expect(postCalls()).toHaveLength(1))

      let reject = (): void => undefined
      const refused = { ok: false, status: 500, json: async () => ({}) } as unknown as Response
      mockFetch.mockImplementationOnce(() => new Promise<Response>((resolve) => { reject = () => resolve(refused) }))
      mockFetch.mockResolvedValue(refused)
      await user.type(screen.getByLabelText('Anything else?'), 'Brüstungshöhe nicht gefunden.')
      await user.click(screen.getByRole('button', { name: 'Send note' }))
      await user.click(screen.getAllByRole('radio')[0]!)
      reject()

      await waitFor(() => expect(postCalls()).toHaveLength(3))
      await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
      expect(await screen.findByLabelText('Anything else?')).toHaveValue('Brüstungshöhe nicht gefunden.')
    })

    test('hydrates an existing vote from the conversation GET', async () => {
      mockFetch.mockResolvedValue(
        okJson({ feedback: [{ messageId: 'msg_1', verdict: 'up', reason: null }] }),
      )
      render(<AnswerFeedback messageId="msg_1" conversationId="conv_1" />)

      await waitFor(() => expect(upThumb()).toHaveAttribute('aria-pressed', 'true'))
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/feedback/answers?conversationId=conv_1',
        expect.objectContaining({ credentials: 'same-origin' }),
      )
    })

    test('fetches hydration once per conversation across multiple answers', async () => {
      render(
        <>
          <AnswerFeedback messageId="msg_1" conversationId="conv_1" />
          <AnswerFeedback messageId="msg_2" conversationId="conv_1" />
        </>,
      )

      await waitFor(() => expect(mockFetch).toHaveBeenCalled())
      const gets = mockFetch.mock.calls.filter(([url]) => String(url).includes('conversationId='))
      expect(gets).toHaveLength(1)
    })
  })
})
