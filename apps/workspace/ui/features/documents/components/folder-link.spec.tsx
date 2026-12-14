import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen, waitFor } from '@/test-utils'
import { explorerLink } from '../lib/explorer-link'
import { folderActionEntries } from './folder-action-entries'
import { FolderObjectMenu } from './folder-object-menu'
import type { FolderItem } from './project-file-workspace'

const PLANS: FolderItem = { id: 'plans', parentId: null, name: 'Pläne', path: 'Pläne' }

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
      labels: { open: 'Open', newInside: 'New', rename: 'Rename', move: 'Move', delete: 'Delete', copyLink: 'Copy link', openNewTab: 'Open in new tab' },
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
