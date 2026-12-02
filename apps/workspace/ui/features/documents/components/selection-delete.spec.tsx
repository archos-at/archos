import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { I18nProvider } from '@/i18n'

vi.mock('@/lib/projects/document-bin-runs/client', () => ({
  fetchDocumentBinTerms: vi.fn().mockResolvedValue({ restorableUntil: '2026-12-16T09:00:00.000Z' }),
}))

import { fetchDocumentBinTerms } from '@/lib/projects/document-bin-runs/client'
import type { DocumentScope } from './document-actions/document-scope'
import { SelectionBar } from './selection-bar'
import { useSelectionDelete } from './selection-delete'
import type { SelectionKey } from '../lib/selection-key'

const FILES: SelectionKey[] = ['document:a', 'document:b', 'document:c']

function Harness({
  scope,
  binMany,
  exit,
  keys = FILES,
}: {
  scope: DocumentScope
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
  exit: () => void
  keys?: SelectionKey[]
}) {
  const remove = useSelectionDelete({ selection: { selectedKeys: new Set(keys), exit }, scope, binMany })
  return (
    <>
      <SelectionBar count={3} total={5} canMove onSelectAll={() => {}} onMove={() => {}} onDelete={remove.openDialog} onDone={() => {}} />
      <span data-testid="menu-label">{remove.entry.label}</span>
      {remove.dialog}
    </>
  )
}

function renderHarness(scope: DocumentScope, keys?: SelectionKey[]) {
  const binMany = vi.fn(async () => undefined)
  const exit = vi.fn()
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <Harness scope={scope} binMany={binMany} exit={exit} keys={keys} />
    </I18nProvider>
  )
  return { binMany, exit }
}

describe('deleting a selection', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows „Löschen“ beside „Verschieben“ and names the count in the selection menu', () => {
    renderHarness('files')
    expect(screen.getByTestId('selection-move')).toHaveTextContent('Verschieben')
    expect(screen.getByTestId('selection-delete')).toHaveTextContent('Löschen')
    expect(screen.getByTestId('menu-label')).toHaveTextContent('3 Dateien löschen…')
  })

  it('asks once, saying how many go to the bin and until when, then hands all ids to one run', async () => {
    const { binMany, exit } = renderHarness('files')
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(await screen.findByText(/3 Dateien kommen in den Papierkorb\. Dort lassen sie sich bis 16\.12\.2026 wiederherstellen/)).toBeInTheDocument()
    expect(screen.getByText('3 Dateien löschen?')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('selection-delete-confirm'))
    expect(binMany).toHaveBeenCalledWith(FILES)
    expect(exit).toHaveBeenCalled()
  })

  it('says plainly on Meine Ablage that the files are deleted for good', () => {
    renderHarness('personal')
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(screen.getByText(/Meine Ablage hat keinen Papierkorb: Die 3 Dateien werden endgültig gelöscht/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Endgültig löschen' })).toBeInTheDocument()
    expect(fetchDocumentBinTerms).not.toHaveBeenCalled()
  })

  it('takes folders with the files, says so, and hands every key to the one run', async () => {
    const keys: SelectionKey[] = ['folder:f', 'document:a', 'document:b']
    const { binMany } = renderHarness('files', keys)
    expect(screen.getByTestId('menu-label')).toHaveTextContent('3 Objekte löschen…')
    fireEvent.click(screen.getByTestId('selection-delete'))
    expect(await screen.findByText(/3 Objekte kommen in den Papierkorb, ein Ordner mit allem, was darin liegt/)).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('selection-delete-confirm'))
    expect(binMany).toHaveBeenCalledWith(keys)
  })
})
