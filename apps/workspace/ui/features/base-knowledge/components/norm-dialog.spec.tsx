import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { NormProposal, NormRecognition } from '@/lib/base-knowledge/wire'
import { NormDialog } from './norm-dialog'

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const proposal = (entryId: string, overrides: Partial<NormProposal> = {}): NormProposal => ({
  entryId,
  documentId: `doc-${entryId}`,
  fileName: `${entryId}.pdf`,
  kind: 'technical_standard',
  designation: 'ÖNORM B 8110-3',
  editionLabel: '2020-03-15',
  topicId: null,
  editionOf: null,
  duplicate: false,
  ...overrides,
})

const RECOGNITION: NormRecognition = {
  proposals: [
    proposal('plan', { designation: null, editionLabel: null, fileName: 'Haus_A_Weisung_Entwurf.pdf', kind: 'authority_directive' }),
    proposal('dup', {
      designation: 'ÖNORM B 1600',
      editionLabel: '2017-04-01',
      editionOf: { entryId: 'edition_b1600', designation: 'ÖNORM B 1600', editionLabel: '2017-04-01' },
      duplicate: true,
      heldEditions: ['2017-04-01'],
      upload: true,
    }),
  ],
  plain: [
    { documentId: 'doc-a', fileName: 'a.pdf', folderId: null, folderPath: null, platformHeld: false },
    { documentId: 'doc-oib', fileName: 'OIB-RL 4.pdf', folderId: 'f-1', folderPath: 'Pläne/Einreichung', platformHeld: true },
  ],
  topics: { rootId: 'root', folders: [], nextCursor: null },
}

function renderDialog(onSettled = vi.fn(), onClose = vi.fn()) {
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <NormDialog recognition={RECOGNITION} onClose={onClose} onSettled={onSettled} />
    </I18nProvider>,
  )
  return { onSettled, onClose }
}

afterEach(() => {
  vi.unstubAllGlobals()
  toast.mockReset()
  for (const fn of [toast.success, toast.warning, toast.error]) fn.mockReset()
})

describe('NormDialog', () => {
  it('says plainly that an uploaded duplicate is deleted, and where the other files lie', () => {
    renderDialog()
    const dialog = screen.getByTestId('norm-dialog')
    expect(within(dialog).getByTestId('norm-dialog-info').textContent).toBe(
      'diese Ausgabe liegt schon unter Normen & Richtlinien; beim Bestätigen wird diese hochgeladene Datei gelöscht',
    )
    expect(within(dialog).getByTestId('norm-dialog-plain').textContent).toMatch(
      /^2 weitere Dateien sind keine Normen und liegen, wo sie hochgeladen wurden\. Darunter eine Richtlinie, die \S+ schon kennt\.$/,
    )
  })

  it('checks the edition as the person types it, as the server will, and says a duplicate from an Ordner folder goes back there', async () => {
    const recognition: NormRecognition = {
      ...RECOGNITION,
      proposals: [
        proposal('newer', {
          designation: 'ÖNORM B 1600',
          editionLabel: '2023-02-01',
          editionOf: { entryId: 'edition_b1600', designation: 'ÖNORM B 1600', editionLabel: '2017-04-01' },
          heldEditions: ['2017-04-01'],
          upload: false,
        }),
      ],
    }
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <NormDialog recognition={recognition} onClose={vi.fn()} onSettled={vi.fn()} />
      </I18nProvider>,
    )
    const user = userEvent.setup()
    expect(screen.getByTestId('norm-dialog-info').textContent).toBe('neue Ausgabe von ÖNORM B 1600 (bisher 2017-04-01)')
    const edition = screen.getByRole('textbox', { name: 'Ausgabe: newer.pdf' })
    await user.clear(edition)
    await user.type(edition, ' 2017-04-01')
    expect(screen.getByTestId('norm-dialog-info').textContent).toBe(
      'diese Ausgabe liegt schon unter Normen & Richtlinien; beim Bestätigen geht die Datei als normale Datei zurück in ihren Ordner',
    )
  })

  it('prefills the cover’s edition and designation, says where they disagreed with the file name, and stops saying so once edited', async () => {
    const recognition: NormRecognition = {
      ...RECOGNITION,
      proposals: [
        proposal('cover', {
          fileName: 'OENORM_B_1601_2017-04-01.pdf',
          designation: 'ÖNORM B 1600',
          editionLabel: '2023-02-01',
          coverOverrode: [
            { field: 'designation', fileName: 'ÖNORM B 1601' },
            { field: 'editionLabel', fileName: '2017-04-01' },
          ],
        }),
        proposal('named', { coverOverrode: [] }),
      ],
    }
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <NormDialog recognition={recognition} onClose={vi.fn()} onSettled={vi.fn()} />
      </I18nProvider>,
    )
    const edition = screen.getByRole('textbox', { name: 'Ausgabe: OENORM_B_1601_2017-04-01.pdf' })
    const designation = screen.getByRole('textbox', { name: 'Bezeichnung: OENORM_B_1601_2017-04-01.pdf' })
    expect(edition).toHaveValue('2023-02-01')
    expect(edition).toHaveAccessibleDescription('Ausgabe laut Titelseite (Dateiname: 2017-04-01)')
    expect(designation).toHaveValue('ÖNORM B 1600')
    expect(designation).toHaveAccessibleDescription('Bezeichnung laut Titelseite (Dateiname: ÖNORM B 1601)')
    expect(screen.getAllByTestId('norm-dialog-cover-edition')).toHaveLength(1)

    await userEvent.type(edition, '5')
    expect(screen.queryByTestId('norm-dialog-cover-edition')).not.toBeInTheDocument()
    expect(screen.getByTestId('norm-dialog-cover-designation')).toBeInTheDocument()
  })

  it('drops a row set to Keine Norm and sums up what happened', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        results: [
          { entryId: 'plan', outcome: 'not_norm', error: null },
          { entryId: 'dup', outcome: 'duplicate_removed', error: null },
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const { onSettled } = renderDialog()
    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'Art: Haus_A_Weisung_Entwurf.pdf' }))
    await user.click(await screen.findByRole('option', { name: 'Keine Norm' }))
    expect((screen.getByRole('textbox', { name: 'Ausgabe: Haus_A_Weisung_Entwurf.pdf' }) as HTMLInputElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Bestätigen' }))

    await waitFor(() => expect(onSettled).toHaveBeenCalled())
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(String(init.body))).toEqual({
      rows: [
        { entryId: 'plan', notNorm: true },
        { entryId: 'dup', editionLabel: '2017-04-01' },
      ],
    })
    expect(toast.success).toHaveBeenCalledWith('1 als normale Datei behalten, 1 Duplikat verworfen')
  })

  it('offers no other kind for a new edition, whose kind is the one of the norm it belongs to', async () => {
    renderDialog()
    await userEvent.click(screen.getByRole('combobox', { name: 'Art: dup.pdf' }))
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual(['Norm', 'Keine Norm'])
  })

  it('leaves everything proposed on Später', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { onClose } = renderDialog()
    await userEvent.click(screen.getByRole('button', { name: 'Später' }))
    expect(onClose).toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('warten unter Normen & Richtlinien auf Bestätigung'))
  })
})

