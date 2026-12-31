import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import type { RevisionQuestion } from '@/lib/documents/document-wire'
import { EMPTY_REVISION_LINKS, type NewestStanding } from '@/lib/documents/revision-links'
import type { FileItem } from '../file-types'
import { RevisionSeriesNotice } from './revision-series-notice'

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))

const file = (id: string, standing?: NewestStanding): FileItem =>
  ({
    id,
    filename: `${id}.pdf`,
    revision: standing ? { ...EMPTY_REVISION_LINKS, newest: { id: 'c', filename: 'c.pdf', index: 'C', standing, steps: 1 } } : null,
  }) as FileItem

const PAIRS = [
  { newerId: 'b', olderId: 'a' },
  { newerId: 'c', olderId: 'b' },
]
const series = (number: string, count = 3) => ({ number, title: null, count, newest: { id: 'c', filename: 'c.pdf', index: 'C' } })
const question = (overrides: Partial<RevisionQuestion> = {}): RevisionQuestion => ({
  older: { id: 'a', filename: 'a.pdf' },
  basis: 'title_block',
  reason: '',
  doubts: [],
  reversible: false,
  series: [series('201')],
  sheets: PAIRS,
  ...overrides,
})

function serve(asked: RevisionQuestion | null) {
  const sent: Array<{ method: string; url: string; body: unknown }> = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (init?.method) sent.push({ method: init.method, url, body: JSON.parse(String(init.body)) })
    if (init?.method === 'POST') return Response.json({ answer: 'yes', answered: PAIRS, skipped: [], revisions: [] })
    if (init?.method === 'PUT') return Response.json({ id: 'x', revision: null, older: { id: 'y', revision: null } })
    return Response.json({ question: asked })
  })
  return sent
}

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('the question over a folder', () => {
  it('asks once for all states of a sheet, links them on yes, and each link can be taken back', async () => {
    const onChanged = vi.fn()
    const sent = serve(question())
    render(<RevisionSeriesNotice files={[file('c'), file('a', 'open'), file('b', 'open')]} onChanged={onChanged} />)

    const notice = await screen.findByTestId('revision-series-notice')
    expect(notice).toHaveTextContent('3 revisions of sheet 201: is Index C the latest?')
    fireEvent.click(within(notice).getByRole('button', { name: 'Yes' }))

    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('2 revisions linked', expect.anything()))
    expect(sent).toEqual([{ method: 'POST', url: '/api/documents/a/revision-question', body: { older: 'a', answer: 'yes' } }])
    expect(onChanged).toHaveBeenCalledTimes(1)

    toasts.success.mock.calls[0][1].action.onClick()
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Undone'))
    expect(onChanged).toHaveBeenCalledTimes(2)
    expect(sent.slice(1)).toEqual([
      { method: 'PUT', url: '/api/documents/c/revision', body: { older: 'b', linked: false, reopen: true } },
      { method: 'PUT', url: '/api/documents/b/revision', body: { older: 'a', linked: false, reopen: true } },
    ])
  })

  it('names the older file where nothing but file names is known, instead of the newest twice', async () => {
    serve(question({ series: [{ number: null, title: null, count: 2, newest: { id: 'c', filename: 'c.pdf', index: null } }] }))
    render(<RevisionSeriesNotice files={[file('c'), file('a', 'open')]} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('revision-series-notice')).toHaveTextContent('New revision of “a.pdf”?')
  })

  it('names the sheets of an upload in one line', async () => {
    serve(question({ series: ['201', '301', '401', '501'].map((number) => series(number)) }))
    render(<RevisionSeriesNotice files={[file('a', 'open')]} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('revision-series-notice')).toHaveTextContent(
      '4 sheets exist in several revisions: sheet 201 (Index C), sheet 301 (Index C), sheet 401 (Index C) and 1 more.'
    )
  })

  it('can be put off, and comes back only once something else is asked', async () => {
    serve(question())
    const { unmount } = render(<RevisionSeriesNotice files={[file('a', 'open')]} onChanged={vi.fn()} />)
    fireEvent.click(within(await screen.findByTestId('revision-series-notice')).getByRole('button', { name: 'Later' }))
    expect(screen.queryByTestId('revision-series-notice')).toBeNull()
    unmount()

    const { rerender } = render(<RevisionSeriesNotice files={[file('a', 'open')]} onChanged={vi.fn()} />)
    await new Promise((settled) => setTimeout(settled, 20))
    expect(screen.queryByTestId('revision-series-notice')).toBeNull()
    rerender(<RevisionSeriesNotice files={[file('a', 'open'), file('b', 'open')]} onChanged={vi.fn()} />)
    expect(await screen.findByTestId('revision-series-notice')).toBeInTheDocument()
  })

  it('leaves a pair that clashes to the plan itself, and asks nothing of who may not decide', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    render(<RevisionSeriesNotice files={[file('a', 'unclear'), file('b', 'confirmed')]} onChanged={vi.fn()} />)
    expect(fetched).not.toHaveBeenCalled()

    serve(null)
    const { container } = render(<RevisionSeriesNotice files={[file('a', 'open')]} onChanged={vi.fn()} />)
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
