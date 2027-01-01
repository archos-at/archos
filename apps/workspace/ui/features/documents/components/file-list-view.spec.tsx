import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { FileListView } from './file-list-view'
import { NewerOnServerProvider } from './newer-on-server'
import { FolderRow } from './folder-table-row'
import type { FolderItem } from '../file-types'
import type { FileItem } from './project-file-workspace'
import type { ModelCopying } from '@/lib/cad/states/state-wire'
import type { ModelCopy } from '@/lib/documents/model-copy'

const doc = (filename: string, overrides: Partial<FileItem> = {}): FileItem => ({
  id: filename,
  filename,
  displayName: null,
  fileSize: 1_000,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-06-01T09:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
  ...overrides,
})

const FILES = [
  doc('Plan_10.pdf', { createdAt: '2026-06-03T09:00:00Z', fileSize: 300 }),
  doc('Plan_2.pdf', { createdAt: '2026-06-02T09:00:00Z', fileSize: 20_000 }),
  doc('Plan_1.pdf', { createdAt: '2026-06-01T09:00:00Z', fileSize: 100 }),
]

const renderList = (files = FILES, overrides: Partial<Parameters<typeof FileListView>[0]> = {}) =>
  render(<FileListView files={files} selectedFileId={null} onSelectFile={vi.fn()} {...overrides} />)

const rowNames = (): string[] =>
  screen.getAllByTestId('file-list-row').map((row) => row.querySelector('[data-row-text] .sr-only, [data-row-text] .truncate')?.textContent ?? '')

const NEWEST = { at: '2026-06-03T11:22:00Z', by: 'Anna Berger' }
const copyOf = (copying: ModelCopying): ModelCopy => ({ name: 'Haus', standing: { newest: NEWEST, copying, answers: { kind: 'newest' } } })

