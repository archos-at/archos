import { describe, expect, it, vi } from 'vitest'
import type { SelectionKey } from '../../lib/selection-key'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { DocumentActionsTrigger, DocumentObjectMenu } from './document-object-menu'
import { SelectionMenuProvider } from './selection-menu'
import { READ_ONLY_DOCUMENT_ACTIONS, type DocumentActionKind } from './action-entries'
import { FileCard } from '../file-card'
import { RovingGrid } from '../file-grid'
import { FileListView } from '../file-list-view'
import { FolderCard } from '../folder-navigation'
import { FolderActionsTrigger, FolderObjectMenu } from '../folder-object-menu'
import type { FileItem } from '../../file-types'

function fileItem(id: string, filename: string, createdAt: string): FileItem {
  return {
    id,
    filename,
    displayName: null,
    fileSize: 1_000,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    createdAt,
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
  }
}

const FILES: FileItem[] = [
  fileItem('doc-1', 'Einreichplan_EG.pdf', '2026-06-03T09:00:00Z'),
  fileItem('doc-2', 'Schnitt_AA.pdf', '2026-06-02T09:00:00Z'),
]

function MenuList({ actions, picked }: { actions?: readonly DocumentActionKind[]; picked?: ReadonlySet<SelectionKey> }) {
  const list = (
    <FileListView
      files={FILES}
      selectedFileId={null}
      onSelectFile={() => undefined}
      renderActions={() => <DocumentActionsTrigger />}
      wrapRow={(file, row) => (
        <DocumentObjectMenu asChild document={file} scope="files" actions={actions}>
          {row}
        </DocumentObjectMenu>
      )}
    />
  )
  if (!picked) return list
  return <SelectionMenuProvider menu={{ ids: picked, entries: [] }}>{list}</SelectionMenuProvider>
}

const rowOf = (id: string): HTMLElement => {
  const row = screen.getAllByTestId('file-list-row').find((element) => element.dataset.fileId === id)
  if (!row) throw new Error(`no row ${id}`)
  return row
}

describe('DocumentObjectMenu — F2 and Delete on a focused row', () => {
  it('F2 opens the row’s rename dialog', async () => {
    const user = userEvent.setup()
    render(<MenuList />)

    rowOf('doc-2').focus()
    await user.keyboard('{F2}')

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('Schnitt_AA')
  })

  it('Delete opens the row’s delete dialog', async () => {
    const user = userEvent.setup()
    render(<MenuList />)

    rowOf('doc-1').focus()
    await user.keyboard('{Delete}')

    expect(await screen.findByTestId('document-delete-confirm')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent('Einreichplan_EG.pdf')
  })

  it('does nothing from a control inside the row, where the keys are the control’s', async () => {
    const user = userEvent.setup()
    render(<MenuList />)

    within(rowOf('doc-1')).getByTestId('document-actions-trigger').focus()
    await user.keyboard('{F2}{Delete}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('leaves two or more picked documents to the selection', async () => {
    const user = userEvent.setup()
    render(<MenuList picked={new Set<SelectionKey>(['document:doc-1', 'document:doc-2'])} />)

    rowOf('doc-1').focus()
    await user.keyboard('{Delete}{F2}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does nothing in a folder the reader may only read', async () => {
    const user = userEvent.setup()
    render(<MenuList actions={READ_ONLY_DOCUMENT_ACTIONS} />)

    rowOf('doc-1').focus()
    await user.keyboard('{F2}{Delete}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('DocumentObjectMenu — a read-only folder says so', () => {
  it('heads the menu with „Read only“ instead of silently dropping rename, move and delete', async () => {
    const user = userEvent.setup()
    render(<MenuList actions={READ_ONLY_DOCUMENT_ACTIONS} />)

    await user.click(within(rowOf('doc-1')).getByTestId('document-actions-trigger'))

    const items = await screen.findAllByRole('menuitem')
    expect(items[0]).toHaveTextContent('Read only')
    expect(items[0]).toHaveAttribute('data-disabled')
    expect(screen.queryByRole('menuitem', { name: /rename/i })).not.toBeInTheDocument()
  })
})

describe('DocumentObjectMenu — the ⋯ in the Tab order', () => {
  it('is reached from its own row and no other: one Tab to it, the next one out of the list', async () => {
    const user = userEvent.setup()
    render(
      <>
        <MenuList />
        <button type="button">after the list</button>
      </>
    )
    rowOf('doc-1').focus()
    await user.tab()
    expect(within(rowOf('doc-1')).getByTestId('document-actions-trigger')).toHaveFocus()
    await user.tab()
    expect(screen.getByText('after the list')).toHaveFocus()
  })

  it('follows its folder, and no other folder’s stands in the way', async () => {
    const user = userEvent.setup()
    const folders = ['Pläne', 'Bescheide'].map((name) => ({ id: name, parentId: null, name, path: name }))
    render(
      <>
        <RovingGrid>
          {folders.map((folder) => (
            <FolderObjectMenu key={folder.id} folder={folder} folders={folders} onOpen={vi.fn()} onRename={vi.fn()} onDelete={vi.fn()}>
              <FolderCard folder={folder} itemCount={1} onOpen={vi.fn()} onRenameFolder={vi.fn()} actions={<FolderActionsTrigger />} editing={false} onEditingChange={vi.fn()} />
            </FolderObjectMenu>
          ))}
        </RovingGrid>
        <button type="button">after the folders</button>
      </>
    )
    await user.tab()
    expect(document.activeElement).toHaveAttribute('data-roving-item', 'folder:Pläne')
    await user.tab()
    expect(screen.getByTestId('folder-actions-Pläne')).toHaveFocus()
    await user.tab()
    expect(screen.getByText('after the folders')).toHaveFocus()
  })

  it('follows a card in the grid instead of standing before it', async () => {
    const user = userEvent.setup()
    render(
      <>
        <RovingGrid>
          {FILES.map((file) => (
            <DocumentObjectMenu key={file.id} document={file} scope="files">
              <FileCard file={file} isSelected={false} onSelect={() => undefined} locale="en" actions={<DocumentActionsTrigger />} />
            </DocumentObjectMenu>
          ))}
        </RovingGrid>
        <button type="button">after the grid</button>
      </>
    )
    await user.tab()
    expect(screen.getAllByTestId('file-card')[0]).toHaveFocus()
    await user.tab()
    expect(screen.getAllByTestId('document-actions-trigger')[0]).toHaveFocus()
    await user.tab()
    expect(screen.getByText('after the grid')).toHaveFocus()
  })
})
