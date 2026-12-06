import { describe, expect, it } from 'vitest'
import type { SelectionKey } from '../../lib/selection-key'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { DocumentActionsTrigger, DocumentObjectMenu, DocumentSelectionMenuContext } from './document-object-menu'
import { READ_ONLY_DOCUMENT_ACTIONS, type DocumentActionKind } from './action-entries'
import { FileListView } from '../file-list-view'
import { FileCard } from '../file-card'
import { RovingGrid } from '../file-grid'
import type { FileItem } from '../../file-types'

function fileItem(id: string, filename: string, createdAt: string): FileItem {
  return {
    id,
    filename,
    displayName: null,
    fileSize: 1_000,
    contentType: 'application/pdf',
    status: 'ready',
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
  return <DocumentSelectionMenuContext.Provider value={{ ids: picked, entries: [] }}>{list}</DocumentSelectionMenuContext.Provider>
}

const rowOf = (id: string): HTMLElement => {
  const row = screen.getAllByTestId('file-list-row').find((element) => element.dataset.fileId === id)
  if (!row) throw new Error(`no row ${id}`)
  return row
}

describe('DocumentObjectMenu — focus comes back to the row', () => {
  it.each([
    ['delete', /delete/i],
    ['rename', /rename/i],
  ])('after the %s dialog opened from the ⋯ closes with Escape', async (_kind, item) => {
    const user = userEvent.setup()
    render(<MenuList />)

    within(rowOf('doc-2')).getByTestId('document-actions-trigger').focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: item }, { timeout: 5000 }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(rowOf('doc-2')).toHaveFocus())
  })

  it('after a card’s rename dialog, to the card', async () => {
    const user = userEvent.setup()
    render(
      <RovingGrid>
        {FILES.map((file) => (
          <DocumentObjectMenu key={file.id} document={file} scope="files">
            <FileCard file={file} isSelected={false} onSelect={() => undefined} locale="en" actions={<DocumentActionsTrigger />} />
          </DocumentObjectMenu>
        ))}
      </RovingGrid>
    )
    screen.getAllByTestId('file-card')[1]?.focus()
    await user.keyboard('{F2}')
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.getAllByTestId('file-card')[1]).toHaveFocus())
  })
})

describe('DocumentObjectMenu — moving one file through the folder picker', () => {
  it('opens the searchable picker from the ⋯ and gives focus back to the row on Escape', async () => {
    const user = userEvent.setup()
    render(
      <FileListView
        files={FILES}
        selectedFileId={null}
        onSelectFile={() => undefined}
        renderActions={() => <DocumentActionsTrigger />}
        wrapRow={(file, row) => (
          <DocumentObjectMenu asChild document={file} scope="files" folders={[{ id: 'f1', name: 'Statik', parentId: null }]}>
            {row}
          </DocumentObjectMenu>
        )}
      />
    )

    within(rowOf('doc-2')).getByTestId('document-actions-trigger').focus()
    await user.keyboard('{Enter}')
    await user.click(await screen.findByRole('menuitem', { name: /move/i }, { timeout: 5000 }))
    expect(await screen.findByTestId('folder-picker')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search folders' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(rowOf('doc-2')).toHaveFocus())
  })
})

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