describe('FileListView', () => {
  it('opens a file in a new tab on a middle click, and leaves the list where it is', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const onSelectFile = vi.fn()
    renderList([doc('Plan_1.pdf', { folderId: 'f-1' })], { onSelectFile })
    fireEvent(screen.getByTestId('file-list-row'), new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }))
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/folder=f-1&doc=Plan_1\.pdf/), '_blank', expect.anything())
    expect(onSelectFile).not.toHaveBeenCalled()
    open.mockRestore()
  })

  it('shows the newest first without being asked', () => {
    renderList()
    expect(rowNames()).toEqual(['Plan_10.pdf', 'Plan_2.pdf', 'Plan_1.pdf'])
  })

  it('says where a hit lies on its second line, which a narrow list shows instead of a column beside the name', () => {
    renderList([doc('Plan_1.pdf', { folderId: 'f-1' })], { place: { of: () => '02 Pläne' } })
    const row = screen.getByTestId('file-list-row')
    expect(within(row).getByTestId('file-list-meta')).toHaveTextContent(/^02 Pläne ·/)
    expect(within(row).getByTestId('file-list-place').closest('td')).toHaveClass('hidden')
  })

  it('says on the row that the file name says another index than the title block, which keeps the column', () => {
    renderList([doc('Plan_Index_B.pdf', { revisionFacts: { revision: 'C', fileNameSaysIndex: 'B' } }), doc('Plan_Index_D.pdf', { revisionFacts: { revision: 'D' } })])
    expect(screen.getByRole('note')).toHaveTextContent('File name says index B, title block index C')
    expect(screen.getAllByTestId('file-list-index').map((cell) => cell.textContent)).toContain('C')
  })

  it('orders drawings the way they are numbered', async () => {
    const user = userEvent.setup()
    renderList()

    await user.click(screen.getByRole('button', { name: /name/i }))
    expect(rowNames()).toEqual(['Plan_1.pdf', 'Plan_2.pdf', 'Plan_10.pdf'])
  })

  it('flips direction when the same column is clicked again', async () => {
    const user = userEvent.setup()
    renderList()

    await user.click(screen.getByRole('button', { name: /size/i }))
    expect(rowNames()).toEqual(['Plan_2.pdf', 'Plan_10.pdf', 'Plan_1.pdf'])

    await user.click(screen.getByRole('button', { name: /size/i }))
    expect(rowNames()).toEqual(['Plan_1.pdf', 'Plan_10.pdf', 'Plan_2.pdf'])
  })

  it('announces which column is sorted and in which direction', async () => {
    const user = userEvent.setup()
    renderList()

    await user.click(screen.getByRole('button', { name: /name/i }))
    expect(screen.getByRole('columnheader', { name: /name/i })).toHaveAttribute('aria-sort', 'ascending')
    expect(screen.getByRole('columnheader', { name: /size/i })).toHaveAttribute('aria-sort', 'none')
  })

  it('walks the list with the arrow keys and opens with Enter', async () => {
    const onSelectFile = vi.fn()
    const user = userEvent.setup()
    renderList(FILES, { onSelectFile })

    const rows = screen.getAllByTestId('file-list-row')
    rows[0].focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(rows[1])

    await user.keyboard('{Enter}')
    expect(onSelectFile).toHaveBeenCalledWith('Plan_2.pdf')
  })

  it('with a file open, the arrow keys carry the preview to the next file, as in Finder', async () => {
    const onSelectFile = vi.fn()
    const user = userEvent.setup()
    renderList(FILES, { onSelectFile, selectedFileId: 'Plan_10.pdf' })

    screen.getAllByTestId('file-list-row')[0].focus()
    await user.keyboard('{ArrowDown}')
    expect(onSelectFile).toHaveBeenCalledWith('Plan_2.pdf')
  })

  it('with nothing open, the arrow keys only move the focus', async () => {
    const onSelectFile = vi.fn()
    const user = userEvent.setup()
    renderList(FILES, { onSelectFile })

    screen.getAllByTestId('file-list-row')[0].focus()
    await user.keyboard('{ArrowDown}')
    expect(onSelectFile).not.toHaveBeenCalled()
  })

  it('does not walk past either end of the list', async () => {
    const user = userEvent.setup()
    renderList()

    const rows = screen.getAllByTestId('file-list-row')
    rows[0].focus()
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(rows[0])
  })

  it('carries only one tab stop, so the list is one step in the page order', () => {
    renderList()
    const rows = screen.getAllByTestId('file-list-row')
    expect(rows[0]).toHaveAttribute('tabindex', '0')
    expect(rows[1]).toHaveAttribute('tabindex', '-1')
  })

  it('marks the open document as selected', () => {
    renderList(FILES, { selectedFileId: 'Plan_2.pdf' })
    const selected = screen.getAllByTestId('file-list-row').filter((row) => row.getAttribute('aria-selected') === 'true')
    expect(selected).toHaveLength(1)
  })

  it('keeps the tab stop on the row the reader walked to', async () => {
    const user = userEvent.setup()
    renderList()

    const rows = screen.getAllByTestId('file-list-row')
    rows[0].focus()
    await user.keyboard('{ArrowDown}{ArrowDown}')

    expect(rows[2]).toHaveAttribute('tabindex', '0')
    expect(rows[0]).toHaveAttribute('tabindex', '-1')
  })

  it('jumps to either end of the list with Home and End', async () => {
    const user = userEvent.setup()
    renderList()

    const rows = screen.getAllByTestId('file-list-row')
    rows[0].focus()
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(rows[2])

    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(rows[0])
  })

  describe('as a ranked semantic result set', () => {
    const HITS = [
      { ...doc('Statik.pdf', { createdAt: '2026-06-09T09:00:00Z' }), snippet: 'Lastannahmen', page: 4, rank: 2 },
      { ...doc('Flucht.pdf', { createdAt: '2026-06-01T09:00:00Z' }), snippet: 'Fluchtwegbreite', page: 2, rank: 1 },
    ]

    it('keeps the ranking instead of re-sorting by upload date', () => {
      renderList(HITS, { semantic: true })
      expect(rowNames()).toEqual(['Flucht.pdf', 'Statik.pdf'])
      expect(screen.queryByTestId('file-list-relevance')).toBeNull()
    })

    it('shows the rank once another column orders the rows', async () => {
      const user = userEvent.setup()
      renderList(HITS, { semantic: true })
      await user.click(screen.getByRole('button', { name: /^name/i }))
      expect(screen.getAllByTestId('file-list-relevance').length).toBeGreaterThan(0)
    })

    it('brings the ranking back from its column once another column orders the rows', async () => {
      const user = userEvent.setup()
      renderList(HITS, { semantic: true })
      expect(screen.queryByRole('button', { name: /relevance/i })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /^name/i }))
      await user.click(screen.getByRole('button', { name: /relevance/i }))
      expect(rowNames()).toEqual(['Flucht.pdf', 'Statik.pdf'])
    })
  })

  it('lists a renamed document under its new name', () => {
    render(
      <FileListView
        files={[doc('plan.pdf', { displayName: 'Einreichplan EG.pdf' })]}
        selectedFileId={null}
        onSelectFile={vi.fn()}
      />
    )

    expect(screen.getByText('Einreichplan EG.pdf')).toBeInTheDocument()
    expect(screen.queryByText('plan.pdf')).not.toBeInTheDocument()
  })

  it('lists an E-Mail-Verlauf by its name and its mails, without a format or a Freigabe', () => {
    renderList([
      doc('Stellplatznachweis.md', {
        contentType: 'text/markdown',
        tags: ['correspondence'],
        versionCount: 3,
        versionState: 'published',
        mailThread: { entryCount: 3, lastEntryAt: '2026-10-14T07:12:00Z' },
      }),
    ])
    const row = screen.getByTestId('file-list-row')
    expect(row).toHaveTextContent('Stellplatznachweis')
    expect(row).not.toHaveTextContent('.md')
    expect(within(row).getByTestId('file-list-mail-thread')).toBeInTheDocument()
    expect(within(row).getByTestId('mail-thread-file-facts')).toHaveTextContent(/^3 mails · last /)
    expect(within(row).getByTestId('file-list-meta')).toHaveTextContent(/^3 mails · last .+ · /)
    expect(within(row).queryByTestId('document-version-badge')).not.toBeInTheDocument()
  })

  describe('Freigabe column — bulk state where bulk work happens', () => {
    it('names the approval state beside the ingestion status, in the card’s words', () => {
      renderList([doc('Plan.pdf', { versionState: 'in_review', versionCount: 2 })])

      expect(screen.getByText('Approval')).toBeInTheDocument()
      expect(screen.getByTestId('document-version-badge')).toHaveTextContent('In review')
    })

    it('has no Status column: what is in progress stands after the name, where „4 offen“ stands too', () => {
      renderList([doc('Plan.pdf', { status: 'success' }), doc('Energieausweis.pdf', { status: 'processing' })])

      expect(screen.queryByRole('columnheader', { name: /status/i })).not.toBeInTheDocument()
      const row = screen.getAllByTestId('file-list-row').find((candidate) => within(candidate).queryByText('Energieausweis.pdf'))!
      expect(within(row).getByText('Reading')).toBeInTheDocument()
    })
  })
})

