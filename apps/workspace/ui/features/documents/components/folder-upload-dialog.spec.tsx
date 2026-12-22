import { describe, expect, it, vi } from 'vitest'
import { useMemo, useState } from 'react'
import { render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { FolderUploadDialog } from './folder-upload-dialog'
import {
  buildFolderUploadPlan,
  type FolderUploadPlan,
  type FolderUploadPlanInput,
  type RevisionChoice,
} from '../lib/folder-upload-plan'
import type { RevisionChange } from '../lib/revision-proposals'
import type { ConflictChoice } from '../lib/name-conflict'
import type { ConflictChange } from '../hooks/use-upload-decision'
import type { FileItem } from './project-file-workspace'
import { SUGGESTED_SCREENING_POLICY } from '@/lib/upload-screening/policy'

function pathed(relativePath: string, size = 100): File {
  const name = relativePath.split('/').pop()!
  const file = new File(['x'], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath, configurable: true })
  Object.defineProperty(file, 'size', { value: size, configurable: true })
  return file
}

function doc(filename: string, overrides: Partial<FileItem> = {}): FileItem {
  return {
    id: `doc-${filename}`,
    filename,
    displayName: null,
    fileSize: 100,
    contentType: 'application/pdf',
    status: 'completed',
    folderId: null,
    originPath: null,
    contentHash: null,
    createdAt: '2026-01-01T00:00:00Z',
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
    assignees: [],
    authoredBy: 'user',
    ...overrides,
  }
}

const W = [{ id: 'f-w', parentId: null, name: 'W', path: 'W' }]

function mixedInput(): FolderUploadPlanInput {
  return {
    files: [pathed('W/New.pdf'), pathed('W/EG.pdf')],
    documents: [doc('EG.pdf', { folderId: 'f-w' })],
    folders: W,
    currentFolderId: null,
  }
}

function Choosing({ input, onConfirm = vi.fn() }: { input: FolderUploadPlanInput; onConfirm?: () => void }) {
  const [choices, setChoices] = useState<Map<File, ConflictChoice>>(new Map())
  const plan = useMemo(() => buildFolderUploadPlan({ ...input, conflictChoices: choices }), [input, choices])
  const change = ({ files, choice }: ConflictChange) =>
    setChoices((previous) => new Map([...previous, ...files.map((file) => [file, choice] as const)]))
  return (
    <FolderUploadDialog open onOpenChange={vi.fn()} plan={plan} currentFolderName={null} onConfirm={onConfirm} onConflictChange={change} />
  )
}

function renderDialog(plan: FolderUploadPlan | null, onConfirm = vi.fn()) {
  render(
    <FolderUploadDialog
      open
      onOpenChange={vi.fn()}
      plan={plan}
      currentFolderName={null}
      onConfirm={onConfirm}
    />,
  )
  return { onConfirm }
}

