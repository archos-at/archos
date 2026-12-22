import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { SheetRevision } from '@/lib/documents/sheet-revisions-wire'
import { sheetRevision } from '@/lib/documents/sheet-revisions-wire.fixtures'
import { changePages, comparedSummary } from '../../lib/revision-change-list'
import { changeRow, changesResponse, comparisonRow } from '../../lib/revision-change-list.fixtures'
import { IndexChip } from './index-chip'

const readSheetRevisions = vi.hoisted(() => vi.fn<(documentId: string) => Promise<{ revisions: SheetRevision[] }>>())
vi.mock('@/lib/documents/sheet-revisions-client', () => ({ readSheetRevisions }))
beforeEach(() => {
  readSheetRevisions.mockReset()
})

const sheet = (number: number, code: string | null): SheetRevision =>
  sheetRevision(number, { versionId: `ver-${number}`, current: number === 2, titleBlock: { code, issuedOn: null }, uploadedBy: 'user_lena', uploadedByName: 'Lena Wagner' })

const replacedBy = (filename: string) => ({ supersededBy: { id: 'doc-newer', filename }, supersedes: [], suggestion: null, changeSummary: null })
const settled = async (read: Promise<unknown>) => {
  await act(async () => {
    await read.catch(() => undefined)
  })
}

const NO_CHANGES = { pages: [], summary: comparedSummary([]), newest: false, open: false, openList: vi.fn(), close: vi.fn() }
const FACTS = { title: 'EG', scale: '1:100' }

describe('the index chip on a Fassung that is not the newest', () => {
  it('names the older one it shows and that the newer one exists, and opens the newer one', () => {
    const backToCurrent = vi.fn()
    const revisions = { shown: sheet(1, 'A'), current: sheet(2, 'B'), isCurrent: false, backToCurrent }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    const chip = screen.getByTestId('document-index-chip')
    expect(chip).toHaveTextContent('EG·Scale 1:100·Index A·Index B is newer')
    fireEvent.click(chip)
    expect(backToCurrent).toHaveBeenCalledTimes(1)
  })

  it('ends in a chevron, so it reads as something to press, not a label', () => {
    const revisions = { shown: sheet(1, 'A'), current: sheet(2, 'B'), isCurrent: false, backToCurrent: vi.fn() }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    const chip = screen.getByTestId('document-index-chip')
    expect(chip.lastElementChild).toBe(screen.getByTestId('document-index-chip-more'))
    expect(screen.getByTestId('document-index-chip-more')).toHaveAttribute('aria-hidden', 'true')
  })

  it('never shortens its own Index: the sheet and scale give way first, and on a narrow view leave it to the screen reader', () => {
    const revisions = { shown: sheet(1, 'B'), current: sheet(2, 'C'), isCurrent: false, backToCurrent: vi.fn() }
    const facts = { title: 'Grundriss Erdgeschoss', scale: '1:100' }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: facts, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    const sheetAndScale = screen.getByTestId('document-index-chip-sheet')
    expect(sheetAndScale).toHaveTextContent('Grundriss Erdgeschoss·Scale 1:100')
    expect(sheetAndScale).toHaveClass('shrink-0', '@max-sm:sr-only')
    expect(sheetAndScale).not.toHaveClass('truncate')
    const index = screen.getByTestId('document-index-chip-index')
    expect(index).toHaveTextContent(/^Index B$/)
    expect(index).toHaveClass('shrink-0')
    expect(index).not.toHaveClass('truncate')
  })

  it('says „Index“ once when the title block prints the word itself', () => {
    const revisions = { shown: sheet(1, null), current: sheet(1, null), isCurrent: true, backToCurrent: vi.fn() }
    const facts = { ...FACTS, revision: 'Index C' }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: facts, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    expect(screen.getByTestId('document-index-chip-index')).toHaveTextContent(/^Index C$/)
  })

  it('names a Fassung without a read Index by its number', () => {
    const revisions = { shown: sheet(1, null), current: sheet(2, null), isCurrent: false, backToCurrent: vi.fn() }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: null, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    expect(screen.getByTestId('document-index-chip')).toHaveTextContent('Revision 1·Revision 2 is newer')
  })

  it('on a sheet a newer document replaced, names that document’s Index and opens it', async () => {
    const read = Promise.resolve({ revisions: [sheet(2, 'B'), sheet(1, 'A')] })
    readSheetRevisions.mockReturnValue(read)
    const onOpenDocument = vi.fn()
    const revisions = { shown: sheet(2, 'A'), current: sheet(2, 'A'), isCurrent: true, backToCurrent: vi.fn() }
    render(
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: FACTS, revision: replacedBy('EG_Index_B.pdf') }}
        review={{ revisions, revisionChanges: { changes: null } } as never}
        changes={NO_CHANGES}
        onOpenDocument={onOpenDocument}
      />
    )
    await settled(read)

    const chip = screen.getByTestId('document-index-chip')
    expect(readSheetRevisions).toHaveBeenCalledExactlyOnceWith('doc-newer')
    expect(chip).toHaveTextContent('EG·Scale 1:100·Index A·Index B is newer')
    expect(chip).not.toHaveTextContent('EG_Index_B.pdf')
    fireEvent.click(chip)
    expect(onOpenDocument).toHaveBeenCalledWith('doc-newer')
  })

  const noNewerIndex: Array<[string, () => Promise<{ revisions: SheetRevision[] }>]> = [
    ['that document’s Index was not read', () => Promise.resolve({ revisions: [sheet(2, null)] })],
    ['that document may not be read (403)', () => Promise.reject(new Error('Forbidden'))],
    ['that document is gone (404)', () => Promise.reject(new Error('Not found'))],
  ]
  it.each(noNewerIndex)('says a newer Fassung is there, without a file name, when %s', async (_case, answer) => {
    const read = answer()
    readSheetRevisions.mockReturnValue(read)
    const revisions = { shown: sheet(2, 'B'), current: sheet(2, 'B'), isCurrent: true, backToCurrent: vi.fn() }
    render(
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: FACTS, revision: replacedBy('EG_Grundriss_Index_C.pdf') }}
        review={{ revisions, revisionChanges: { changes: null } } as never}
        changes={NO_CHANGES}
      />
    )
    await settled(read)

    const chip = screen.getByTestId('document-index-chip')
    expect(readSheetRevisions).toHaveBeenCalledExactlyOnceWith('doc-newer')
    expect(chip).toHaveTextContent('Index B·newer revision available')
    expect(chip).not.toHaveTextContent('.pdf')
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
    expect(screen.queryByTestId('document-index-chip-more')).toBeNull()
  })

  it('opening nothing, it is quiet text on the stage, with no edge a press would have', () => {
    const revisions = { shown: sheet(2, 'A'), current: sheet(2, 'A'), isCurrent: true, backToCurrent: vi.fn() }
    render(<IndexChip file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />)

    const chip = screen.getByTestId('document-index-chip')
    expect(chip).toHaveClass('bg-desk/80', 'text-muted-foreground')
    expect(chip).not.toHaveClass('shadow-sm')
    expect(chip).not.toHaveClass('bg-card/95')
    expect(screen.getByTestId('document-index-chip-index')).toHaveClass('text-foreground')
  })
})

