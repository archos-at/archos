import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@/i18n'

vi.mock('@/lib/projects/document-bin-runs/client', () => ({
  fetchDocumentBinTerms: vi.fn().mockResolvedValue({ restorableUntil: '2026-12-16T09:00:00.000Z' }),
}))

import { fetchDocumentBinTerms } from '@/lib/projects/document-bin-runs/client'
import { SelectionBar } from './selection-bar'
import { useSelectionDelete } from './selection-delete'
import type { SelectionKey } from '../lib/selection-key'

const FILES: SelectionKey[] = ['document:a', 'document:b', 'document:c']

function Harness({
  binMany,
  exit,
  keys = FILES,
  mayWriteFolder,
}: {
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
  exit: () => void
  keys?: SelectionKey[]
  mayWriteFolder?: (folderId: string) => boolean
}) {
  const remove = useSelectionDelete({ selection: { selectedKeys: new Set(keys), exit }, binMany, mayWriteFolder })
  return (
    <>
      <SelectionBar count={3} total={5} canMove onSelectAll={() => {}} onMove={() => {}} onDelete={remove.openDialog} onDone={() => {}} />
      <span data-testid="menu-label">{remove.entry.label}</span>
      {remove.dialog}
    </>
  )
}

function renderHarness(keys?: SelectionKey[], mayWriteFolder?: (folderId: string) => boolean) {
  const binMany = vi.fn(async () => undefined)
  const exit = vi.fn()
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <Harness binMany={binMany} exit={exit} keys={keys} mayWriteFolder={mayWriteFolder} />
    </I18nProvider>
  )
  return { binMany, exit }
}

describe('deleting a selection', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows „Löschen“ beside „Verschieben“ and names the count in the selection menu', () => {
    renderHarness()
    expect(screen.getByTestId('selection-move')).toHaveTextContent('Verschieben')
    expect(screen.getByTestId('selection-delete')).toHaveTextContent('Löschen')
    expect(screen.getByTestId('menu-label')).toHaveTextContent('3 Dateien löschen…')
  })

  it('asks once, saying how many go to the bin and until when, then hands all ids to one run', async () => {
    const { binMany, exit } = renderHarness()
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(await screen.findByText(/3 Dateien kommen in den Papierkorb\. Dort lassen sie sich bis 16\.12\.2026 wiederherstellen/)).toBeInTheDocument()
    expect(screen.getByText('3 Dateien löschen?')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('selection-delete-confirm'))
    expect(binMany).toHaveBeenCalledWith(FILES)
    expect(exit).toHaveBeenCalled()
  })

  it('promises the bin on every shelf, Meine Ablage included, and never says the files are gone for good', async () => {
    renderHarness()
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(await screen.findByText(/in den Papierkorb/)).toBeInTheDocument()
    expect(screen.queryByText(/keinen Papierkorb/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'In den Papierkorb' })).toBeInTheDocument()
    expect(fetchDocumentBinTerms).toHaveBeenCalled()
  })

  it('takes folders with the files, says so, and hands every key to the one run', async () => {
    const keys: SelectionKey[] = ['folder:f', 'document:a', 'document:b']
    const { binMany } = renderHarness(keys)
    expect(screen.getByTestId('menu-label')).toHaveTextContent('3 Objekte löschen…')
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(await screen.findByText(/3 Objekte kommen in den Papierkorb, ein Ordner mit allem, was darin liegt/)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('selection-delete-confirm'))
    expect(binMany).toHaveBeenCalledWith(keys)
  })

  it('says up front how many selected folders are read-only and stay where they are', async () => {
    renderHarness(['folder:open', 'folder:locked', 'document:a'], (id) => id !== 'locked')
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(await screen.findByText(/1 Ordner dürfen Sie nur lesen; er bleibt, wo er ist\./)).toBeInTheDocument()
  })

  it('names no read-only folder when every selected folder may be written', async () => {
    renderHarness(['folder:open', 'document:a'], () => true)
    fireEvent.click(screen.getByTestId('selection-delete'))
    await screen.findByText(/in den Papierkorb/)
    expect(screen.queryByText(/nur lesen/)).not.toBeInTheDocument()
  })
})
