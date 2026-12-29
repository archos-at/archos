import { describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { FileBrowserPane, type FileBrowserSelection } from './file-browser-pane'
import { SelectionBar } from './selection-bar'
import { useFileSearch } from '../hooks/use-file-search'
import type { FileItem } from './project-file-workspace'

const file = (id: string, filename: string): FileItem => ({
  id,
  filename,
  displayName: null,
  fileSize: 1024,
  contentType: 'image/jpeg',
  status: 'completed',
  folderId: null,
  createdAt: '2026-01-01T00:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
})

const FILES = [file('p1', 'IMG_0001.jpg'), file('p2', 'IMG_0002.jpg'), file('p3', 'IMG_0003.jpg')]

const FOLDERS = [{ id: 'f1', name: 'Bestand', parentId: null, path: 'Bestand', createdAt: '2026-01-01T00:00:00Z' }]

function Pane({
  selection,
  onSelectFile = vi.fn(),
  onNavigate = vi.fn(),
  view = 'cards',
  folders = [],
}: {
  selection: FileBrowserSelection
  onSelectFile?: (id: string | null) => void
  onNavigate?: (id: string | null) => void
  view?: 'cards' | 'list'
  folders?: typeof FOLDERS
}) {
  const search = useFileSearch(undefined)
  return (
    <FileBrowserPane
      files={FILES}
      selectedFileId={null}
      onSelectFile={onSelectFile}
      isLoading={false}
      search={search}
      view={view}
      selection={selection}
      folderNav={{
        folders,
        currentFolderId: null,
        onNavigate,
        onCreateFolder: vi.fn(async () => true),
        onRenameFolder: vi.fn(async () => true),
        onDeleteFolder: vi.fn(async () => true),
      }}
    />
  )
}

describe('a card in selection mode', () => {
  it('toggles on a press and never opens the preview', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const onSelectFile = vi.fn()
    render(
      <Pane
        onSelectFile={onSelectFile}
        selection={{ active: true, selectedKeys: new Set(['document:p2']), onToggle }}
      />
    )

    const cards = screen.getAllByTestId('file-card')
    await user.click(cards[0]!)
    expect(onToggle).toHaveBeenCalledWith(expect.stringMatching(/^document:p\d$/))
    expect(onSelectFile).not.toHaveBeenCalled()
  })

  it('says which cards are picked, and offers no ⋯ while picking', () => {
    render(
      <Pane
        selection={{ active: true, selectedKeys: new Set(['document:p2']), onToggle: vi.fn() }}
      />
    )
    const pressed = screen.getAllByTestId('file-card').filter((card) => card.getAttribute('aria-pressed') === 'true')
    expect(pressed).toHaveLength(1)
    expect(within(pressed[0]!.parentElement!).getByTestId('file-card-check')).toHaveAttribute('data-checked')
    expect(screen.getAllByTestId('file-card-check')).toHaveLength(3)
  })
})

describe('a folder in selection mode', () => {
  it('carries the same mark as a file, and a press toggles it instead of opening it', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const onNavigate = vi.fn()
    render(<Pane folders={FOLDERS} onNavigate={onNavigate} selection={{ active: true, selectedKeys: new Set(['folder:f1']), onToggle }} />)
    expect(screen.getByTestId('folder-card-check')).toHaveAttribute('data-checked')
    await user.click(screen.getByRole('button', { name: /Bestand/ }))
    expect(onToggle).toHaveBeenCalledWith('folder:f1')
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('Ctrl-click on a folder selects it and does not open it', async () => {
    const user = userEvent.setup()
    const onReplace = vi.fn()
    const onNavigate = vi.fn()
    render(
      <Pane
        folders={FOLDERS}
        onNavigate={onNavigate}
        selection={{ active: true, selectedKeys: new Set(['document:p1']), onToggle: vi.fn(), onReplace }}
      />
    )
    await user.keyboard('{Control>}')
    await user.click(screen.getByRole('button', { name: /Bestand/ }))
    await user.keyboard('{/Control}')
    expect(onReplace).toHaveBeenLastCalledWith(['document:p1', 'folder:f1'])
    expect(onNavigate).not.toHaveBeenCalled()
  })
})

describe('a card outside selection mode', () => {
  it('opens on a press and carries no selection mark', async () => {
    const user = userEvent.setup()
    const onSelectFile = vi.fn()
    render(
      <Pane
        onSelectFile={onSelectFile}
        selection={{ active: false, selectedKeys: new Set(), onToggle: vi.fn(), onStart: vi.fn() }}
      />
    )
    expect(screen.queryByTestId('file-card-check')).not.toBeInTheDocument()
    await user.click(screen.getAllByTestId('file-card')[0]!)
    expect(onSelectFile).toHaveBeenCalledTimes(1)
  })
})

describe('a list row in selection mode', () => {
  it('shows a checkbox per row, toggles on a row press, and opens nothing', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const onSelectFile = vi.fn()
    render(
      <Pane
        view="list"
        onSelectFile={onSelectFile}
        selection={{ active: true, selectedKeys: new Set(['document:p1']), onToggle }}
      />
    )
    const checks = screen.getAllByTestId('file-list-check')
    expect(checks).toHaveLength(3)
    const rows = screen.getAllByTestId('file-list-row')
    await user.click(rows[1]!)
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onSelectFile).not.toHaveBeenCalled()
  })
})

describe('SelectionBar', () => {
  it('cannot move nothing, and „Alle" is spent once everything is picked', async () => {
    const onSelectAll = vi.fn()
    const { rerender } = render(
      <SelectionBar count={0} total={3} canMove onSelectAll={vi.fn()} onMove={vi.fn()} onDone={vi.fn()} />
    )
    expect(screen.getByTestId('selection-move')).toBeDisabled()
    screen.getByTestId('selection-all').focus()
    rerender(<SelectionBar count={3} total={3} canMove onSelectAll={onSelectAll} onMove={vi.fn()} onDone={vi.fn()} />)
    const all = screen.getByTestId('selection-all')
    expect(all).toHaveAttribute('aria-disabled', 'true')
    expect(all).toHaveFocus()
    await userEvent.click(all)
    expect(onSelectAll).not.toHaveBeenCalled()
  })

  it('ends on Escape from within, the way its × does', async () => {
    const onDone = vi.fn()
    render(<SelectionBar count={1} total={3} canMove onSelectAll={vi.fn()} onMove={vi.fn()} onDone={onDone} />)
    screen.getByTestId('selection-all').focus()
    await userEvent.keyboard('{Escape}')
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
