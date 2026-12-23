import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AnswerActions } from './AnswerActions'
import { buildCitationModel } from '../lib/citations'

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { error: toastError } }))

const documents = buildCitationModel({
  citations: [
    {
      id: 'c1',
      content: '',
      timestamp: new Date('2026-08-18T09:00:00Z'),
      title: 'OIB-Richtlinie 2 – Brandschutz, Ausgabe Mai 2023',
      fileName: 'oib-rl_2_ausgabe_mai_2023.pdf',
      collection: 'base_corpus',
      kind: 'building_law',
      origin: 'kb',
      page: 18,
      number: 1,
      isCited: true,
    },
  ],
})

const ANSWER =
  'Die Fluchtweglänge ist auf **40 m** begrenzt [1].\n\n[[card:1]]\n\n' +
  '| Gebäudeklasse | Länge |\n| --- | --- |\n| GK 4 | 40 m |'

describe('AnswerActions', () => {
  let writeText: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    writeText = vi.fn().mockResolvedValue(undefined)
  })

  const installClipboard = () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
      writable: true,
    })
  }

  const copied = () => writeText.mock.calls[0]![0] as string

  test('copies the answer as markdown — numbering, table and emphasis survive', async () => {
    const user = userEvent.setup()
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={[]} />)
    installClipboard()

    await user.click(screen.getByRole('button', { name: 'Copy answer' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(copied()).toContain('[1]')
    expect(copied()).toContain('**40 m**')
    expect(copied()).toContain('| Gebäudeklasse | Länge |')
  })

  test('never puts the internal card markers on the clipboard', async () => {
    const user = userEvent.setup()
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={[]} />)
    installClipboard()

    await user.click(screen.getByRole('button', { name: 'Copy answer' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(copied()).not.toContain('[[card:')
  })

  test('the copy menu copies the answer with its sources written out in full', async () => {
    const user = userEvent.setup()
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={documents} />)
    installClipboard()

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    await user.click(await screen.findByRole('menuitem', { name: 'With sources' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(copied()).toContain('## Sources')
    expect(copied()).toContain('[1] OIB-Richtlinie 2 – Brandschutz, Ausgabe Mai 2023, S. 18')
    expect(copied()).not.toContain('oib-rl_2_ausgabe_mai_2023.pdf')
  })

  test('offers neither a Word file nor a hand-over, not even for a stored answer of a project', () => {
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={[]} conversationId="c1" messageId="m1" projectId="p1" />)
    expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Copy answer', 'Add to a page …'])
  })

  test('says so when the clipboard refuses instead of failing silently', async () => {
    const user = userEvent.setup()
    writeText.mockRejectedValueOnce(new Error('denied'))
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={[]} />)
    installClipboard()

    await user.click(screen.getByRole('button', { name: 'Copy answer' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument()
  })
})
