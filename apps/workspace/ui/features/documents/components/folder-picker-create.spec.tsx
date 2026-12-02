import { describe, expect, it, vi } from 'vitest'
import { useMemo, useState } from 'react'
import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { FolderPickerSheet } from './folder-picker-sheet'
import { FolderCreateContext, type FolderCreate } from './folder-picker-create'
import { sortedFolderDestinations, type PathFolder } from '../lib/folder-path-label'

const FOLDERS: PathFolder[] = [
  { id: 'a', name: 'Brandschutz', parentId: null },
  { id: 'c', name: 'Statik', parentId: null },
]

let calls: Array<[string, string | null]> = []

interface HarnessProps {
  refuse?: boolean
  mayCreateIn?: (folderId: string | null) => boolean
  onPick?: (folderId: string | null, label: string) => void
  onOpenChange?: (open: boolean) => void
  withCreate?: boolean
}

function Harness({ refuse = false, mayCreateIn = () => true, onPick = vi.fn(), onOpenChange = vi.fn(), withCreate = true }: HarnessProps) {
  const [folders, setFolders] = useState(FOLDERS)
  const create = useMemo<FolderCreate['create']>(
    () => async (name, parentId) => {
      calls.push([name, parentId])
      if (refuse) return null
      const folder = { id: `new-${calls.length}`, name, parentId }
      setFolders((prev) => [...prev, folder])
      return folder
    },
    [refuse]
  )
  const sheet = (
    <FolderPickerSheet open onOpenChange={onOpenChange} title="Move “Plan.pdf” to …" destinations={sortedFolderDestinations(folders)} onPick={onPick} />
  )
  if (!withCreate) return sheet
  return <FolderCreateContext.Provider value={{ create, mayCreateIn }}>{sheet}</FolderCreateContext.Provider>
}

const nameField = (): HTMLElement => screen.getByRole('textbox', { name: 'New folder name' })

describe('FolderPickerSheet — a new folder from the picker', () => {
  it('is not offered where the shelf gives the picker no way to create one', () => {
    render(<Harness withCreate={false} />)
    expect(screen.queryByTestId('folder-picker-new-folder')).not.toBeInTheDocument()
  })

  it('creates it at the top level when no folder is highlighted, then focuses it as the destination without moving yet', async () => {
    calls = []
    const onPick = vi.fn()
    const user = userEvent.setup()
    render(<Harness onPick={onPick} />)

    await user.click(screen.getByTestId('folder-picker-new-folder'))
    expect(screen.getByText('New folder in “All Files”')).toBeInTheDocument()
    await user.type(nameField(), 'Fotos{Enter}')

    expect(calls).toEqual([['Fotos', null]])
    await waitFor(() => expect(screen.getByTestId('folder-picker-new-1')).toHaveFocus())
    expect(screen.getByTestId('folder-picker-new-1')).toHaveAttribute('data-highlighted', 'true')
    expect(onPick).not.toHaveBeenCalled()
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledWith('new-1', 'Fotos')
  })

  it('creates it inside the highlighted folder and names that folder in the form', async () => {
    calls = []
    const user = userEvent.setup()
    render(<Harness />)

    act(() => screen.getByTestId('folder-picker-a').focus())
    await user.click(screen.getByTestId('folder-picker-new-folder'))
    expect(screen.getByText('New folder in “Brandschutz”')).toBeInTheDocument()
    await user.type(nameField(), 'Fluchtwege')
    await user.click(screen.getByTestId('folder-picker-new-folder-create'))

    expect(calls).toEqual([['Fluchtwege', 'a']])
    await waitFor(() => expect(screen.getByRole('button', { name: /Brandschutz \/ Fluchtwege/ })).toHaveFocus())
  })

  it('is not offered in a folder the reader may only read', () => {
    render(<Harness mayCreateIn={(folderId) => folderId !== 'c'} />)
    expect(screen.getByTestId('folder-picker-new-folder')).toBeInTheDocument()
    act(() => screen.getByTestId('folder-picker-c').focus())
    expect(screen.queryByTestId('folder-picker-new-folder')).not.toBeInTheDocument()
  })

  it('keeps the name when the shelf refuses it, so it can be changed', async () => {
    calls = []
    const user = userEvent.setup()
    render(<Harness refuse />)

    await user.click(screen.getByTestId('folder-picker-new-folder'))
    await user.type(nameField(), 'Statik{Enter}')

    expect(calls).toEqual([['Statik', null]])
    await waitFor(() => expect(nameField()).toBeEnabled())
    expect(nameField()).toHaveValue('Statik')
  })

  it('closes only the form on Escape, and gives focus back to its button', async () => {
    const onOpenChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onOpenChange={onOpenChange} />)

    await user.click(screen.getByTestId('folder-picker-new-folder'))
    expect(nameField()).toHaveFocus()
    await user.keyboard('{Escape}')

    expect(screen.queryByTestId('folder-picker-new-folder-form')).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByTestId('folder-picker-new-folder')).toHaveFocus()
  })
})