describe('NormDialog with a destination', () => {
  const recognition: NormRecognition = {
    proposals: [proposal('doc-1', { fileName: 'OENORM_B_8110-3_2020.pdf' })],
    plain: [],
    topics: { rootId: null, folders: [], nextCursor: null },
  }

  function renderWithDestination(confirm = vi.fn(async () => undefined)) {
    const onSettled = vi.fn()
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <NormDialog
          recognition={recognition}
          onClose={vi.fn()}
          onSettled={onSettled}
          destination={{ description: 'Wohin damit?', laterNotice: 'Bleibt hier.', notNorm: false, choice: <p>Ziel wählen</p>, confirm }}
        />
      </I18nProvider>,
    )
    return { confirm, onSettled }
  }

  it('shows the values without a topic, its own description and choice, and hands the confirmed rows to the destination', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { confirm, onSettled } = renderWithDestination()
    const table = screen.getByRole('table', { name: '1 Norm erkannt' })
    expect(within(table).getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Art', 'Bezeichnung', 'Ausgabe'])
    expect(screen.getByText('Wohin damit?')).toBeInTheDocument()
    expect(screen.getByText('Ziel wählen')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('combobox', { name: 'Art: OENORM_B_8110-3_2020.pdf' }))
    expect(await screen.findByRole('option', { name: 'Richtlinie' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Keine Norm' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Bestätigen' }))

    await waitFor(() => expect(onSettled).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledWith([
      { entryId: 'doc-1', kind: 'technical_standard', designation: 'ÖNORM B 8110-3', editionLabel: '2020-03-15', topicId: null },
    ])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stays open and says why when the destination refuses', async () => {
    const { onSettled } = renderWithDestination(vi.fn(async () => Promise.reject(new Error('Ausgabe fehlt noch.'))))
    await userEvent.click(screen.getByRole('button', { name: 'Bestätigen' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Ausgabe fehlt noch.'))
    expect(onSettled).not.toHaveBeenCalled()
    expect(screen.getByTestId('norm-dialog')).toBeInTheDocument()
  })
})
