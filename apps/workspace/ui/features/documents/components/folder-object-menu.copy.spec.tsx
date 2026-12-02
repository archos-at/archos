import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import { folderActionEntries } from './folder-action-entries'
import { FolderObjectMenu } from './folder-object-menu'

const PLANS = { id: 'plans', name: 'Pläne', parentId: null }
const DRAFTS = { id: 'drafts', name: 'Entwürfe', parentId: 'plans' }
const SITE = { id: 'site', name: 'Baustelle', parentId: null }
const FOLDERS = [PLANS, DRAFTS, SITE]

function renderMenu(onCopy = vi.fn()) {
  render(
    <FolderObjectMenu folder={PLANS} folders={FOLDERS} onOpen={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onCopy={onCopy}>
      <div data-testid="tile">Pläne</div>
    </FolderObjectMenu>
  )
  return onCopy
}

describe('copying a folder from its menu', () => {
  it('duplicates it into its own parent', async () => {
    const user = userEvent.setup()
    const onCopy = renderMenu()
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-duplicate-plans'))
    expect(onCopy).toHaveBeenCalledWith(null)
  })

  it('copies it to a folder picked in the sheet, which offers nothing inside the folder itself', async () => {
    const user = userEvent.setup()
    const onCopy = renderMenu()
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-copy-to-plans'))
    expect(await screen.findByText('Copy “Pläne” to …')).toBeInTheDocument()
    expect(screen.queryByText(/Entwürfe/)).not.toBeInTheDocument()
    await user.click(await screen.findByText('Baustelle'))
    expect(onCopy).toHaveBeenCalledWith('site', 'Baustelle', undefined)
  })

  it('offers „Kopieren nach …“ on a folder the reader may only read, and „Duplizieren“ only where they may write', () => {
    const base = {
      folder: PLANS,
      labels: { open: 'Open', newInside: 'New', rename: 'Rename', move: 'Move', delete: 'Delete', allFiles: 'All', duplicate: 'Duplicate', copyTo: 'Copy to …' },
      onOpen: vi.fn(),
      onRename: vi.fn(),
      onDelete: vi.fn(),
      onDuplicate: vi.fn(),
      onPickCopyTarget: vi.fn(),
    }
    const ids = (readOnly: boolean) => folderActionEntries({ ...base, readOnly }).flatMap((entry) => (entry.type === 'item' ? [entry.id] : []))
    expect(ids(false)).toEqual(expect.arrayContaining(['copy-to', 'duplicate']))
    expect(ids(true)).toContain('copy-to')
    expect(ids(true)).not.toContain('duplicate')
    expect(folderActionEntries({ ...base, onDuplicate: undefined, onPickCopyTarget: undefined }).some((entry) => entry.type === 'item' && entry.id.includes('cop'))).toBe(false)
  })
})
