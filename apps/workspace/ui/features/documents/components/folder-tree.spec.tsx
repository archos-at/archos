import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOBILE_LAYOUT_QUERY } from '@/hooks/use-is-mobile'
import { DOCUMENT_DRAG_TYPE, FOLDER_DRAG_TYPE, SPRING_OPEN_MS } from '../hooks/use-document-drag'
import type { FolderItem } from '../file-types'
import type { FolderNavigation } from '../lib/file-browser-contract'
import { FolderTree } from './folder-tree'
import { FolderTreeColumn, FolderTreeToggle } from './folder-tree-column'
import { useFolderTreeShown } from '../hooks/use-folder-tree-state'

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: toastError, success: vi.fn() } }))

const FOLDERS: FolderItem[] = [
  { id: 'v', parentId: null, name: 'Verträge', path: 'Verträge' },
  { id: 'a', parentId: null, name: 'Archiv', path: 'Archiv', access: 'read' },
  { id: 'p', parentId: null, name: 'Planung', path: 'Planung' },
  { id: 'p10', parentId: 'p', name: 'Plan 10', path: 'Planung/Plan 10' },
  { id: 'p2', parentId: 'p', name: 'Plan 2', path: 'Planung/Plan 2' },
  { id: 'd', parentId: 'p2', name: 'Details', path: 'Planung/Plan 2/Details' },
]

const SHELF = 'project:demo'

function nav(overrides: Partial<FolderNavigation> = {}): FolderNavigation {
  return {
    folders: FOLDERS,
    currentFolderId: null,
    onNavigate: vi.fn(),
    onCreateFolder: vi.fn(async () => true),
    onRenameFolder: vi.fn(async () => true),
    onDeleteFolder: vi.fn(async () => true),
    ...overrides,
  }
}

function renderTree(overrides: Partial<FolderNavigation> = {}) {
  const folderNav = nav(overrides)
  const drops = { onDropDocument: vi.fn(), onDropFolder: vi.fn(), onDropFiles: vi.fn(), onFileAim: vi.fn() }
  const view = render(<FolderTree folderNav={folderNav} shelfKey={SHELF} {...drops} />)
  return { folderNav, drops, ...view }
}

const rowNames = () => screen.getAllByRole('treeitem').map((item) => item.getAttribute('title'))
const row = (id: string) => screen.getByTestId(`folder-tree-row-${id}`)

function viewport(mobile: boolean): void {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === MOBILE_LAYOUT_QUERY ? mobile : false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList
  )
}

beforeEach(() => {
  window.localStorage.clear()
  toastError.mockReset()
})
afterEach(() => vi.restoreAllMocks())

