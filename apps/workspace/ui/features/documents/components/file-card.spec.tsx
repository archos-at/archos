import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import type { FileItem } from '../file-types'
import { FileCard } from './file-card'

const FILE: FileItem = {
  id: 'doc-1',
  filename: 'Bemusterung Fassade Nord.md',
  displayName: null,
  fileSize: 2_000,
  contentType: 'text/markdown',
  authoredBy: 'user',
  status: 'stored',
  folderId: null,
  createdAt: '2026-01-05T09:00:00Z',
  editedAt: '2026-06-03T09:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
}

const card = (over: Partial<FileItem> = {}) => {
  render(<FileCard file={{ ...FILE, ...over }} isSelected={false} locale="en" onSelect={vi.fn()} />)
  return document.body
}

describe('the card of a page', () => {
  it('says which page it lies in and when it was last written in, not that it is filed', () => {
    const shown = card({ pageFacts: { parent: { id: 'p-1', title: 'Handbuch' }, icon: null, editedAt: '2026-06-03T09:00:00Z', editedBy: 'Anna Berger' } })
    expect(screen.getByTestId('file-card-in-page')).toHaveTextContent('In “Handbuch”')
    expect(shown.querySelector('time')).toHaveAttribute('datetime', '2026-06-03T09:00:00Z')
    expect(within(shown).queryByText('Filed')).not.toBeInTheDocument()
    expect(shown).not.toHaveTextContent('.md')
  })

  it('names no page where it lies in none', () => {
    card({ pageFacts: { parent: null, icon: null, editedAt: '2026-06-03T09:00:00Z', editedBy: null } })
    expect(screen.queryByTestId('file-card-in-page')).not.toBeInTheDocument()
  })
})

describe('the card of a file', () => {
  it('says that its name contradicts its title block', () => {
    card({ filename: 'Plan_Index_B.pdf', revisionFacts: { revision: 'C', fileNameSaysIndex: 'B' } })
    expect(screen.getByRole('note')).toHaveTextContent('File name says index B, title block index C')
  })

  it('still says that it is filed', () => {
    card({ filename: 'Modell.rvt', contentType: 'application/octet-stream' })
    expect(screen.getByText('Filed')).toBeInTheDocument()
  })
})
