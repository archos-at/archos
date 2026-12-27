import { createEvent, fireEvent, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOBILE_LAYOUT_QUERY } from '@/hooks/use-is-mobile'
import { DOCUMENT_DRAG_TYPE } from '../hooks/use-document-drag'
import type { FolderItem } from '../file-types'
import type { FolderNavigation } from '../lib/file-browser-contract'
import { FolderTree } from './folder-tree'
import { FolderTreeColumn } from './folder-tree-column'
import { FilesHeaderControls } from './files-header-controls'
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

  it('refuses a drop on a folder the reader may only read, and says why', () => {
    const { drops } = renderTree()
    fireEvent.drop(row('a'), { dataTransfer: documentDrag() })
    expect(drops.onDropDocument).not.toHaveBeenCalled()
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Archiv'))
  })
})

describe('a tree row’s menu', () => {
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
})

function Shelf({ folders = FOLDERS }: { folders?: FolderItem[] }) {
  const [shown, setShown] = useFolderTreeShown()
  return (
    <>
      <FilesHeaderControls
        phone={false}
        view="list"
        onViewChange={vi.fn()}
        renderFilter={(anchored) => anchored?.anchor}
        search={{ value: '', onChange: vi.fn(), onSubmit: vi.fn(), onClear: vi.fn() }}
        tree={{ shown, onShownChange: setShown }}
      />
      <FolderTreeColumn shown={shown} folderNav={nav({ folders })} shelfKey={SHELF} />
    </>
  )
}

const pressTreeToggle = async (user: ReturnType<typeof userEvent.setup>, label: string) => {
  await user.click(screen.getByTestId('files-more'))
  const toggle = await screen.findByTestId('folder-tree-toggle')
  expect(toggle).toHaveTextContent(label)
  await user.click(toggle)
}

it('the icon buttons of the tool row are as high as the 32px buttons beside them', () => {
  render(
    <FilesHeaderControls
      phone={false}
      view="list"
      onViewChange={vi.fn()}
      renderFilter={(anchored) => anchored?.anchor}
      search={{ value: '', onChange: vi.fn(), onSubmit: vi.fn(), onClear: vi.fn() }}
      binHref="/bin"
    />
  )
  for (const id of ['files-open-bin', 'files-more']) expect(screen.getByTestId(id)).toHaveClass('size-8')
})

describe('the folder tree column', () => {
  it('is hidden on a first visit, shown from the menu, and remembered across a reload', async () => {
    viewport(false)
    const user = userEvent.setup()
    const first = render(<Shelf />)
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    await pressTreeToggle(user, 'Show the folder sidebar')
    expect(await screen.findByRole('tree')).toBeInTheDocument()
    first.unmount()

    const reload = render(<Shelf />)
    expect(await screen.findByRole('tree')).toBeInTheDocument()
    await pressTreeToggle(user, 'Hide the folder sidebar')
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    reload.unmount()

    render(<Shelf />)
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
  })

  it('is not there on a phone', async () => {
    viewport(true)
    window.localStorage.setItem('files.tree.shown', 'shown')
    render(<Shelf />)
    await waitFor(() => expect(screen.queryByTestId('folder-tree-column')).not.toBeInTheDocument())
  })

  it('is not there on a shelf without folders', () => {
    viewport(false)
    window.localStorage.setItem('files.tree.shown', 'shown')
    render(<Shelf folders={[]} />)
    expect(screen.queryByTestId('folder-tree-column')).not.toBeInTheDocument()
  })
})