describe('the folder tree', () => {
  it('lists „All Files“ first, then the folders in natural name order, collapsed', () => {
    renderTree()
    expect(rowNames()).toEqual(['All Files', 'Archiv', 'Planung', 'Verträge'])
    expect(row('root')).toHaveAttribute('aria-level', '1')
    expect(row('p')).toHaveAttribute('aria-level', '2')
    expect(row('p')).toHaveAttribute('aria-expanded', 'false')
    expect(row('a')).not.toHaveAttribute('aria-expanded')
  })

  it('marks the open folder as current and expands its ancestors', async () => {
    renderTree({ currentFolderId: 'd' })
    await waitFor(() => expect(rowNames()).toEqual(['All Files', 'Archiv', 'Planung', 'Plan 2', 'Details', 'Plan 10', 'Verträge']))
    expect(row('d')).toHaveAttribute('aria-selected', 'true')
    expect(row('d')).toHaveAttribute('aria-current', 'page')
    expect(row('d')).toHaveAttribute('aria-level', '4')
    expect(row('root')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('tree').querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    expect(row('d')).toHaveAttribute('tabindex', '0')
  })

  it('opens a folder on click and expands it from its chevron without opening it', () => {
    const { folderNav } = renderTree()
    fireEvent.click(row('a'))
    expect(folderNav.onNavigate).toHaveBeenCalledWith('a')

    fireEvent.click(row('p').querySelector('[data-attr="files-tree-expand"]')!)
    expect(row('p')).toHaveAttribute('aria-expanded', 'true')
    expect(folderNav.onNavigate).toHaveBeenCalledTimes(1)
  })

  it('remembers what was expanded per shelf', () => {
    const { unmount } = renderTree()
    fireEvent.click(row('p').querySelector('[data-attr="files-tree-expand"]')!)
    expect(JSON.parse(window.localStorage.getItem(`files.tree.expanded:${SHELF}`) ?? '[]')).toEqual(['p'])
    unmount()

    renderTree()
    expect(rowNames()).toContain('Plan 2')
    render(<FolderTree folderNav={nav()} shelfKey="project:other" />)
    expect(screen.getAllByTestId('folder-tree-row-p')[1]).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('the folder tree and the keyboard', () => {
  it('moves with the arrows, expands and collapses, jumps with Home and End, opens with Enter', async () => {
    const user = userEvent.setup()
    const { folderNav } = renderTree()
    await user.tab()
    expect(row('root')).toHaveFocus()

    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(row('p')).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(row('p')).toHaveAttribute('aria-expanded', 'true')
    expect(row('p')).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(row('p2')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(row('p')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(row('p')).toHaveAttribute('aria-expanded', 'false')
    await user.keyboard('{End}')
    expect(row('v')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(row('p')).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(folderNav.onNavigate).toHaveBeenCalledWith('p')
    await user.keyboard('{Home}')
    expect(row('root')).toHaveFocus()
    expect(screen.getByRole('tree').querySelectorAll('[tabindex="0"]')).toHaveLength(1)
  })

  it('is one tab stop: Tab leaves the tree', async () => {
    const user = userEvent.setup()
    render(
      <>
        <FolderTree folderNav={nav()} shelfKey={SHELF} />
        <button type="button">after</button>
      </>
    )
    await user.tab()
    await user.tab()
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus()
  })
})

describe('a tree row as a drop target', () => {
  const documentDrag = () => ({ types: [DOCUMENT_DRAG_TYPE], getData: (type: string) => (type === DOCUMENT_DRAG_TYPE ? 'd1' : ''), dropEffect: 'none' })
  const folderDrag = (id: string) => ({
    types: [FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:${id}`],
    getData: (type: string) => (type === FOLDER_DRAG_TYPE ? id : ''),
    dropEffect: 'none',
  })
  const plan = new File(['x'], 'Plan.pdf', { type: 'application/pdf' })
  const fileDrag = () => ({ types: ['Files'], files: [plan], items: [], dropEffect: 'none', getData: () => '' })

  it('moves a dropped document into the folder, and copies it with Alt', () => {
    const { drops } = renderTree()
    fireEvent.dragOver(row('p'), { dataTransfer: documentDrag() })
    expect(row('p')).toHaveAttribute('data-drop-over')
    fireEvent.drop(row('p'), { dataTransfer: documentDrag() })
    expect(drops.onDropDocument).toHaveBeenCalledWith(['document:d1'], 'p', 'move')
    const altDrop = createEvent.drop(row('root'), { dataTransfer: documentDrag() })
    Object.defineProperty(altDrop, 'altKey', { value: true })
    fireEvent(row('root'), altDrop)
    expect(drops.onDropDocument).toHaveBeenLastCalledWith(['document:d1'], null, 'copy')
  })

  it('moves a dropped folder through the folder move', () => {
    const { drops } = renderTree()
    fireEvent.drop(row('p'), { dataTransfer: folderDrag('v') })
    expect(drops.onDropFolder).toHaveBeenCalledWith('v', 'p')
  })

  it('uploads desktop files dropped on a row into that folder', async () => {
    const { drops } = renderTree()
    await act(async () => {
      fireEvent.drop(row('p'), { dataTransfer: fileDrag() })
    })
    await waitFor(() => expect(drops.onDropFiles).toHaveBeenCalledWith([plan], { truncated: false, unreadable: 0 }, 'p'))
  })

  it('refuses a drop on a folder the reader may only read, and says why', () => {
    const { drops } = renderTree()
    fireEvent.drop(row('a'), { dataTransfer: documentDrag() })
    expect(drops.onDropDocument).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Archiv'))
  })

  it('springs a collapsed folder open while a drag rests on it', () => {
    vi.useFakeTimers()
    try {
      renderTree()
      fireEvent.dragOver(row('p'), { dataTransfer: documentDrag() })
      act(() => {
        vi.advanceTimersByTime(SPRING_OPEN_MS)
      })
      expect(row('p')).toHaveAttribute('aria-expanded', 'true')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a tree row’s menu', () => {
  it('is the folder menu of a tile, on right click', async () => {
    const user = userEvent.setup()
    const { folderNav } = renderTree()
    await user.pointer({ keys: '[MouseRight]', target: row('p') })
    expect(await screen.findByTestId('folder-action-rename-p')).toBeInTheDocument()
    await user.click(screen.getByTestId('folder-action-open-p'))
    expect(folderNav.onNavigate).toHaveBeenCalledWith('p')
  })

  it('renames the folder in its row', async () => {
    const user = userEvent.setup()
    const { folderNav } = renderTree()
    await user.pointer({ keys: '[MouseRight]', target: row('v') })
    await user.click(await screen.findByTestId('folder-action-rename-v'))
    const input = await screen.findByTestId('folder-rename-input-v')
    await user.clear(input)
    await user.type(input, 'Verträge 2026{Enter}')
    expect(folderNav.onRenameFolder).toHaveBeenCalledWith('v', 'Verträge 2026')
    expect(folderNav.onNavigate).not.toHaveBeenCalled()
  })

  it('draws no buttons on the row: the menu is the right click alone', () => {
    renderTree()
    expect(within(row('p')).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByTestId('folder-actions-p')).not.toBeInTheDocument()
  })
})

function Shelf({ folders = FOLDERS }: { folders?: FolderItem[] }) {
  const [shown, setShown] = useFolderTreeShown()
  return (
    <>
      <FolderTreeToggle shown={shown} onShownChange={setShown} />
      <FolderTreeColumn shown={shown} folderNav={nav({ folders })} shelfKey={SHELF} />
    </>
  )
}

describe('the folder tree column', () => {
  it('is hidden on a first visit, shown after the toggle, and remembered across a reload', async () => {
    viewport(false)
    const user = userEvent.setup()
    const first = render(<Shelf />)
    expect(await screen.findByRole('button', { name: 'Show the folder sidebar' })).toBeInTheDocument()
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show the folder sidebar' }))
    expect(screen.getByRole('tree')).toBeInTheDocument()
    first.unmount()

    const reload = render(<Shelf />)
    expect(await screen.findByRole('tree')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide the folder sidebar' }))
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    reload.unmount()

    render(<Shelf />)
    await screen.findByRole('button', { name: 'Show the folder sidebar' })
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
  })

  it('is not there on a phone, nor its toggle', async () => {
    viewport(true)
    window.localStorage.setItem('files.tree.shown', 'shown')
    render(<Shelf />)
    await waitFor(() => expect(screen.queryByTestId('folder-tree-toggle')).not.toBeInTheDocument())
    expect(screen.queryByTestId('folder-tree-column')).not.toBeInTheDocument()
  })

  it('is not there on a shelf without folders', async () => {
    viewport(false)
    window.localStorage.setItem('files.tree.shown', 'shown')
    render(<Shelf folders={[]} />)
    await screen.findByTestId('folder-tree-toggle')
    expect(screen.queryByTestId('folder-tree-column')).not.toBeInTheDocument()
  })
})