describe('FileListView — the plan’s Index and who has it', () => {
  const ANNA = { userId: 'u1', name: 'Anna Erste', email: null, profilePictureUrl: null }

  it('shows the printed Index and the person responsible on the row, and a dash where there is none', () => {
    renderList([
      doc('Grundriss.pdf', { revisionFacts: { revision: 'Index C' }, assignees: [ANNA] }),
      doc('Notiz.pdf', { createdAt: '2026-05-01T09:00:00Z' }),
    ])
    expect(screen.getByRole('columnheader', { name: 'Index' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Responsible' })).toBeInTheDocument()
    expect(screen.getAllByTestId('file-list-index').map((cell) => cell.textContent)).toEqual(['C', '—'])
    const [drawing, note] = screen.getAllByTestId('file-list-responsible')
    expect(within(drawing).getByText('Anna Erste')).toBeInTheDocument()
    expect(note).toHaveTextContent('—')
  })

  it('has neither column where no document says it', () => {
    renderList()
    expect(screen.queryByRole('columnheader', { name: 'Index' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Responsible' })).not.toBeInTheDocument()
  })

  it('says both, and the approval, on a narrow list’s second line', () => {
    renderList([doc('Grundriss.pdf', { revisionFacts: { revision: 'C' }, versionState: 'in_review', versionCount: 2, assignees: [ANNA] })])
    const line = screen.getByTestId('file-list-meta')
    expect(line).toHaveTextContent(/^Index C · In review · /)
    expect(within(line.parentElement!).getByText('Anna Erste')).toBeInTheDocument()
  })

  it('marks after its name, in place of its other facts, that the office’s server has something newer, with no column to carry it', () => {
    const newer = new Map([['S-101_D.pdf', { documentId: 'S-101_D.pdf', name: 'S-101_D.pdf', path: '/server/Lindengasse/S-101_E.pdf', modified: '2026-12-21T08:00:00.000Z', isNextIndex: true }]])
    render(
      <NewerOnServerProvider newer={newer} linked>
        <FileListView files={[doc('S-101_D.pdf'), doc('S-102_A.pdf')]} selectedFileId={null} onSelectFile={vi.fn()} />
      </NewerOnServerProvider>
    )
    const [marked, plain] = screen.getAllByTestId('file-list-row')
    expect(within(marked).getAllByTestId('newer-on-server')).toHaveLength(1)
    expect(within(marked).getByTestId('newer-on-server')).toHaveAccessibleName(/^Newer on the office server.*S-101_E\.pdf/)
    expect(within(marked).queryByTestId('file-list-meta')).toBeNull()
    expect(within(plain).queryByTestId('newer-on-server')).toBeNull()
    expect(within(plain).getByTestId('file-list-meta')).toBeInTheDocument()
  })

  it('names one time for a model that is copied by itself: when its current version came', () => {
    renderList([doc('Haus 2.ifc', { fileSize: 300, modelCopy: copyOf({ kind: 'on', since: '2026-06-01T08:00:00Z' }) })])
    expect(screen.getByTestId('file-list-meta')).toHaveTextContent(/^300 B$/)
    expect(screen.getByText(/^Current version: .+, Anna Berger · from Archicad$/)).toBeInTheDocument()
    expect(screen.getByText('Haus')).toBeInTheDocument()
    expect(screen.queryByText('Haus 2.ifc')).not.toBeInTheDocument()
  })

  it('calls the copy the last one, not the current one, once copying is off, and never says somebody released it', () => {
    const paused = copyOf({ kind: 'paused', since: '2026-06-03T12:51:00Z', by: 'Anna Berger' })
    renderList([doc('Haus 2.ifc', { versionState: 'published', versionCount: 3, modelCopy: paused })])
    expect(screen.getByText(/^Last version: .+, Anna Berger · Copying switched off .+, Anna Berger$/)).toBeInTheDocument()
    expect(screen.queryByText('Current')).not.toBeInTheDocument()
  })

  it('says no approval of a copy even where the approval column stands for the files beside it', () => {
    const copy = copyOf({ kind: 'on', since: '2026-06-01T08:00:00Z' })
    renderList([
      doc('Haus 2.ifc', { id: 'copy', versionState: 'published', versionCount: 3, modelCopy: copy }),
      doc('Plan.pdf', { id: 'plan', versionState: 'draft', versionCount: 2 }),
    ])
    expect(screen.getAllByText('Draft').length).toBeGreaterThan(0)
    expect(screen.queryByText('Current')).not.toBeInTheDocument()
  })

  it('lets the current drawing stand out from the one it replaced', () => {
    const supersededBy = { id: 'new', filename: 'Grundriss_C.pdf' }
    renderList([
      doc('Grundriss_C.pdf', { id: 'new', revisionFacts: { revision: 'C' } }),
      doc('Grundriss_B.pdf', {
        createdAt: '2026-05-01T09:00:00Z',
        revisionFacts: { revision: 'B' },
        revision: { supersededBy, supersedes: [], suggestion: null, changeSummary: null },
      }),
    ])
    const [current, older] = screen.getAllByTestId('file-list-index')
    expect(current).toHaveClass('text-foreground', 'font-medium')
    expect(older).toHaveClass('text-muted-foreground')
    expect(older).not.toHaveClass('font-medium')
    expect(screen.getAllByTestId('file-list-meta')[1]).toHaveTextContent(/^Index B · Older revision · /)
  })
})

describe('FileListView — Fassungen', () => {
  it('shows the count of a document with older Fassungen on its row', () => {
    renderList([
      doc('Gutachten_v3.pdf', {
        revision: {
          supersededBy: null,
          supersedes: [{ id: 'v1', filename: 'Gutachten_v1.pdf' }],
          suggestion: null,
          changeSummary: null,
          history: [{ id: 'v1', filename: 'Gutachten_v1.pdf', createdAt: null, changeSummary: null }],
        },
      }),
      doc('Lageplan.pdf'),
    ])

    const rows = screen.getAllByTestId('file-list-row')
    const withHistory = rows.find((row) => within(row).queryByText('Gutachten_v3.pdf'))!
    const plain = rows.find((row) => within(row).queryByText('Lageplan.pdf'))!
    const count = within(withHistory).getByTestId('revision-count')
    expect(count).toHaveTextContent('2 revisions')
    expect(count.parentElement).toHaveTextContent('Gutachten_v3.pdf')
    expect(within(withHistory).queryByTestId('file-list-approval-empty')).not.toBeInTheDocument()
    expect(within(plain).queryByTestId('revision-count')).not.toBeInTheDocument()
  })

  it('marks an older Fassung with one badge naming what replaced it, never „Replaced" beside it', () => {
    renderList([
      doc('Gutachten_v1.pdf', {
        versionState: 'superseded',
        versionCount: 2,
        revision: {
          supersededBy: { id: 'v3', filename: 'Gutachten_v3.pdf' },
          supersedes: [],
          suggestion: null,
          changeSummary: null,
        },
      }),
    ])

    const row = screen.getByTestId('file-list-row')
    const badge = within(row).getByTestId('revision-badge')
    expect(badge).toHaveTextContent('Older revision')
    expect(badge).toHaveAttribute('title', 'Replaced by “Gutachten_v3.pdf”')
    expect(within(row).queryByTestId('document-version-badge')).not.toBeInTheDocument()
    expect(within(row).queryByText(/^Replaced$|^Superseded$/)).not.toBeInTheDocument()
    expect(within(row).queryByTestId('revision-count')).not.toBeInTheDocument()
  })
})

describe('FileListView — folders in the arrow-key chain', () => {
  const FOLDERS: FolderItem[] = [
    { id: 'f-plans', parentId: null, name: 'Pläne', path: 'Pläne' },
    { id: 'f-mail', parentId: null, name: 'Korrespondenz', path: 'Korrespondenz' },
  ]
  const renderWithFolders = (onOpen = vi.fn(), onSelectFile = vi.fn()) =>
    render(
      <FileListView
        files={FILES}
        selectedFileId={null}
        onSelectFile={onSelectFile}
        folderRows={FOLDERS.map((folder) => (
          <FolderRow key={folder.id} folder={folder} itemCount={2} onOpen={onOpen} onRenameFolder={vi.fn()} actions={null} editing={false} onEditingChange={vi.fn()} />
        ))}
      />
    )
  const folderRow = (id: string) => screen.getByTestId(`folder-row-${id}`)

  it('walks up from the first file into the folder rows above it', async () => {
    const user = userEvent.setup()
    renderWithFolders()

    screen.getAllByTestId('file-list-row')[0].focus()
    await user.keyboard('{ArrowUp}')
    expect(folderRow('f-mail')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(folderRow('f-plans')).toHaveFocus()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(screen.getAllByTestId('file-list-row')[0]).toHaveFocus()
  })

  it('puts the one tab stop on the first folder, and the folder’s own button out of the Tab order', () => {
    renderWithFolders()

    expect(folderRow('f-plans')).toHaveAttribute('tabindex', '0')
    expect(folderRow('f-mail')).toHaveAttribute('tabindex', '-1')
    expect(screen.getAllByTestId('file-list-row')[0]).toHaveAttribute('tabindex', '-1')
    expect(within(folderRow('f-plans')).getByRole('button', { name: /Pläne/ })).toHaveAttribute('tabindex', '-1')
  })

  it('opens a folder row with Enter', async () => {
    const onOpen = vi.fn()
    const user = userEvent.setup()
    renderWithFolders(onOpen)

    folderRow('f-mail').focus()
    await user.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledWith('f-mail')
  })

  it('jumps to the first folder with Home', async () => {
    const user = userEvent.setup()
    renderWithFolders()

    screen.getAllByTestId('file-list-row')[2].focus()
    await user.keyboard('{Home}')
    expect(folderRow('f-plans')).toHaveFocus()
  })
})

describe('a page in the list', () => {
  const page = (overrides: Partial<FileItem> = {}) => doc('Baubesprechung 12.md', { contentType: 'text/markdown', authoredBy: 'user', ...overrides })

  it('goes by its title, with the page glyph and the word for it in place of the format and the size', () => {
    renderList([page()])
    expect(rowNames()).toEqual(['Baubesprechung 12'])
    const row = screen.getByTestId('file-list-row')
    expect(within(row).getByTestId('file-list-page')).toBeInTheDocument()
    expect(within(row).getByTestId('file-list-meta')).toHaveTextContent(/^Page/)
    expect(row).not.toHaveTextContent(/\bMD\b|\.md/)
  })

  it('goes by the title it was given later', () => {
    renderList([page({ displayName: 'Jour fixe.md' })])
    expect(rowNames()).toEqual(['Jour fixe'])
  })

  it('says which page it lies in, when it was last written in, and nothing of being filed or its size', () => {
    renderList([
      page({
        status: 'stored',
        createdAt: '2026-01-05T09:00:00Z',
        editedAt: '2026-06-03T09:00:00Z',
        fileSize: 2_000,
        pageFacts: { parent: { id: 'p-1', title: 'Handbuch' }, icon: null, editedAt: '2026-06-03T09:00:00Z', editedBy: 'Anna Berger' },
      }),
    ])
    const row = screen.getByTestId('file-list-row')
    expect(within(row).getByTestId('file-list-in-page')).toHaveTextContent('In “Handbuch”')
    expect(within(row).queryByText('Filed')).not.toBeInTheDocument()
    expect(row).not.toHaveTextContent(/\d\s?kB/i)
    expect(row.querySelector('time')).toHaveAttribute('datetime', '2026-06-03T09:00:00Z')
  })

  it('gives a Markdown file of the agent its title, and leaves it a file', () => {
    renderList([page({ authoredBy: 'agent' })])
    expect(rowNames()).toEqual(['Baubesprechung 12'])
    expect(screen.queryByTestId('file-list-page')).not.toBeInTheDocument()
  })
})
