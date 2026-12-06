import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { FolderObjectMenu } from './folder-object-menu'

const FOLDER = { id: 'f1', name: 'Planung', parentId: null }

function renderFolder(readOnly = false) {
  const onRename = vi.fn()
  const onDelete = vi.fn()
  render(
    <FolderObjectMenu folder={FOLDER} folders={[FOLDER]} onOpen={vi.fn()} onRename={onRename} onDelete={onDelete} readOnly={readOnly}>
      <div tabIndex={0} data-roving-item="" data-testid="tile">
        Planung
        <input aria-label="name" />
      </div>
    </FolderObjectMenu>
  )
  return { onRename, onDelete }
}

describe('a focused folder and the keyboard', () => {
  it('F2 renames it and Delete deletes it, as for a file', () => {
    const { onRename, onDelete } = renderFolder()
    fireEvent.keyDown(screen.getByTestId('tile'), { key: 'F2' })
    fireEvent.keyDown(screen.getByTestId('tile'), { key: 'Delete' })
    expect(onRename).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('does nothing in a folder the reader may only read, nor from a control inside the tile', () => {
    const readOnly = renderFolder(true)
    fireEvent.keyDown(screen.getByTestId('tile'), { key: 'Delete' })
    expect(readOnly.onDelete).not.toHaveBeenCalled()
  })

  it('leaves a key typed into a field inside the tile alone', () => {
    const { onDelete } = renderFolder()
    fireEvent.keyDown(screen.getByLabelText('name'), { key: 'Delete' })
    expect(onDelete).not.toHaveBeenCalled()
  })
})

describe('moving one folder from its menu', () => {
  const SITE = { id: 'f2', name: 'Baustelle', parentId: null }

  function renderMovable(onMove = vi.fn(), canAcceptMove?: (target: string | null) => boolean) {
    render(
      <FolderObjectMenu folder={FOLDER} folders={[FOLDER, SITE]} onOpen={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()} onMove={onMove} canAcceptMove={canAcceptMove}>
        <div tabIndex={0} data-roving-item="folder:f1" data-testid="tile">
          Planung
        </div>
      </FolderObjectMenu>
    )
    return onMove
  }

  it('opens the searchable picker, never a submenu, and moves through the folder move', async () => {
    const user = userEvent.setup()
    const onMove = renderMovable()
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-move-f1'))

    expect(await screen.findByTestId('folder-picker')).toBeInTheDocument()
    expect(screen.queryByTestId('folder-picker-f1')).not.toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: 'Search folders' }), 'bau')
    await user.click(screen.getByTestId('folder-picker-f2'))
    expect(onMove).toHaveBeenCalledWith('f2', 'Baustelle')
  })

  it('refuses a destination the folder tree would not accept', async () => {
    const user = userEvent.setup()
    renderMovable(vi.fn(), (target) => target !== 'f2')
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-move-f1'))
    expect(await screen.findByTestId('folder-picker-f2')).toBeDisabled()
  })

  it('gives focus back to the folder when the picker closes with Escape', async () => {
    const user = userEvent.setup()
    renderMovable()
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('tile') })
    await user.click(await screen.findByTestId('folder-action-move-f1'))
    expect(await screen.findByTestId('folder-picker')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByTestId('folder-picker')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('tile')).toHaveFocus())
  })
})
