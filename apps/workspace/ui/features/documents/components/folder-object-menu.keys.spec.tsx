import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@/test-utils'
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
