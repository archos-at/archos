import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { askFrameOn, dropAskFrame } from '@/features/chat/ask-frame'
import { openCanvasFocus } from '@/features/chat/lib/canvas-bridge'
import { useFilePreviewStore } from '../../stores/file-preview-store'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const nav = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const NOTES = { ...mockFile, id: 'doc-md', filename: 'Brandschutz.md', displayName: null, contentType: 'text/markdown', authoredBy: 'agent' as const }
const CLAUSE = 'Die Fluchtweglänge darf 40 m nicht überschreiten.'

const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response

const serveText = (threads: string[] = []) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url.endsWith('/text')) return answer({ text: `# Brandschutz\n\n${CLAUSE}` })
    if (url.endsWith('/thread')) threads.push(url)
    return answer({ conversationId: 'conv-md' })
  })

const selectClause = async (): Promise<string> => {
  const node = (await screen.findByText(CLAUSE)).firstChild!
  const range = document.createRange()
  range.selectNodeContents(node)
  await act(async () => {
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    await new Promise((resolve) => requestAnimationFrame(resolve))
  })
  return node.textContent ?? ''
}

beforeAll(() => {
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(100, 200, 300, 20)
})

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  dropAskFrame()
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false })
  vi.restoreAllMocks()
})

describe('„Ask" about a passage of a text file', () => {
  it("on a page, opens the person's conversation about the file, carrying the passage", async () => {
    const threads: string[] = []
    serveText(threads)
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" />)
    const shown = await selectClause()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ask' }))

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/app/projects/proj-1/chat?session=conv-md'))
    expect(threads).toEqual(['/api/documents/doc-md/thread'])
    expect(askFrameOn('doc-md')).toMatchObject({ passage: { text: shown } })
  })

  it('beside the chat, holds the passage for the question typed there', async () => {
    serveText()
    useFilePreviewStore.setState({ file: NOTES, mode: 'peek', hidden: false })
    render(<DocumentView placement="beside" file={NOTES} projectId="proj-1" />)
    const shown = await selectClause()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ask' }))

    expect(openCanvasFocus()).toMatchObject({ documentId: 'doc-md', region: null, passage: { text: shown } })
    expect(document.getSelection()?.isCollapsed).toBe(true)
  })

  it('is not offered to someone who may not chat in the project', async () => {
    serveText()
    render(<DocumentView placement="page" file={NOTES} projectId="proj-1" lifecyclePermissions={['project:view']} />)
    await selectClause()

    expect(screen.queryByTestId('passage-pill')).not.toBeInTheDocument()
  })
})