describe('the index chip’s clauses', () => {
  const pressable = () => {
    const revisions = { shown: sheet(1, 'B'), current: sheet(2, 'C'), isCurrent: false, backToCurrent: vi.fn() }
    return render(
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: { title: 'Grundriss Erdgeschoss', scale: '1:100' }, revision: null }}
        review={{ revisions, revisionChanges: { changes: null } } as never}
        changes={NO_CHANGES}
      />
    )
  }

  it('joins every clause with the one separator, the sheet and its scale included', () => {
    pressable()

    const chip = screen.getByTestId('document-index-chip')
    const dots = Array.from(chip.querySelectorAll('[aria-hidden="true"]')).filter((node) => node.textContent === '·')
    expect(dots).toHaveLength(3)
    expect(chip).toHaveTextContent('Grundriss Erdgeschoss·Scale 1:100·Index B·Index C is newer')
    expect(chip.textContent).not.toContain(' · ')
  })

  it('drops the sheet and scale whole when they do not fit, and never cuts what follows the Index', () => {
    const scrollWidth = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(460)
    const clientWidth = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(406)
    try {
      pressable()
    } finally {
      scrollWidth.mockRestore()
      clientWidth.mockRestore()
    }

    const sheetAndScale = screen.getByTestId('document-index-chip-sheet')
    expect(sheetAndScale).toHaveAttribute('data-dropped', 'true')
    expect(sheetAndScale).toHaveClass('sr-only')
    expect(sheetAndScale).toHaveTextContent('Grundriss Erdgeschoss·Scale 1:100')
    expect(screen.getByTestId('document-index-chip-index')).toHaveTextContent(/^Index B$/)
  })

  it('keeps the sheet and scale while they fit, and the words after the Index uncut beside them', () => {
    pressable()

    const sheetAndScale = screen.getByTestId('document-index-chip-sheet')
    expect(sheetAndScale).not.toHaveAttribute('data-dropped')
    expect(screen.getByText('Index C is newer')).toHaveClass('shrink-0')
    expect(screen.getByText('Index C is newer')).not.toHaveClass('truncate')
  })

  it('says when it lies on the plan’s paper, so in dark it is a sheet on that paper, not a dark slab', () => {
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect
    const boxes = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.page) return rect(0, 0, 320, 400)
      if (this.dataset.testid === 'document-index-chip') return rect(12, 12, 180, 32)
      return rect(0, 0, 0, 0)
    })
    const revisions = { shown: sheet(1, 'B'), current: sheet(2, 'C'), isCurrent: false, backToCurrent: vi.fn() }
    try {
      render(
        <div data-testid="file-preview-well">
          <div data-testid="pdf-scroll">
            <div>
              <div data-page="1" />
            </div>
          </div>
          <IndexChip file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }} review={{ revisions, revisionChanges: { changes: null } } as never} changes={NO_CHANGES} />
        </div>
      )
    } finally {
      boxes.mockRestore()
    }

    expect(screen.getByTestId('document-index-chip')).toHaveAttribute('data-on-paper', 'true')
  })
})

