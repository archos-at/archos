import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { changePages, comparedSummary } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { IndexChip } from './index-chip'

const sheet = (number: number, code: string | null): SheetRevision => ({
  versionId: `ver-${number}`,
  number,
  current: number === 2,
  titleBlock: { code, issuedOn: null },
  uploadedBy: 'user_lena',
  uploadedByName: 'Lena Wagner',
  uploadedAt: '2026-12-11T07:00:00.000Z',
  note: null,
  review: null,
  brought: { changes: 0, correctionsDone: 0 },
})

const NO_CHANGES = { pages: [], summary: comparedSummary([]), newest: false, open: false, openList: vi.fn(), dismiss: vi.fn() }
const FACTS = { title: 'EG', scale: '1:100' }

describe('the index chip on a Fassung that is not the newest', () => {
  it('names the older one it shows and that the newer one exists, and opens the newer one', () => {
    const backToCurrent = vi.fn()
    const revisions = { shown: sheet(1, 'A'), current: sheet(2, 'B'), isCurrent: false, backToCurrent }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    const chip = screen.getByTestId('document-index-chip')
    expect(chip).toHaveTextContent('EG · Scale 1:100 · Index A·Index B is newer')
    fireEvent.click(chip)
    expect(backToCurrent).toHaveBeenCalledTimes(1)
  })

  it('names a Fassung without a read Index by its number', () => {
    const revisions = { shown: sheet(1, null), current: sheet(2, null), isCurrent: false, backToCurrent: vi.fn() }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: null, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    expect(screen.getByTestId('document-index-chip')).toHaveTextContent('Revision 1·Revision 2 is newer')
  })

  it('on a sheet a newer document replaced, opens that document', () => {
    const onOpenDocument = vi.fn()
    const revisions = { shown: sheet(2, 'A'), current: sheet(2, 'A'), isCurrent: true, backToCurrent: vi.fn() }
    const revision = { supersededBy: { id: 'doc-newer', filename: 'EG_Index_B.pdf' }, supersedes: [], suggestion: null, changeSummary: null }
    render(
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: FACTS, revision }}
        review={{ revisions, revisionChanges: { changes: null } } as never}
        changes={NO_CHANGES}
        onOpenDocument={onOpenDocument}
      />
    )

    const chip = screen.getByTestId('document-index-chip')
    expect(chip).toHaveTextContent('EG · Scale 1:100 · Index A·EG_Index_B.pdf is newer')
    fireEvent.click(chip)
    expect(onOpenDocument).toHaveBeenCalledWith('doc-newer')
  })

  it('says nothing on a document that prints no sheet, scale or Index and was never compared', () => {
    const revisions = { shown: sheet(2, null), current: sheet(2, null), isCurrent: true, backToCurrent: vi.fn() }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: null, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    expect(screen.queryByTestId('document-index-chip')).toBeNull()
  })

  it('is plain words, no button, on a first Fassung with nothing compared', () => {
    const revisions = { shown: sheet(2, 'A'), current: sheet(2, 'A'), isCurrent: true, backToCurrent: vi.fn() }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    expect(screen.getByTestId('document-index-chip').tagName).toBe('SPAN')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('the index chip on the newest Fassung', () => {
  it('counts Fassungen across linked documents, never by this document\'s own uploads', () => {
    const revisions = { shown: sheet(1, null), current: sheet(1, null), isCurrent: true, backToCurrent: vi.fn() }
    const response = changesResponse([comparisonRow(1, { olderDocumentId: 'doc-older', declared: null })], [changeRow('c1'), changeRow('c2')], {
      revision: { number: 3, olderNumber: 2, uploadedBy: 'user_lena', uploadedByName: 'Lena Wagner', uploadedAt: '2026-12-11T07:00:00.000Z' },
    })
    const pages = changePages(response)
    const changes = { pages, summary: comparedSummary(pages), newest: true, open: false, openList: vi.fn(), dismiss: vi.fn() }
    render(
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: null, revision: null }}
        review={{ revisions, revisionChanges: { changes: response } } as never}
        changes={changes}
      />
    )

    expect(screen.getByTestId('document-index-chip')).toHaveTextContent('Revision 3·2 changes')
  })
})
