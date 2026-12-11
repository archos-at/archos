import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { comparedSummary } from '../../lib/revision-change-list'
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

const NO_CHANGES = { pages: [], summary: comparedSummary([]), newest: false, open: false, openList: vi.fn() }
const FACTS = { title: 'EG', scale: '1:100' }

describe('the index chip on a Fassung that is not the newest', () => {
  it('names the older one it shows and that the newer one exists, and opens the newer one', () => {
    const backToCurrent = vi.fn()
    const revisions = { shown: sheet(1, 'A'), current: sheet(2, 'B'), isCurrent: false, backToCurrent }
    render(<IndexChip file={{ revisionFacts: FACTS, revision: null }} review={{ revisions } as never} changes={NO_CHANGES} />)

    const chip = screen.getByTestId('document-index-chip')
    expect(chip).toHaveTextContent('EG · S 1:100 · Index A·Index B is newer')
    fireEvent.click(chip)
    expect(backToCurrent).toHaveBeenCalledTimes(1)
  })

  it('names a Fassung without a read Index by its number', () => {
    const revisions = { shown: sheet(1, null), current: sheet(2, null), isCurrent: false, backToCurrent: vi.fn() }
    render(<IndexChip file={{ revisionFacts: null, revision: null }} review={{ revisions } as never} changes={NO_CHANGES} />)

    expect(screen.getByTestId('document-index-chip')).toHaveTextContent('Revision 1·Revision 2 is newer')
  })

  it('on a sheet a newer document replaced, opens that document', () => {
    const onOpenDocument = vi.fn()
    const revisions = { shown: sheet(2, 'A'), current: sheet(2, 'A'), isCurrent: true, backToCurrent: vi.fn() }
    const revision = { supersededBy: { id: 'doc-newer', filename: 'EG_Index_B.pdf' }, supersedes: [], suggestion: null, changeSummary: null }
    render(
      <IndexChip
        file={{ revisionFacts: FACTS, revision }}
        review={{ revisions } as never}
        changes={NO_CHANGES}
        onOpenDocument={onOpenDocument}
      />
    )

    const chip = screen.getByTestId('document-index-chip')
    expect(chip).toHaveTextContent('EG · S 1:100 · Index A·EG_Index_B.pdf is newer')
    fireEvent.click(chip)
    expect(onOpenDocument).toHaveBeenCalledWith('doc-newer')
  })

  it('says nothing on a document that prints no sheet, scale or Index and was never compared', () => {
    const revisions = { shown: sheet(2, null), current: sheet(2, null), isCurrent: true, backToCurrent: vi.fn() }
    render(<IndexChip file={{ revisionFacts: null, revision: null }} review={{ revisions } as never} changes={NO_CHANGES} />)

    expect(screen.queryByTestId('document-index-chip')).toBeNull()
  })

  it('is plain words, no button, on a first Fassung with nothing compared', () => {
    const revisions = { shown: sheet(2, 'A'), current: sheet(2, 'A'), isCurrent: true, backToCurrent: vi.fn() }
    render(<IndexChip file={{ revisionFacts: FACTS, revision: null }} review={{ revisions } as never} changes={NO_CHANGES} />)

    expect(screen.getByTestId('document-index-chip').tagName).toBe('SPAN')
    expect(screen.queryByRole('button')).toBeNull()
  })
})