describe('FolderUploadDialog', () => {
  it('says what it is doing while the plan is still being worked out', () => {
    renderDialog(null)
    expect(screen.getByTestId('folder-upload-planning')).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-confirm')).toBeDisabled()
  })

  it('asks about a name its folder holds with Replace chosen, and sends what the reader picks', async () => {
    const onConfirm = vi.fn()
    render(<Choosing input={mixedInput()} onConfirm={onConfirm} />)

    const conflicts = screen.getByTestId('folder-upload-conflicts')
    expect(within(conflicts).getByTestId('name-conflict-replace')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent('Upload 2 files, 1 as a new revision')

    await userEvent.click(within(conflicts).getByTestId('name-conflict-skip'))
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 1 file$/)
    expect(within(conflicts).getByTestId('name-conflict-outcome')).toHaveTextContent('Is not uploaded.')

    await userEvent.click(within(conflicts).getByTestId('name-conflict-keep_both'))
    expect(within(conflicts).getByTestId('name-conflict-outcome')).toHaveTextContent('Comes in as “EG 2.pdf”.')
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 2 files$/)

    await userEvent.click(screen.getByTestId('folder-upload-confirm'))
    expect(onConfirm).toHaveBeenCalledWith()
  })

  it('relabels the rows the reader has just switched', async () => {
    render(<Choosing input={mixedInput()} />)
    await userEvent.click(screen.getByText(/Show all/i))
    const details = screen.getByTestId('folder-upload-details')
    expect(within(details).getByText('New revision')).toBeInTheDocument()

    await userEvent.click(within(screen.getByTestId('folder-upload-conflicts')).getByTestId('name-conflict-skip'))
    expect(within(details).queryByText('New revision')).not.toBeInTheDocument()
    expect(within(details).getByText('Skipped')).toBeInTheDocument()

    await userEvent.click(within(screen.getByTestId('folder-upload-conflicts')).getByTestId('name-conflict-keep_both'))
    expect(within(details).getByText('Keep both')).toBeInTheDocument()
  })

  it('lists every conflict whole, with no count of the rest, and copies every path one per line', async () => {
    const files = Array.from({ length: 40 }, (_, i) => [
      pathed(`Projekt/Pläne/Einreichung/Grundriss_${i}.pdf`),
      pathed(`Projekt/Pläne/Einreichung/grundriss_${i}.PDF`),
    ]).flat()
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderDialog(buildFolderUploadPlan({ files, documents: [], folders: [], currentFolderId: null }))

    const conflicts = screen.getByTestId('folder-upload-conflicts')
    expect(within(conflicts).getAllByTestId('name-conflict-row')).toHaveLength(40)
    expect(conflicts).not.toHaveTextContent(/\+\d/)
    expect(conflicts.querySelector('.truncate, [class*="line-clamp"]')).toBeNull()
    expect(within(conflicts).getAllByTestId('name-conflict-outcome')[0]).toHaveTextContent('Comes in as “grundriss_0 2.PDF”.')

    await userEvent.click(within(conflicts).getByTestId('name-conflict-copy'))
    expect(writeText).toHaveBeenCalledWith(
      Array.from({ length: 40 }, (_, i) => `Projekt/Pläne/Einreichung/grundriss_${i}.PDF`).join('\n'),
    )
  })

  it('still reports a drop that has nothing left to send', () => {
    const file = pathed('W/EG.pdf')
    const digest = `sha256:${'a'.repeat(64)}`
    renderDialog(
      buildFolderUploadPlan({
        files: [file],
        documents: [{ ...doc('EG.pdf'), contentHash: digest, folderId: 'f-w' }],
        folders: [{ id: 'f-w', parentId: null, name: 'W', path: 'W' }],
        currentFolderId: null,
        digests: new Map([[file, digest]]),
      }),
    )

    expect(screen.getByTestId('folder-upload-count-unchanged')).toHaveTextContent('1')
    expect(screen.getByTestId('folder-upload-confirm')).toBeDisabled()
  })

  it('names the document a row will replace when the project calls it something else', () => {
    renderDialog(
      buildFolderUploadPlan({
        files: [pathed('W/EG.pdf')],
        documents: [doc('EG.pdf', { displayName: 'Erdgeschoss — Freigabe', folderId: 'f-w' })],
        folders: W,
        currentFolderId: null,
      }),
    )

    const details = screen.getByTestId('folder-upload-details')
    expect(within(details).getByText(/Erdgeschoss — Freigabe/)).toBeInTheDocument()
  })

  it('asks about a file whose name differs only in case as about the same name', () => {
    renderDialog(
      buildFolderUploadPlan({
        files: [pathed('W/DECKBLATT.pdf')],
        documents: [doc('Deckblatt.pdf', { folderId: 'f-w' })],
        folders: W,
        currentFolderId: null,
      }),
    )

    const conflicts = screen.getByTestId('folder-upload-conflicts')
    expect(within(conflicts).getByText('W/DECKBLATT.pdf')).toBeInTheDocument()
    expect(within(conflicts).getByTestId('name-conflict-outcome')).toHaveTextContent('new revision of “Deckblatt.pdf”')
  })

  it('uploads a file whose name lives in another folder as a document of its own, and asks nothing', () => {
    const file = pathed('Statik/EG.pdf')
    const digest = `sha256:${'a'.repeat(64)}`
    renderDialog(
      buildFolderUploadPlan({
        files: [file],
        documents: [doc('EG.pdf', { contentHash: digest, folderId: null })],
        folders: [{ id: 'f-statik', parentId: null, name: 'Statik', path: 'Statik' }],
        currentFolderId: null,
        digests: new Map([[file, digest]]),
      }),
    )

    expect(screen.getByTestId('folder-upload-count-new')).toHaveTextContent('1')
    expect(screen.queryByTestId('folder-upload-conflicts')).not.toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 1 file$/)
  })
})

