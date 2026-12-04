import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
import { EMPTY_REVISION_LINKS, type RevisionLinks } from '@/lib/documents/revision-links'
import type { FileItem } from '../file-types'
import { RevisionCompareRow } from './revision-compare-row'

const opened = vi.fn()
vi.mock('./revision-compare', () => ({
  useRevisionCompare: () => ({ openRevisionCompare: opened, closeRevisionCompare: vi.fn(), compareElement: null }),
}))

const doc = (revision: RevisionLinks | null, contentType = 'application/pdf'): FileItem =>
  ({ id: 'doc-c', filename: 'Plan_C.pdf', contentType, revision }) as FileItem

const replacing = { ...EMPTY_REVISION_LINKS, supersedes: [{ id: 'doc-b', filename: 'Plan_B.pdf' }] }

describe('RevisionCompareRow', () => {
  it('offers the changes against the revision this one replaces, on the plan itself', () => {
    render(<RevisionCompareRow file={doc(replacing)} />)

    expect(screen.getByTestId('revision-compare-row')).toHaveTextContent('Plan_B.pdf')
    fireEvent.click(screen.getByTestId('revision-compare-row-open'))
    expect(opened).toHaveBeenCalledWith({ id: 'doc-b', filename: 'Plan_B.pdf' }, { id: 'doc-c', filename: 'Plan_C.pdf' })
  })

  it.each([
    ['a first revision', doc(EMPTY_REVISION_LINKS)],
    ['a document without links', doc(null)],
    ['a text file', doc(replacing, 'text/plain')],
  ])('stays away from %s', (_name, file) => {
    render(<RevisionCompareRow file={file} />)
    expect(screen.queryByTestId('revision-compare-row')).toBeNull()
  })
})
