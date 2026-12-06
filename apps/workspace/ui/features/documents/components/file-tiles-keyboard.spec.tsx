import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { FileGrid, RovingGrid } from './file-grid'
import { FileCard } from './file-card'
import { FolderCard } from './folder-navigation'
import type { FileItem, FolderItem } from '../file-types'

const doc = (id: string, overrides: Partial<FileItem> = {}): FileItem => ({
  id,
  filename: `${id}.pdf`,
  displayName: null,
  fileSize: 1_000,
  contentType: 'application/pdf',
  status: 'ready',
  folderId: null,
  createdAt: '2026-06-01T09:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
  ...overrides,
})

const FOLDERS: FolderItem[] = [
  { id: 'f-plans', parentId: null, name: 'Pläne', path: 'Pläne' },
  { id: 'f-mail', parentId: null, name: 'Korrespondenz', path: 'Korrespondenz' },
]
const FILES = ['a', 'b', 'c', 'd', 'e'].map((id) => doc(id))

function placeOnGrid(elements: HTMLElement[], columns: number, top = 0): void {
  elements.forEach((element, index) => {
    const left = (index % columns) * 200
    const y = top + Math.floor(index / columns) * 150
    element.getBoundingClientRect = () => ({ left, top: y, width: 180, height: 130, right: left + 180, bottom: y + 130, x: left, y, toJSON: () => ({}) })
  })
}

function renderLevel(onOpen = vi.fn()) {
  render(
    <RovingGrid>
      <FileGrid>
        {FOLDERS.map((folder) => (
          <FolderCard key={folder.id} folder={folder} itemCount={1} onOpen={onOpen} onRenameFolder={vi.fn()} onDeleteFolder={vi.fn()} />
        ))}
      </FileGrid>
      <FileGrid>
        {FILES.map((file) => (
          <FileCard key={file.id} file={file} isSelected={false} onSelect={vi.fn()} locale="en" />
        ))}
      </FileGrid>
    </RovingGrid>
  )
  const folders = FOLDERS.map((folder) => {
    const open = screen.getByTestId(`folder-card-${folder.id}`).querySelector<HTMLElement>('[data-attr="files-open"]')
    if (!open) throw new Error(`no open button on ${folder.id}`)
    return open
  })
  const cards = screen.getAllByTestId('file-card')
  placeOnGrid(folders, 3)
  placeOnGrid(cards, 3, 200)
  return { folders, cards }
}

describe('RovingGrid — the card grid walks with the arrow keys', () => {
  it('carries one tab stop for the whole level, on its first tile', () => {
    const { folders, cards } = renderLevel()

    expect(folders[0]).toHaveAttribute('tabindex', '0')
    expect(folders[1]).toHaveAttribute('tabindex', '-1')
    cards.forEach((card) => expect(card).toHaveAttribute('tabindex', '-1'))
  })

  it('moves sideways with Left and Right, from the folders into the files', async () => {
    const user = userEvent.setup()
    const { folders, cards } = renderLevel()

    folders[1].focus()
    await user.keyboard('{ArrowRight}')
    expect(cards[0]).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(folders[1]).toHaveFocus()
  })

  it('moves a row at a time with Up and Down, in the column the layout gives', async () => {
    const user = userEvent.setup()
    const { folders, cards } = renderLevel()

    cards[1].focus()
    await user.keyboard('{ArrowDown}')
    expect(cards[4]).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(cards[1]).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(folders[1]).toHaveFocus()
    expect(folders[1]).toHaveAttribute('tabindex', '0')
  })

  it('lands on the nearest tile of a shorter last row', async () => {
    const user = userEvent.setup()
    const { cards } = renderLevel()

    cards[2].focus()
    await user.keyboard('{ArrowDown}')
    expect(cards[4]).toHaveFocus()
  })

  it('jumps to the first and the last tile with Home and End', async () => {
    const user = userEvent.setup()
    const { folders, cards } = renderLevel()

    cards[1].focus()
    await user.keyboard('{End}')
    expect(cards[4]).toHaveFocus()
    await user.keyboard('{Home}')
    expect(folders[0]).toHaveFocus()
  })

  it('opens a folder with Enter', async () => {
    const onOpen = vi.fn()
    const user = userEvent.setup()
    const { folders } = renderLevel(onOpen)

    folders[1].focus()
    await user.keyboard('{Enter}')
    expect(onOpen).toHaveBeenCalledWith('f-mail')
  })

  it('keeps a card’s open-marks chip out of the Tab order', () => {
    render(
      <RovingGrid>
        <FileCard file={doc('marked', { marks: { open: 2, proposed: 0, forYou: 0 } })} isSelected={false} onSelect={vi.fn()} locale="en" />
      </RovingGrid>
    )

    expect(screen.getByTestId('open-marks')).toHaveAttribute('tabindex', '-1')
    expect(screen.getByTestId('file-card')).toHaveAttribute('tabindex', '0')
  })
})