describe('the index chip on the newest Fassung', () => {
  it('counts Fassungen across linked documents, never by this document’s own uploads', () => {
    const revisions = { shown: sheet(1, null), current: sheet(1, null), isCurrent: true, backToCurrent: vi.fn() }
    const response = changesResponse([comparisonRow(1, { olderDocumentId: 'doc-older', declared: null })], [changeRow('c1'), changeRow('c2')], {
      revision: { number: 3, olderNumber: 2, uploadedBy: 'user_lena', uploadedByName: 'Lena Wagner', uploadedAt: '2026-12-11T07:00:00.000Z' },
    })
    const pages = changePages(response)
    const changes = { pages, summary: comparedSummary(pages), newest: true, open: false, openList: vi.fn(), close: vi.fn() }
    render(
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: null, revision: null }}
        review={{ revisions, revisionChanges: { changes: response } } as never}
        changes={changes}
      />
    )

    expect(screen.getByTestId('document-index-chip')).toHaveTextContent('Revision 3·2 changes')
  })

  it('turns its chevron down while the change list it opens stands open, and back when it closes', () => {
    const revisions = { shown: sheet(2, 'B'), current: sheet(2, 'B'), isCurrent: true, backToCurrent: vi.fn() }
    const response = changesResponse([comparisonRow(1)], [changeRow('c1')])
    const pages = changePages(response)
    const chip = (open: boolean) => (
      <IndexChip
        file={{ id: 'doc-1', revisionFacts: FACTS, revision: null }}
        review={{ revisions, revisionChanges: { changes: response } } as never}
        changes={{ pages, summary: comparedSummary(pages), newest: true, open, openList: vi.fn(), close: vi.fn() }}
      />
    )
    const { rerender } = render(chip(false))
    expect(screen.getByTestId('document-index-chip')).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('document-index-chip-more')).not.toHaveClass('rotate-90')

    rerender(chip(true))
    expect(screen.getByTestId('document-index-chip')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('document-index-chip-more')).toHaveClass('rotate-90', 'motion-reduce:transition-none')

    rerender(chip(false))
    expect(screen.getByTestId('document-index-chip-more')).not.toHaveClass('rotate-90')
  })
})

describe('the index chip on a plan nobody has confirmed as replaced', () => {
  const alone = { shown: sheet(1, 'A'), current: sheet(1, 'A'), isCurrent: true, backToCurrent: vi.fn() }
  const show = (revision: object, onOpenDocument = vi.fn()) => {
    render(
      <IndexChip
        file={{ id: 'doc-a', revisionFacts: FACTS, revision: { ...replacedBy('x'), supersededBy: null, ...revision } }}
        review={{ revisions: alone, revisionChanges: { changes: null } } as never}
        changes={NO_CHANGES}
        onOpenDocument={onOpenDocument}
      />
    )
    return { chip: screen.getByTestId('document-index-chip'), onOpenDocument }
  }

  it('says that a newer index was read and is not confirmed, and opens it', () => {
    const { chip, onOpenDocument } = show({ newest: { id: 'doc-c', filename: 'c.pdf', index: 'C', standing: 'open', steps: 2 } })
    expect(chip).toHaveTextContent('Index A·Index C exists, not confirmed')
    fireEvent.click(chip)
    expect(onOpenDocument).toHaveBeenCalledWith('doc-c')
  })

  it('says only that it is unclear where what was read clashes', () => {
    const { chip } = show({ newest: { id: 'doc-c', filename: 'c.pdf', index: 'C', standing: 'unclear', steps: 1 } })
    expect(chip).toHaveTextContent(/Revision unclear$/)
  })

  it('names and opens the end of a confirmed chain, not the next one', () => {
    const { chip, onOpenDocument } = show({
      supersededBy: { id: 'doc-b', filename: 'b.pdf' },
      newest: { id: 'doc-c', filename: 'c.pdf', index: 'C', standing: 'confirmed', steps: 2 },
    })
    expect(chip).toHaveTextContent('Index C is newer')
    fireEvent.click(chip)
    expect(onOpenDocument).toHaveBeenCalledWith('doc-c')
  })
})
