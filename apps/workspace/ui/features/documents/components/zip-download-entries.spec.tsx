import { describe, expect, it, vi } from 'vitest'
import type { SelectionKey } from '../lib/selection-key'
import userEvent from '@testing-library/user-event'
import { render, renderHook, screen } from '@/test-utils'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { folderActionEntries, type FolderActionLabels } from './folder-action-entries'
import { SelectionBar } from './selection-bar'
import { useSelectionGroup } from './selection-group'
import type { DocumentSelection } from '../hooks/use-document-selection'

const LABELS: FolderActionLabels = {
  open: 'Open',
  newInside: 'New folder',
  rename: 'Rename',
  move: 'Move',
  delete: 'Delete',
  allFiles: 'All files',
  readOnly: 'Read only',
  downloadZip: 'Download as ZIP',
}

const FOLDER = { id: 'f1', name: 'Pläne', parentId: null }

const item = (entries: readonly ActionMenuEntry[], id: string) =>
  entries.find((entry): entry is Extract<ActionMenuEntry, { type: 'item' }> => entry.type === 'item' && entry.id === id)

describe('the folder menu', () => {
  const base = { folder: FOLDER, labels: LABELS, onOpen: vi.fn(), onRename: vi.fn(), onDelete: vi.fn() }

  it('offers „Als ZIP herunterladen“, labelled for PostHog, and starts it for this folder', () => {
    const onDownloadZip = vi.fn()
    const entry = item(folderActionEntries({ ...base, onDownloadZip }), 'download-zip')
    expect(entry).toMatchObject({ label: 'Download as ZIP', attr: 'folder-zip-download', testId: 'folder-action-download-zip-f1' })
    entry?.onSelect?.()
    expect(onDownloadZip).toHaveBeenCalledTimes(1)
  })

  it('offers it on a folder the reader may only read', () => {
    expect(item(folderActionEntries({ ...base, readOnly: true, onDownloadZip: vi.fn() }), 'download-zip')).toBeDefined()
  })

  it('leaves it out where the shelf gives no ZIP', () => {
    expect(item(folderActionEntries(base), 'download-zip')).toBeUndefined()
  })
})

describe('the selection bar', () => {
  const props = { count: 2, total: 5, canMove: true, onSelectAll: vi.fn(), onMove: vi.fn(), onDone: vi.fn() }

  it('offers the ZIP as a press and, for a phone, in its overflow', async () => {
    const user = userEvent.setup()
    const onDownloadZip = vi.fn()
    render(<SelectionBar {...props} onDownloadZip={onDownloadZip} />)
    expect(screen.getByTestId('selection-download-zip')).toHaveTextContent('Download as ZIP')
    expect(screen.getByTestId('selection-download-zip')).toHaveAttribute('data-attr', 'document-zip-download')
    await user.click(screen.getByTestId('selection-download-zip'))
    await user.click(screen.getByTestId('selection-more'))
    await user.click(await screen.findByTestId('selection-more-download-zip'))
    expect(onDownloadZip).toHaveBeenCalledTimes(2)
  })

  it('cannot zip nothing, and shows no ZIP where none is offered', () => {
    const { rerender } = render(<SelectionBar {...props} count={0} onDownloadZip={vi.fn()} />)
    expect(screen.getByTestId('selection-download-zip')).toBeDisabled()
    rerender(<SelectionBar {...props} />)
    expect(screen.queryByTestId('selection-download-zip')).not.toBeInTheDocument()
    expect(screen.queryByTestId('selection-more')).not.toBeInTheDocument()
  })
})

describe('the selection’s right-click menu', () => {
  const selection: DocumentSelection = {
    active: true,
    selectedKeys: new Set(['document:b', 'folder:f', 'document:a']),
    start: vi.fn(),
    toggle: vi.fn(),
    set: vi.fn(),
    replace: vi.fn(),
    exit: vi.fn(),
  }
  const options = {
    selection,
    pickable: ['folder:f', 'document:a', 'document:b', 'document:c'] as SelectionKey[],
    destinations: [],
    currentFolderId: null,
    dropInFolder: vi.fn(async () => undefined),
    moveItems: vi.fn(async () => 0),
    copyItems: vi.fn(async () => 0),
    reloadSummary: vi.fn(),
    scope: 'files' as const,
    binMany: vi.fn(async () => undefined),
  }

  it('offers „Als ZIP herunterladen“ for the picked files and folders, in the order they are listed', () => {
    const downloadZip = vi.fn()
    const { result } = renderHook(() => useSelectionGroup({ ...options, downloadZip }))
    const entry = item(result.current.selectionMenu?.entries ?? [], 'selection-download-zip')
    expect(entry).toMatchObject({ label: 'Download as ZIP', attr: 'document-zip-download' })
    entry?.onSelect?.()
    result.current.downloadSelection?.()
    expect(downloadZip.mock.calls).toEqual([[['a', 'b'], ['f']], [['a', 'b'], ['f']]])
  })

  it('leaves it out where the shelf gives no ZIP', () => {
    const { result } = renderHook(() => useSelectionGroup(options))
    expect(item(result.current.selectionMenu?.entries ?? [], 'selection-download-zip')).toBeUndefined()
    expect(result.current.downloadSelection).toBeUndefined()
  })
})
