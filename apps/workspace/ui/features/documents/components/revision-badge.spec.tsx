import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { EMPTY_REVISION_LINKS, type RevisionLinks, type RevisionRef } from '@/lib/documents/revision-links'
import type { FileItem } from '../file-types'
import { RevisionCount, OlderRevisionBadge, UnconfirmedNewerBadge, isOlderRevisionEntry } from './revision-badge'

const ref = (id: string): RevisionRef => ({ id, filename: `${id}.pdf` })

const doc = (revision: RevisionLinks | null): FileItem =>
  ({
    id: 'doc',
    filename: 'doc.pdf',
    displayName: null,
    fileSize: 1,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
    revision,
  }) as FileItem

const current = (olderCount: number): RevisionLinks => ({
  ...EMPTY_REVISION_LINKS,
  supersedes: [ref('v1')],
  history: Array.from({ length: olderCount }, (_, index) => ({
    ...ref(`older-${index}`),
    createdAt: null,
    changeSummary: null,
  })),
})

describe('RevisionCount', () => {
  it('counts the document with its older Fassungen, in the plural, and says so on hover', () => {
    render(<RevisionCount file={doc(current(2))} />)
    expect(screen.getByTestId('revision-count')).toHaveTextContent('3 revisions')
    expect(screen.getByTestId('revision-count')).toHaveAttribute('title', '3 revisions of this document')
  })

  it('counts the direct links when the surface carries no history', () => {
    render(<RevisionCount file={doc({ ...EMPTY_REVISION_LINKS, supersedes: [ref('a'), ref('b')] })} />)
    expect(screen.getByTestId('revision-count')).toHaveTextContent('3 revisions')
  })

  it('does not count an older Fassung: its count would read as the document\'s', () => {
    const older = doc({ ...EMPTY_REVISION_LINKS, supersededBy: ref('newer'), supersedes: [ref('oldest')] })
    const { container } = render(<RevisionCount file={older} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('OlderRevisionBadge', () => {
  it('shows nothing for a current Fassung', () => {
    const { container } = render(<OlderRevisionBadge file={doc(current(2))} />)
    expect(container).toBeEmptyDOMElement()
    expect(isOlderRevisionEntry(doc(current(2)))).toBe(false)
  })
})

describe('UnconfirmedNewerBadge', () => {
  const read = (standing: 'open' | 'unclear' | 'confirmed', overrides: Partial<RevisionLinks> = {}) =>
    doc({ ...EMPTY_REVISION_LINKS, newest: { ...ref('c'), index: 'C', standing, steps: 2 }, ...overrides })

  it('names the newer index that was read, and that nobody confirmed it', () => {
    render(<UnconfirmedNewerBadge file={read('open')} />)
    expect(screen.getByTestId('revision-badge')).toHaveTextContent('Newer revision: Index C')
    expect(screen.getByTestId('revision-badge')).toHaveAttribute('title', expect.stringContaining('nobody has confirmed it'))
  })

  it('claims no newer index where what was read clashes', () => {
    render(<UnconfirmedNewerBadge file={read('unclear')} />)
    expect(screen.getByTestId('revision-badge')).toHaveTextContent(/^Revision unclear$/)
  })

  it('leaves a replaced document to its own badge', () => {
    const { container } = render(<UnconfirmedNewerBadge file={read('confirmed', { supersededBy: ref('b') })} />)
    expect(container).toBeEmptyDOMElement()
  })
})