describe('FolderUploadDialog — loose files', () => {
  function loose(name: string, size = 100): File {
    const file = new File(['x'], name, { type: 'application/pdf' })
    Object.defineProperty(file, 'size', { value: size, configurable: true })
    return file
  }

  function renderFiles(plan: FolderUploadPlan | null, currentFolderName: string | null = null) {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    render(
      <FolderUploadDialog
        open
        onOpenChange={onOpenChange}
        plan={plan}
        currentFolderName={currentFolderName}
        onConfirm={onConfirm}
        kind="files"
      />,
    )
    return { onConfirm, onOpenChange }
  }

  function KeepingBoth({ file, onConfirm }: { file: File; onConfirm: () => void }) {
    const [choice, setChoice] = useState<ConflictChoice | null>(null)
    const plan = buildFolderUploadPlan({
      files: [file],
      documents: [doc('EG.pdf', { displayName: 'Erdgeschoss' })],
      folders: [],
      currentFolderId: null,
      ...(choice ? { conflictChoices: new Map([[file, choice]]) } : {}),
    })
    return (
      <FolderUploadDialog
        open
        onOpenChange={vi.fn()}
        plan={plan}
        currentFolderName={null}
        onConfirm={onConfirm}
        onConflictChange={(change) => setChoice(change.choice)}
        kind="files"
      />
    )
  }

  it('asks one file its own question and answers yes to the update', async () => {
    const { onConfirm } = renderFiles(
      buildFolderUploadPlan({
        files: [loose('EG.pdf', 5)],
        documents: [doc('EG.pdf', { displayName: 'Erdgeschoss' })],
        folders: [],
        currentFolderId: null,
      }),
    )

    expect(screen.getByText('New revision of “EG.pdf”?')).toBeInTheDocument()
    expect(screen.getByText(/“Erdgeschoss” is already in this folder under this name/)).toHaveTextContent('Revisions and approval')
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent('File as a new revision')
    expect(screen.getByTestId('folder-upload-keep-both')).toBeDisabled()
    expect(screen.queryByTestId('folder-upload-count-new')).not.toBeInTheDocument()

    await userEvent.click(screen.getByTestId('folder-upload-confirm'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('keeps both under the next free name, and confirms only once the plan carries that answer', async () => {
    const onConfirm = vi.fn()
    render(<KeepingBoth file={loose('EG.pdf', 5)} onConfirm={onConfirm} />)

    expect(screen.getByText(/“Keep both” adds it beside it as “EG 2\.pdf”/)).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('folder-upload-keep-both'))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('states an identical file and offers only a way out', async () => {
    const file = loose('EG.pdf')
    const digest = `sha256:${'b'.repeat(64)}`
    const { onOpenChange, onConfirm } = renderFiles(
      buildFolderUploadPlan({
        files: [file],
        documents: [doc('EG.pdf', { contentHash: digest })],
        folders: [],
        currentFolderId: null,
        digests: new Map([[file, digest]]),
      }),
    )

    expect(screen.getByText('Unchanged – already here')).toBeInTheDocument()
    expect(screen.queryByTestId('folder-upload-confirm')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('folder-upload-close'))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('shows several files as a batch, without a folder count', () => {
    renderFiles(
      buildFolderUploadPlan({
        files: [loose('EG.pdf'), loose('Neu.pdf')],
        documents: [doc('EG.pdf')],
        folders: [],
        currentFolderId: null,
      }),
    )

    expect(screen.getByText('Upload 2 files?')).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-count-update')).toHaveTextContent('1')
    expect(screen.queryByTestId('folder-upload-count-folders')).not.toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-conflicts')).toBeInTheDocument()
  })
})

describe('FolderUploadDialog — upload screening', () => {
  const screened = (released: File[] = []) => {
    const contract = pathed('Akt/Verträge/Architektenvertrag.pdf')
    const plan = buildFolderUploadPlan({
      files: [pathed('Akt/Pläne/EG.pdf'), contract],
      documents: [],
      folders: [],
      currentFolderId: null,
      screening: { policy: SUGGESTED_SCREENING_POLICY, basePath: null, released: new Set(released) },
    })
    return { plan, contract }
  }

  it('lists the excluded file with the rule that caught it, and does not count it as uploading', () => {
    const { plan } = screened()
    render(
      <FolderUploadDialog open onOpenChange={vi.fn()} plan={plan} currentFolderName={null} onConfirm={vi.fn()} onReleaseChange={vi.fn()} />
    )
    const section = screen.getByTestId('folder-upload-excluded')
    expect(within(section).getByText('Akt/Verträge/Architektenvertrag.pdf')).toBeInTheDocument()
    expect(within(section).getByText(/Vertrag/)).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent('1')
  })

  it('lists every excluded file whole, past twenty, and copies them all one per line', async () => {
    const files = Array.from({ length: 30 }, (_, i) => pathed(`Akt/Rechnungen/Lieferant_${i}/Rechnung_${i}.pdf`))
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderDialog(
      buildFolderUploadPlan({
        files,
        documents: [],
        folders: [],
        currentFolderId: null,
        screening: { policy: SUGGESTED_SCREENING_POLICY, basePath: null },
      }),
    )

    const excluded = screen.getByTestId('folder-upload-excluded')
    expect(within(excluded).getAllByText(/^Akt\/Rechnungen\//)).toHaveLength(30)
    expect(excluded).not.toHaveTextContent(/\+\d+$/)
    await userEvent.click(within(excluded).getByTestId('folder-upload-excluded-copy'))
    expect(writeText).toHaveBeenCalledWith(files.map((file) => file.webkitRelativePath).join('\n'))
  })

  it('releases one file when the reader ticks it', async () => {
    const { plan, contract } = screened()
    const onReleaseChange = vi.fn()
    render(
      <FolderUploadDialog open onOpenChange={vi.fn()} plan={plan} currentFolderName={null} onConfirm={vi.fn()} onReleaseChange={onReleaseChange} />
    )
    await userEvent.click(screen.getByTestId('folder-upload-release'))
    expect(onReleaseChange).toHaveBeenCalledWith(contract, true)
  })

  it('keeps a released file in the list, ticked, so the release can be taken back', () => {
    const contract = pathed('Akt/Verträge/Architektenvertrag.pdf')
    const plan = buildFolderUploadPlan({
      files: [contract],
      documents: [],
      folders: [],
      currentFolderId: null,
      screening: { policy: SUGGESTED_SCREENING_POLICY, basePath: null, released: new Set([contract]) },
    })
    render(
      <FolderUploadDialog open onOpenChange={vi.fn()} plan={plan} currentFolderName={null} onConfirm={vi.fn()} onReleaseChange={vi.fn()} />
    )
    expect(screen.getByTestId('folder-upload-release')).toHaveAttribute('data-state', 'checked')
  })
})

function offered(name: string, ids: string[], overrides: { newer?: boolean; higherIndex?: boolean; unambiguous?: boolean } = {}) {
  return {
    name,
    candidates: ids.map((id) => ({ id, filename: `${id}.pdf`, displayName: null, label: `Index ${id.toUpperCase()}` })),
    newer: overrides.newer ?? true,
    higherIndex: overrides.higherIndex ?? overrides.newer ?? true,
    unambiguous: overrides.unambiguous ?? ids.length === 1,
  }
}

function exportPlan(count = 40): { plan: FolderUploadPlan; files: File[] } {
  const files = Array.from({ length: count }, (_, index) =>
    pathed(`Export/${index % 2 === 0 ? 'Grundrisse' : 'Schnitte'}/Blatt_${String(index).padStart(2, '0')}_Index_C.pdf`),
  )
  const offers = new Map(files.map((file, index) => [file.name, offered(file.name, [`b${index}`])]))
  const plan = buildFolderUploadPlan({ files, documents: [], folders: [], currentFolderId: null, revisionOffers: offers })
  return { plan, files }
}

describe('FolderUploadDialog — new Fassungen, by the same name and across names (ADR-0054, ADR-0099)', () => {
  const renderPlan = (plan: FolderUploadPlan, onRevisionChange: (change: RevisionChange) => void = vi.fn()) =>
    render(
      <FolderUploadDialog open onOpenChange={vi.fn()} plan={plan} currentFolderName={null} onConfirm={vi.fn()} onRevisionChange={onRevisionChange} />,
    )

  it('shows forty clear matches as ONE list under a master box, ticked, grouped by folder, file name first', () => {
    const { plan } = exportPlan()
    renderPlan(plan)

    expect(within(screen.getByTestId('folder-upload-revisions')).getByText('40 new revisions')).toBeInTheDocument()
    const section = screen.getByTestId('folder-upload-revisions-detected')
    const rows = within(section).getAllByTestId('folder-upload-revision-row')
    expect(rows).toHaveLength(40)
    expect(screen.getByTestId('folder-upload-revision-master')).toHaveAttribute('data-state', 'checked')
    expect(screen.getByTestId('folder-upload-revision-master-label')).toHaveTextContent('All 40 as new revisions')
    const groups = within(section).getAllByRole('group')
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['Export/Grundrisse', 'Export/Schnitte'])
    expect(within(groups[0]).getAllByTestId('folder-upload-revision-row')).toHaveLength(20)
    expect(rows[0]).not.toHaveTextContent('Export/')
    expect(rows[0]).toHaveTextContent('Blatt_00_Index_C.pdf')
    expect(rows[0]).toHaveTextContent('Revision of b0.pdf · Index B0')
    expect(screen.queryByTestId('folder-upload-revisions-unclear')).not.toBeInTheDocument()
  })

  it('answers the master box for the whole group in one change', async () => {
    const { plan, files } = exportPlan(3)
    const onRevisionChange = vi.fn()
    renderPlan(plan, onRevisionChange)

    await userEvent.click(screen.getByTestId('folder-upload-revision-master'))

    expect(onRevisionChange).toHaveBeenCalledTimes(1)
    const change = onRevisionChange.mock.calls[0][0]
    expect(change.chosen).toBe(false)
    expect(new Set(change.files)).toEqual(new Set(files))
  })

  it('overrides one row, shows the master half-filled with its count, and moves the confirm label', async () => {
    const { files } = exportPlan(3)
    const onRevisionChange = vi.fn()
    const offers = new Map(files.map((file, index) => [file.name, offered(file.name, [`b${index}`])]))
    const plan = buildFolderUploadPlan({
      files,
      documents: [],
      folders: [],
      currentFolderId: null,
      revisionOffers: offers,
      revisionChoices: new Map([[files[1], { chosen: false }]]),
    })
    renderPlan(plan, onRevisionChange)

    expect(screen.getByTestId('folder-upload-revision-master')).toHaveAttribute('data-state', 'indeterminate')
    expect(screen.getByTestId('folder-upload-revision-master-label')).toHaveTextContent('2 of 3 as new revisions')
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent('Upload 3 files, 2 as new revisions')
    const boxes = screen.getAllByTestId('folder-upload-revision-choice')
    expect(boxes.map((box) => box.getAttribute('data-state'))).toEqual(['checked', 'checked', 'unchecked'])

    const rows = screen.getAllByTestId('folder-upload-revision-row')
    await userEvent.click(within(rows[2]).getByText(/Blatt_01/))
    expect(onRevisionChange).toHaveBeenCalledWith({ files: [files[1]], chosen: true })
  })

  it('counts nothing as a new Fassung when every box is unticked: all files still upload, as documents of their own', () => {
    const { files } = exportPlan(2)
    const plan = buildFolderUploadPlan({
      files,
      documents: [],
      folders: [],
      currentFolderId: null,
      revisionOffers: new Map(files.map((file, index) => [file.name, offered(file.name, [`b${index}`])])),
      revisionChoices: new Map(files.map((file) => [file, { chosen: false }])),
    })
    renderPlan(plan)

    expect(screen.getByTestId('folder-upload-revision-master-label')).toHaveTextContent('None of 2 as new revisions')
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 2 files$/)
  })

  it('asks a held name in the conflicts and the name series in its own block, and counts both as revisions', () => {
    const series = pathed('W/Blatt_Index_C.pdf')
    const plan = buildFolderUploadPlan({
      files: [pathed('W/EG.pdf'), series],
      documents: [doc('EG.pdf', { folderId: 'f-w' })],
      folders: W,
      currentFolderId: null,
      revisionOffers: new Map([[series.name, offered(series.name, ['b'])]]),
    })
    renderPlan(plan)

    const block = screen.getByTestId('folder-upload-revisions')
    expect(within(block).getByText('1 new revision')).toBeInTheDocument()
    expect(within(block).getByTestId('folder-upload-revisions-detected')).toHaveTextContent('Name series')
    expect(within(screen.getByTestId('folder-upload-conflicts')).getByText('W/EG.pdf')).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent('Upload 2 files, 2 as new revisions')
  })

  it('labels a ticked offer „New revision" in the full list, and an unticked one „New"', async () => {
    const { files } = exportPlan(2)
    const plan = buildFolderUploadPlan({
      files,
      documents: [],
      folders: [],
      currentFolderId: null,
      revisionOffers: new Map(files.map((file, index) => [file.name, offered(file.name, [`b${index}`])])),
      revisionChoices: new Map([[files[1], { chosen: false }]]),
    })
    renderPlan(plan)
    await userEvent.click(screen.getByText('Show all 2 files'))

    expect(screen.getByTestId('folder-upload-action-revision')).toHaveTextContent('New revision')
    expect(screen.getByTestId('folder-upload-action-new')).toHaveTextContent('New')
  })

  it('keeps the ones that need the reader apart, unticked, with a subject, and nothing preselected', () => {
    const several = pathed('Export/Schnitt_AA_Index_D.pdf')
    const older = pathed('Export/Schnitt_BB_Index_A.pdf')
    const plan = buildFolderUploadPlan({
      files: [several, older, pathed('Export/Grundriss_Index_C.pdf')],
      documents: [],
      folders: [],
      currentFolderId: null,
      revisionOffers: new Map([
        [several.name, offered(several.name, ['c', 'b'])],
        [older.name, offered(older.name, ['c'], { newer: false, unambiguous: false })],
        ['Grundriss_Index_C.pdf', offered('Grundriss_Index_C.pdf', ['g'])],
      ]),
    })
    renderPlan(plan)

    expect(within(screen.getByTestId('folder-upload-revisions-detected')).getAllByTestId('folder-upload-revision-row')).toHaveLength(1)
    const unclear = screen.getByTestId('folder-upload-revisions-unclear')
    expect(within(unclear).getByText('2 files need your choice')).toBeInTheDocument()
    expect(unclear).toHaveTextContent('Choose a document or tick the file, and it is filed as a new revision.')
    const rows = within(unclear).getAllByTestId('folder-upload-revision-unclear-row')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Several documents could be meant')
    const pick = within(rows[0]).getByTestId('folder-upload-revision-pick')
    expect(pick).toHaveAttribute('data-placeholder')
    expect(pick).toHaveTextContent('Choose the document…')
    expect(rows[1]).toHaveTextContent('Not newer than the current revision “c.pdf”')
    expect(within(rows[1]).queryByTestId('folder-upload-revision-pick')).not.toBeInTheDocument()
    for (const box of within(unclear).getAllByTestId('folder-upload-revision-choice')) {
      expect(box).toHaveAttribute('data-state', 'unchecked')
    }
  })

  it('calls files that differ by date only possible revisions, unticked, and says why', () => {
    const minutes = pathed('Export/Protokoll_2026-08-12.pdf')
    const plan = buildFolderUploadPlan({
      files: [minutes, pathed('Export/Other.pdf')],
      documents: [],
      folders: [],
      currentFolderId: null,
      revisionOffers: new Map([[minutes.name, offered(minutes.name, ['m'], { higherIndex: false, unambiguous: false })]]),
    })
    renderPlan(plan)

    expect(screen.getByTestId('folder-upload-revisions')).toHaveTextContent('1 possible new revision')
    expect(screen.queryByTestId('folder-upload-revisions-detected')).not.toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-revision-unclear-row')).toHaveTextContent('No higher index in the name than “m.pdf”')
    expect(screen.getByTestId('folder-upload-revision-choice')).toHaveAttribute('data-state', 'unchecked')
  })

  it('shows the chosen document in the field once the reader has chosen one', () => {
    const several = pathed('Export/Schnitt_AA_Index_D.pdf')
    const plan = buildFolderUploadPlan({
      files: [several, pathed('Export/Other.pdf')],
      documents: [],
      folders: [],
      currentFolderId: null,
      revisionOffers: new Map([[several.name, offered(several.name, ['c', 'b'])]]),
      revisionChoices: new Map([[several, { targetId: 'b', chosen: true }]]),
    })
    renderPlan(plan)

    const pick = screen.getByTestId('folder-upload-revision-pick')
    expect(pick).not.toHaveAttribute('data-placeholder')
    expect(pick).toHaveTextContent('b.pdf · Index B')
  })

  it('asks nothing of a drop whose names continue nothing, and of an unchanged re-export', () => {
    const reexport = pathed('Export/EG_Grundriss_Index_C.pdf', 100)
    const plan = buildFolderUploadPlan({
      files: [reexport],
      documents: [doc('EG_Grundriss_Index_C.pdf', { fileSize: 100, contentHash: 'sha', folderId: 'f-export' })],
      folders: [{ id: 'f-export', parentId: null, name: 'Export', path: 'Export' }],
      currentFolderId: null,
      digests: new Map([[reexport, 'sha']]),
      revisionOffers: new Map([[reexport.name, offered(reexport.name, ['b'])]]),
    })
    render(<FolderUploadDialog open onOpenChange={vi.fn()} plan={plan} currentFolderName={null} onConfirm={vi.fn()} />)

    expect(screen.queryByTestId('folder-upload-revisions')).not.toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-count-unchanged')).toHaveTextContent('1')
    expect(screen.getByTestId('folder-upload-action-unchanged')).toBeInTheDocument()
  })
})

describe('FolderUploadDialog — one file that continues a document', () => {
  function Answering({
    file,
    offer,
    onConfirm,
  }: {
    file: File
    offer: ReturnType<typeof offered>
    onConfirm: (plan: FolderUploadPlan) => void
  }) {
    const [choices, setChoices] = useState<Map<File, RevisionChoice>>(new Map())
    const plan = useMemo(
      () =>
        buildFolderUploadPlan({
          files: [file],
          documents: [],
          folders: [],
          currentFolderId: null,
          revisionOffers: new Map([[file.name, offer]]),
          revisionChoices: choices,
        }),
      [file, offer, choices],
    )
    const change = ({ chosen, targetId }: RevisionChange) =>
      setChoices(new Map([[file, { ...choices.get(file), ...(targetId ? { targetId, chosen: chosen ?? true } : { chosen }) }]]))
    return (
      <FolderUploadDialog
        open
        onOpenChange={vi.fn()}
        plan={plan}
        currentFolderName={null}
        onConfirm={() => onConfirm(plan)}
        onRevisionChange={change}
        kind="files"
      />
    )
  }

  const loose = (name: string) => new File(['x'], name, { type: 'application/pdf' })

  it('asks the one question in its own words, without stat tiles, master box or file list', () => {
    const file = loose('EG_Index_C.pdf')
    render(<Answering file={file} offer={offered(file.name, ['b'])} onConfirm={vi.fn()} />)

    expect(screen.getByTestId('folder-upload-dialog')).toHaveAttribute('data-kind', 'single-revision')
    expect(screen.getByText('New revision of “b.pdf”?')).toBeInTheDocument()
    expect(screen.getByText(/“EG_Index_C\.pdf” continues “b\.pdf”/)).toHaveTextContent('notes what changed')
    expect(screen.queryByTestId('folder-upload-count-new')).not.toBeInTheDocument()
    expect(screen.queryByTestId('folder-upload-revision-master')).not.toBeInTheDocument()
    expect(screen.queryByTestId('folder-upload-details')).not.toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-sole-revision')).toHaveTextContent('File as a new revision')
    expect(screen.getByTestId('folder-upload-sole-separate')).toHaveTextContent('Upload as a separate document')
  })

  it('files it as the new Fassung with the first button', async () => {
    const file = loose('EG_Index_C.pdf')
    const onConfirm = vi.fn()
    render(<Answering file={file} offer={offered(file.name, ['b'])} onConfirm={onConfirm} />)

    await userEvent.click(screen.getByTestId('folder-upload-sole-revision'))

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].files[0].revisionOf).toMatchObject({ chosen: true, of: { id: 'b' } })
  })

  it('uploads it as a document of its own with the second, and confirms only once the plan carries that answer', async () => {
    const file = loose('EG_Index_C.pdf')
    const onConfirm = vi.fn()
    render(<Answering file={file} offer={offered(file.name, ['b'])} onConfirm={onConfirm} />)

    await userEvent.click(screen.getByTestId('folder-upload-sole-separate'))

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].files[0].revisionOf.chosen).toBe(false)
  })

  it('cannot file a file that could continue two documents until the reader has chosen which', async () => {
    const file = loose('EG_Index_C.pdf')
    const onConfirm = vi.fn()
    render(<Answering file={file} offer={offered(file.name, ['c', 'b'])} onConfirm={onConfirm} />)

    expect(screen.getByText('Is “EG_Index_C.pdf” a new revision?')).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-revision-pick')).toHaveTextContent('Choose the document…')
    expect(screen.getByTestId('folder-upload-sole-revision')).toBeDisabled()
    expect(screen.getByTestId('folder-upload-sole-separate')).toBeEnabled()
  })

  it('leads with the separate document when only the date is newer, and says that the date does not settle it', () => {
    const file = loose('Protokoll_2026-08-12.pdf')
    render(<Answering file={file} offer={offered(file.name, ['c'], { higherIndex: false, unambiguous: false })} onConfirm={vi.fn()} />)

    expect(screen.getByText('Is “Protokoll_2026-08-12.pdf” a new revision?')).toBeInTheDocument()
    expect(screen.getByText(/has no higher index than “c\.pdf”/)).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-sole-separate').className).toContain('bg-primary')
    expect(screen.getByTestId('folder-upload-sole-revision').className).not.toContain('bg-primary')
    expect(screen.getByTestId('folder-upload-sole-revision')).toBeEnabled()
  })

  it('leads with the separate document when the file is not newer than the one it would continue', () => {
    const file = loose('EG_Index_A.pdf')
    render(<Answering file={file} offer={offered(file.name, ['c'], { newer: false, unambiguous: false })} onConfirm={vi.fn()} />)

    expect(screen.getByText(/is not newer than “c\.pdf”/)).toBeInTheDocument()
    expect(screen.getByTestId('folder-upload-sole-separate').className).toContain('bg-primary')
    expect(screen.getByTestId('folder-upload-sole-revision').className).not.toContain('bg-primary')
  })
})

describe('FolderUploadDialog — files the upload will skip', () => {
  const refusalOf = (file: File) =>
    file.name.endsWith('.dwg') ? { code: 'INVALID_TYPE' as const } : file.size > 1000 ? { code: 'FILE_TOO_LARGE' as const, limit: 1000 } : null

  it('counts skipped files apart from the new ones and lists them with their reason before the reader confirms', () => {
    renderDialog(
      buildFolderUploadPlan({
        files: [pathed('W/New.pdf'), pathed('W/CAD/a.dwg'), pathed('W/CAD/b.dwg'), pathed('W/Big.pdf', 2048)],
        documents: [],
        folders: [],
        currentFolderId: null,
        refusalOf,
      })
    )
    expect(screen.getByTestId('folder-upload-count-new')).toHaveTextContent('1')
    expect(screen.getByTestId('folder-upload-count-folders')).toHaveTextContent('1')
    const refused = screen.getByTestId('folder-upload-refused')
    expect(refused).toHaveTextContent('3 files will be skipped')
    const reasons = within(refused).getAllByTestId('folder-upload-refused-reason').map((node) => node.textContent)
    expect(reasons[0]).toBe('File type not accepted: .dwg (2) · CAD')
    expect(reasons[1]).toMatch(/^1 file is larger than /)
    expect(refused).toHaveTextContent('a.dwg')
    const underReason = (index: number) =>
      within(within(refused).getAllByRole('list')[index]).getAllByRole('listitem').map((row) => row.getAttribute('title'))
    expect(underReason(0)).toEqual(['W/CAD/a.dwg', 'W/CAD/b.dwg'])
    expect(underReason(1)).toEqual(['W/Big.pdf'])
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 1 file$/)
  })

  it('names an empty file with its path and asks for it again, and uploads the rest', () => {
    const emptyOrNot = (file: File) => (file.size === 0 ? { code: 'FILE_EMPTY' as const } : null)
    renderDialog(
      buildFolderUploadPlan({
        files: [pathed('W/New.pdf'), pathed('W/Einreichung/Leer.pdf', 0)],
        documents: [],
        folders: [],
        currentFolderId: null,
        refusalOf: emptyOrNot,
      })
    )
    const refused = screen.getByTestId('folder-upload-refused')
    expect(refused).toHaveTextContent('1 file will be skipped')
    const reasons = within(refused).getAllByTestId('folder-upload-refused-reason').map((node) => node.textContent)
    expect(reasons).toEqual(['1 file is empty (0 bytes): upload the file again'])
    expect(refused).toHaveTextContent('W/Einreichung/Leer.pdf')
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 1 file$/)
  })

  it('says how many files are under a folder that cannot be created, and why', () => {
    const deep = Array.from({ length: 13 }, (_, index) => `d${index}`).join('/')
    renderDialog(
      buildFolderUploadPlan({
        files: [pathed('W/New.pdf'), pathed(`${deep}/a.pdf`), pathed(`${deep}/b.pdf`), pathed('W/nul/c.pdf'), pathed(`W/${'x'.repeat(121)}/d.pdf`)],
        documents: [],
        folders: [],
        currentFolderId: null,
      })
    )
    const refused = screen.getByTestId('folder-upload-refused')
    expect(refused).toHaveTextContent('4 files will be skipped')
    const reasons = within(refused).getAllByTestId('folder-upload-refused-reason').map((node) => node.textContent)
    expect(reasons).toEqual([
      '2 files are more than 12 folder levels deep · d11 / d12',
      '1 file is in a folder with a reserved name (con, prn, aux or nul): please rename it',
      '1 file is in a folder whose name is longer than 120 characters',
    ])
    expect(screen.getByTestId('folder-upload-confirm')).toHaveTextContent(/^Upload 1 file$/)
  })

  it('offers nothing to upload when every file would be skipped', () => {
    renderDialog(
      buildFolderUploadPlan({ files: [pathed('W/a.dwg')], documents: [], folders: [], currentFolderId: null, refusalOf })
    )
    expect(screen.queryByTestId('folder-upload-count-folders')).toBeNull()
    expect(screen.getByTestId('folder-upload-count-skipped')).toHaveTextContent('1')
    expect(screen.getByTestId('folder-upload-confirm')).toBeDisabled()
  })
})
