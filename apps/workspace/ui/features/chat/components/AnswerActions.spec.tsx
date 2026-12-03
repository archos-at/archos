import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest'
import { capturePosthog } from '@/lib/analytics/posthog'
import { captureDownloads } from '@/test-utils/downloads'
import { AnswerActions } from './AnswerActions'
import { buildCitationModel } from '../lib/citations'

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))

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

  test('renders the plain copy as a fallback when the answer has no sources', () => {
    render(<AnswerActions content="Nur Prosa." body="Nur Prosa." documents={[]} />)

    expect(screen.getByRole('button', { name: 'Copy answer' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /source references/i })).not.toBeInTheDocument()
  })

  test('an uncited answer in a real conversation can still be copied', () => {
    render(
      <AnswerActions
        content="Nur Prosa."
        body="Nur Prosa."
        documents={[]}
        conversationId="conv-1"
        messageId="msg-1"
      />
    )

    expect(screen.getByRole('button', { name: 'Copy answer' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Download as Word document' })).toBeInTheDocument()
  })

  describe('Word export and PostHog', () => {
    const renderExportable = () =>
      render(
        <AnswerActions content="Nur Prosa." body="Nur Prosa." documents={[]} conversationId="conv-1" messageId="msg-1" />
      )

    beforeEach(() => {
      URL.createObjectURL = vi.fn(() => 'blob:export')
      URL.revokeObjectURL = vi.fn()
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    test('records the export by kind and format, never by file name', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          blob: async () => new Blob(['docx']),
          headers: new Headers({ 'content-disposition': 'attachment; filename="Fluchtweg-Frage.docx"' }),
        }))
      )
      const downloads = captureDownloads()
      const user = userEvent.setup()
      renderExportable()

      await user.click(screen.getByRole('button', { name: 'Download as Word document' }))

      await waitFor(() =>
        expect(capturePosthog).toHaveBeenCalledWith('report_exported', { kind: 'answer', format: 'docx' })
      )
      expect(downloads).toEqual([{ href: 'blob:export', download: 'Fluchtweg-Frage.docx' }])
      expect(JSON.stringify(vi.mocked(capturePosthog).mock.calls)).not.toContain('Fluchtweg')
    })

    test('records nothing when the export fails', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 })))
      const user = userEvent.setup()
      renderExportable()

      await user.click(screen.getByRole('button', { name: 'Download as Word document' }))

      await waitFor(() => expect(toastError).toHaveBeenCalled())
      expect(capturePosthog).not.toHaveBeenCalled()
    })
  })

  test('with sources, one copy button holds every way to copy: with sources, plain, and as citations', async () => {
    const user = userEvent.setup()
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={documents} />)

    expect(screen.queryByRole('button', { name: 'Copy answer' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Copy' }))

    expect(await screen.findByRole('menuitem', { name: 'With sources' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Answer only' })).toBeInTheDocument()
    expect(screen.getByText('BibTeX (.bib)')).toBeInTheDocument()
  })

  test('confirms with the Check swap, on the pressed button only', async () => {
    const user = userEvent.setup()
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={documents} />)
    installClipboard()

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Answer only' }))

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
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

  test('is keyboard operable', async () => {
    const user = userEvent.setup()
    render(<AnswerActions content={ANSWER} body={ANSWER} documents={documents} />)
    installClipboard()

    await user.tab()
    expect(screen.getByRole('button', { name: 'Copy' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await screen.findByRole('menuitem', { name: 'With sources' })
    await user.keyboard('{Enter}')

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
  })
})
