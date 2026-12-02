import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { explorerLink } from '../lib/explorer-link'
import { folderActionEntries } from './folder-action-entries'
import { FolderObjectMenu } from './folder-object-menu'
import { FolderBreadcrumbRow, FolderCard } from './folder-navigation'
import { FolderRow } from './folder-table-row'
import type { FolderItem } from './project-file-workspace'

const PLANS: FolderItem = { id: 'plans', parentId: null, name: 'Pläne', path: 'Pläne' }
const DRAFTS: FolderItem = { id: 'drafts', parentId: 'plans', name: 'Entwürfe', path: 'Pläne/Entwürfe' }
const SITE: FolderItem = { id: 'site', parentId: 'drafts', name: 'Baustelle', path: 'Pläne/Entwürfe/Baustelle' }

const tile = () => ({
  itemCount: 2,
  onOpen: vi.fn(),
  onRenameFolder: vi.fn(async () => true),
  onDeleteFolder: vi.fn(async () => true),
})

let opened: MockInstance<typeof window.open>

beforeEach(() => {
  opened = vi.spyOn(window, 'open').mockImplementation(() => null)
  window.history.replaceState(null, '', '/app/projects/p1/files?folder=old&doc=d1&q=x')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('explorerLink', () => {
  it('keeps the shelf page and names only the folder', () => {
    expect(explorerLink('https://archos.test/app/office/archive?folder=a&q=x', { folderId: 'b' })).toBe(
      'https://archos.test/app/office/archive?folder=b'
    )
    expect(explorerLink('https://archos.test/app/me/files?doc=d', { folderId: null })).toBe('https://archos.test/app/me/files')
  })

  it('names the folder and the document for a file', () => {
    expect(explorerLink('https://archos.test/app/projects/p1/files', { folderId: 'f', documentId: 'd' })).toBe(
      'https://archos.test/app/projects/p1/files?folder=f&doc=d'
    )
  })
})

describe('a folder link from its menu', () => {
  const renderMenu = () =>
    render(
      <FolderObjectMenu folder={PLANS} folders={[PLANS]} onOpen={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()}>
        <div data-testid="tile">Pläne</div>
      </FolderObjectMenu>
    )

  it('copies the explorer URL of this shelf page with the folder named', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
    renderMenu()
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-copy-link-plans'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/app/projects/p1/files?folder=plans`))
  })

  it('opens the folder in a new tab', async () => {
    const user = userEvent.setup()
    renderMenu()
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-open-new-tab-plans'))
    expect(opened).toHaveBeenCalledWith(`${window.location.origin}/app/projects/p1/files?folder=plans`, '_blank', 'noopener')
  })

  it('offers both links on a folder the reader may only read', () => {
    const ids = folderActionEntries({
      folder: PLANS,
      labels: { open: 'Open', newInside: 'New', rename: 'Rename', move: 'Move', delete: 'Delete', allFiles: 'All', copyLink: 'Copy link', openNewTab: 'Open in new tab' },
      onOpen: vi.fn(),
      onRename: vi.fn(),
      onDelete: vi.fn(),
      onCopyLink: vi.fn(),
      onOpenNewTab: vi.fn(),
      readOnly: true,
    }).flatMap((entry) => (entry.type === 'item' ? [entry.id] : []))
    expect(ids).toEqual(['open', 'open-new-tab', 'copy-link', 'read-only'])
  })
})

describe('a middle click on a folder', () => {
  it('opens the tile in a new tab and leaves this tab where it is', () => {
    const props = tile()
    render(<FolderCard folder={PLANS} {...props} />)
    fireEvent(screen.getByTestId('folder-card-plans').querySelector('button[data-attr="files-open"]')!, new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(opened).toHaveBeenCalledWith(`${window.location.origin}/app/projects/p1/files?folder=plans`, '_blank', 'noopener')
    expect(props.onOpen).not.toHaveBeenCalled()
  })

  it('opens the row in a new tab, and a right click opens nothing', () => {
    const props = tile()
    render(<table><tbody><FolderRow folder={PLANS} {...props} /></tbody></table>)
    const button = screen.getByTestId('folder-row-plans').querySelector('button[data-attr="files-open"]')!
    fireEvent(button, new MouseEvent('auxclick', { bubbles: true, button: 2 }))
    expect(opened).not.toHaveBeenCalled()
    fireEvent(button, new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('opens a crumb in a new tab', () => {
    const onNavigate = vi.fn()
    render(<FolderBreadcrumbRow folders={[PLANS, DRAFTS, SITE]} currentFolderId="site" onNavigate={onNavigate} />)
    fireEvent(screen.getByTitle('Entwürfe'), new MouseEvent('auxclick', { bubbles: true, button: 1 }))
    expect(opened).toHaveBeenCalledWith(`${window.location.origin}/app/projects/p1/files?folder=drafts`, '_blank', 'noopener')
    expect(onNavigate).not.toHaveBeenCalled()
  })
})
