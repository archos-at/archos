import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const asks = vi.hoisted(() => ({
  aboutFile: vi.fn((_options: unknown) => undefined),
  inDocument: vi.fn(async (_options: unknown) => 'opened' as const),
}))
vi.mock('../../lib/ask-about-file', () => ({ askAboutFile: asks.aboutFile }))
vi.mock('../../lib/ask-in-document', () => ({ askInDocumentConversation: asks.inDocument }))

class StillResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', StillResizeObserver)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
})

afterEach(() => {
  asks.aboutFile.mockClear()
  asks.inDocument.mockClear()
  vi.unstubAllGlobals()
})

const ask = () => screen.queryByTestId('document-view-ask')

describe('a document on a shelf outside a project offers asking the agent, as a project file does', () => {
  it.each([
    ['the Bürobibliothek', 'officeShelf', 'office_shelf'],
    ['Meine Ablage', 'personal', 'personal'],
  ] as const)('%s: the page offers it, and asking opens a chat about the file on its shelf', (_place, scope, shelf) => {
    render(<DocumentView placement="page" placeLabel="Ablage" file={mockFile} scope={scope} onClose={() => {}} />)

    fireEvent.click(screen.getByTestId('document-view-ask'))

    expect(asks.aboutFile).toHaveBeenCalledWith(expect.objectContaining({ projectId: null, shelf, file: mockFile }))
    expect(asks.inDocument).not.toHaveBeenCalled()
  })

  it('a standard of the Grundlagen, an office shelf document with its facts first, offers it too', () => {
    render(
      <DocumentView
        placement="page"
        file={{ ...mockFile, baseKnowledgeEntryId: 'oenorm-b-1600' }}
        scope="officeShelf"
        detailsLead={<p>Norm</p>}
        onClose={() => {}}
      />,
    )

    fireEvent.click(screen.getByTestId('document-view-ask'))

    expect(asks.aboutFile).toHaveBeenCalledWith(expect.objectContaining({ projectId: null, shelf: 'office_shelf' }))
  })

  it('a project file still asks in its own document thread', () => {
    render(<DocumentView placement="page" file={mockFile} projectId="proj-1" onClose={() => {}} />)

    fireEvent.click(screen.getByTestId('document-view-ask'))

    expect(asks.inDocument).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'proj-1', file: mockFile }))
    expect(asks.aboutFile).not.toHaveBeenCalled()
  })
})

describe('no ask where the agent may not read the file or the person may not chat', () => {
  it.each(['officeShelf', 'personal', 'files'] as const)('a held file on %s offers none', (scope) => {
    render(
      <DocumentView
        placement="page"
        file={{ ...mockFile, status: 'quarantined' }}
        scope={scope}
        projectId={scope === 'files' ? 'proj-1' : undefined}
        onClose={() => {}}
      />,
    )
    expect(ask()).toBeNull()
  })

  it('a project member without chat rights gets none', () => {
    render(
      <DocumentView placement="page" file={mockFile} projectId="proj-1" lifecyclePermissions={['project:view']} onClose={() => {}} />,
    )
    expect(ask()).toBeNull()
  })

  it('a session attachment, on no shelf and in no project, gets none', () => {
    render(<DocumentView placement="page" file={mockFile} onClose={() => {}} />)
    expect(ask()).toBeNull()
  })
})
