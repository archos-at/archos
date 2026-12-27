import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AnnotationView } from '@/lib/annotations/types'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile, openDetails } from './document-view.fixtures'
import { json, mark } from './document-view-marks.fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const NOTES = { ...mockFile, id: 'doc-md', filename: 'Baubeschreibung.md', displayName: null, contentType: 'text/markdown', authoredBy: 'agent' as const }
const HEIGHT = 'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.'
const onWords = (exact: string, overrides: Partial<AnnotationView> = {}) =>
  mark({ documentId: 'doc-md', anchor: 'passage', passage: { exact, prefix: '', suffix: '' }, ...overrides })

function serveNotes(marks: AnnotationView[]) {
  const posted: unknown[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.endsWith('/text')) return json({ text: `# Baubeschreibung\n\n${HEIGHT}\n\nIm Dachgeschoss gilt 2,20 m.` })
    if (url.endsWith('/annotations') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      posted.push(body)
      return json({ annotation: onWords(body.passage.exact, { id: 'ann-new', number: 9, body: body.body }) })
    }
    if (url.endsWith('/annotations')) return json({ annotations: marks, canAnnotate: true })
    return json({}, 404)
  })
  return posted
}

/** Selects the words as the page renders them (Markdown sets a no-break space in „2,50 m“) and gives them back. */
const selectWords = async (from: string, length: number): Promise<string> => {
  const node = (await screen.findByText(HEIGHT)).firstChild!
  const start = (node.textContent ?? '').indexOf(from)
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, start + length)
  await act(async () => {
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    await new Promise((resolve) => requestAnimationFrame(resolve))
  })
  return range.toString()
}

beforeAll(() => {
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(100, 200, 300, 20)
})

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
  vi.restoreAllMocks()
})

describe('an Anmerkung on the words of a text file', () => {
  it('stands at the words it quotes, and its pin opens its thread', async () => {
    serveNotes([onWords('2,50 m im Erdgeschoss', { id: 'ann-7', number: 7, body: 'Gilt das auch im Keller?' })])
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)

    await userEvent.setup().click(await screen.findByTestId('passage-mark-7'))

    expect(await screen.findByText('Gilt das auch im Keller?')).toBeInTheDocument()
    expect(screen.getByTestId('passage-mark-7')).toHaveAttribute('aria-pressed', 'true')
  })

  it('is set on the selected words from a pill inside the text, not on the body a modal turns pointer events off on, quoting them with what stands around them', async () => {
    const posted = serveNotes([])
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)
    const words = await selectWords('2,50', 6)
    const annotate = await screen.findByRole('button', { name: 'Annotation' })
    expect(screen.getByTestId('passage-frame')).toContainElement(annotate)
    await userEvent.setup().click(annotate)

    const draft = await screen.findByTestId('review-draft')
    await userEvent.type(within(draft).getByTestId('review-draft-body'), 'Nachweis fehlt{Enter}')

    await waitFor(() => expect(posted).toHaveLength(1))
    const text = (await screen.findByText(HEIGHT)).closest('[data-passage-source]')!.textContent ?? ''
    const at = text.indexOf(words)
    expect(posted[0]).toMatchObject({
      page: 1,
      shape: 'point',
      body: 'Nachweis fehlt',
      passage: { exact: words, prefix: text.slice(Math.max(0, at - 64), at), suffix: text.slice(at + 6, at + 70) },
    })
  })

  it('whose words are gone from the text is named under it, and still opens', async () => {
    serveNotes([onWords('Kellergeschoss', { id: 'ann-8', number: 8, body: 'Fluchtweg?' })])
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)

    await userEvent.setup().click(await screen.findByTestId('passage-mark-missing-8'))

    expect(screen.queryByTestId('passage-mark-8')).toBeNull()
    expect(await screen.findByText('Fluchtweg?')).toBeInTheDocument()
  })
  it('can be filed into the project as a protocol, as the marks on a drawing can', async () => {
    serveNotes([onWords('2,50 m im Erdgeschoss', { id: 'ann-7', number: 7 })])
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)
    await screen.findByTestId('passage-mark-7')
    openDetails()

    await userEvent.setup().click(await screen.findByTestId('review-export'))

    expect(await screen.findByTestId('review-export-file')).toBeInTheDocument()
  })
})
