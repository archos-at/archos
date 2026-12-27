import type { JSX } from 'react'
import { fireEvent, render, screen, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '@/mocks/server'
import { resetKit, useFakeStream } from '@/features/cards/components/proposal-test-kit'
import { suggestionsByFolder } from '@/features/documents/lib/filing-suggestions'
import {
  INTAKE_COMPLETED,
  INTAKE_FILING,
  INTAKE_READING,
  INTAKE_READY,
  INTAKE_WAITING,
} from '@/app/dev/_fixtures/project-intake'
import {
  FILING_FOLDERS_UPLOADED,
  FILING_PROJECT_FOLDER,
  FILING_SCREENING,
  FILING_SCREENING_READONLY,
  fakeFilingClient,
} from '@/app/dev/_fixtures/project-setup-filing'
import type { IntakeView } from '@/lib/project-intake/types'
import type { FilingSetupClient } from '../filing/filing-client'
import { SetupFooter, StepFooterProvider, useStepFooterChannel } from '../setup-frame'
import { FilingStep, type FilingStepProps } from './filing-step'

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
      projectFormats: true,
    },
  }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const onFiles = vi.fn()
const onNext = vi.fn()
const onGoTo = vi.fn()

function Framed(props: FilingStepProps): JSX.Element {
  const footer = useStepFooterChannel()
  return (
    <StepFooterProvider value={footer.channel}>
      <FilingStep {...props} />
      <SetupFooter
        step="filing"
        progress={footer.progress}
        ownsPrimary={footer.ownsPrimary}
        slotRef={footer.slotRef}
        onNext={props.onNext}
      />
    </StepFooterProvider>
  )
}

function setup(view: IntakeView, props: Partial<FilingStepProps> = {}, client?: FilingSetupClient) {
  const used = client ?? fakeFilingClient(FILING_SCREENING, [])
  return {
    client: used,
    ...render(
      <Framed
        view={view}
        projectId={view.projectId}
        busy={false}
        canDecide
        canUpload
        uploading={false}
        onDecide={async () => true}
        onFiles={onFiles}
        onReread={() => undefined}
        onNext={onNext}
        onGoTo={onGoTo}
        client={used}
        {...props}
      />
    ),
  }
}

const row = (path: string): HTMLElement => {
  const found = screen.getAllByTestId('filing-tree-row').find((element) => element.dataset.path === path)
  if (!found) throw new Error(`no row ${path}`)
  return found
}

const openTree = () => fireEvent.click(screen.getByRole('button', { name: 'Adjust' }))

const footer = (): HTMLElement => screen.getByTestId('intake-setup-footer')

describe('when the reading of the upload starts', () => {
  const change = (view: IntakeView, props: Partial<FilingStepProps> = {}) => {
    onGoTo.mockClear()
    const { rerender, client } = setup(INTAKE_WAITING, props)
    rerender(
      <Framed
        view={view} projectId={view.projectId} busy={false} canDecide canUpload uploading={false} onDecide={async () => true}
        onFiles={onFiles} onReread={() => undefined} onNext={onNext} onGoTo={onGoTo} client={client} {...props}
      />
    )
  }

  it('goes on to the reading by itself, where the findings arrive', () => {
    change(INTAKE_READING)
    expect(onGoTo).toHaveBeenCalledWith('reading')
  })

  it('goes on as soon as the files have arrived, before the reading of them starts', () => {
    change({ ...INTAKE_WAITING, counts: { ...INTAKE_WAITING.counts, unreadDocuments: 4 } })
    expect(onGoTo).toHaveBeenCalledWith('reading')
  })

  it('stays when a file failed, so the person sees which', () => {
    change(INTAKE_READING, { uploadsFailed: true })
    expect(onGoTo).not.toHaveBeenCalled()
  })

  it('stays when the person came back to it during a reading', () => {
    onGoTo.mockClear()
    setup(INTAKE_READING)
    expect(onGoTo).not.toHaveBeenCalled()
  })
})

describe('going on without documents', () => {
  it('skips the reading step, which has nothing to read, and asks the questions', () => {
    setup({ ...INTAKE_WAITING, counts: { ...INTAKE_WAITING.counts, documentsRead: 0, unreadDocuments: 0 } })
    fireEvent.click(within(footer()).getAllByRole('button', { name: /Ohne Unterlagen weiter|without documents/i })[0]!)
    expect(onGoTo).toHaveBeenCalledWith('questions')
    expect(onNext).not.toHaveBeenCalled()
  })
})

describe('FilingStep', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('choosing the project folder', () => {
    it('says what goes up before anything is sent, and shows the folders on demand', async () => {
      setup(INTAKE_WAITING)
      fireEvent.change(screen.getByTestId('project-upload-folder-input'), { target: { files: FILING_PROJECT_FOLDER } })

      const card = await screen.findByTestId('filing-choice-card')
      expect(card).toHaveTextContent('Wohnbau Nord')
      expect(screen.queryByTestId('filing-choice')).toBeNull()
      expect(onFiles).not.toHaveBeenCalled()
      openTree()
      expect(screen.getByTestId('filing-choice')).toBeInTheDocument()
      expect(row('Wohnbau Nord/01_Grundlagen')).toHaveTextContent('3 · 4 MB')
    })

    it('sends picked loose files straight to the upload: there is no tree to confirm', async () => {
      setup(INTAKE_WAITING)
      const loose = new File(['x'], 'Lageplan.pdf', { type: 'application/pdf' })
      fireEvent.change(screen.getByTestId('project-upload-input'), { target: { files: [loose] } })
      await vi.waitFor(() => expect(onFiles).toHaveBeenCalledWith([loose]))
      expect(screen.queryByTestId('filing-choice')).toBeNull()
    })
  })

  describe('the tree', () => {
    it('proposes backups, temporary folders and old states out, and says so', async () => {
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER })
      expect(screen.getByTestId('filing-summary')).toHaveTextContent(/files stay here: .*(old states|backups)/)
      openTree()
      expect(row('Wohnbau Nord/Backup')).toHaveAttribute('data-state', 'out')
      expect(row('Wohnbau Nord/Backup')).toHaveTextContent('backup')
      expect(row('Wohnbau Nord/temp')).toHaveAttribute('data-state', 'out')
      expect(row('Wohnbau Nord/03_Einreichung')).toHaveAttribute('data-state', 'partial')
      expect(screen.getByTestId('filing-choice')).toHaveTextContent('15 of 19')
      expect(await within(footer()).findByRole('button', { name: 'Upload 12 files' })).toBeInTheDocument()
    })

    it('uploads only the folders switched on, through the project upload', async () => {
      const user = userEvent.setup()
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER })
      openTree()
      await user.click(within(row('Wohnbau Nord/02_Bestand')).getByRole('checkbox', { name: 'Upload “02_Bestand”' }))
      expect(row('Wohnbau Nord/02_Bestand')).toHaveAttribute('data-state', 'out')

      await user.click(await within(footer()).findByRole('button', { name: 'Upload 10 files' }))

      expect(onFiles).toHaveBeenCalledTimes(1)
      const sent = (onFiles.mock.calls[0]?.[0] as File[]).map((file) => file.webkitRelativePath)
      expect(sent).toHaveLength(13)
      expect(sent.some((path) => path.includes('/02_Bestand/') || path.includes('/Backup/') || path.includes('/_alt/'))).toBe(false)
    })

    it('keeps the choice until the upload runs, so a cancelled dialog loses nothing', async () => {
      const user = userEvent.setup()
      const client = fakeFilingClient(FILING_SCREENING, [])
      const props = { initialChoice: FILING_PROJECT_FOLDER, client }
      const { rerender } = setup(INTAKE_WAITING, props, client)
      const framed = (uploading: boolean) => (
        <Framed
          view={INTAKE_WAITING} projectId={INTAKE_WAITING.projectId} busy={false} canDecide canUpload uploading={uploading}
          onDecide={async () => true} onFiles={onFiles} onReread={() => undefined} onNext={onNext} onGoTo={onGoTo} {...props}
        />
      )
      await user.click(await within(footer()).findByRole('button', { name: 'Upload 12 files' }))
      rerender(framed(false))
      expect(screen.getByTestId('filing-choice-card')).toBeInTheDocument()
      rerender(framed(true))
      expect(screen.queryByTestId('filing-choice-card')).toBeNull()
      expect(screen.getByTestId('filing-uploading')).toBeInTheDocument()
    })

    it('takes a folder dropped before the step was open', async () => {
      const onFolderTaken = vi.fn()
      setup(INTAKE_WAITING, { folder: FILING_PROJECT_FOLDER, onFolderTaken })
      expect(await screen.findByTestId('filing-choice-card')).toBeInTheDocument()
      expect(onFolderTaken).toHaveBeenCalled()
      expect(onFiles).not.toHaveBeenCalled()
    })

    it('says which files are kept without being read, and how a drawing can be read', () => {
      const pathed = (path: string): File => {
        const file = new File(['x'], path.split('/').pop()!)
        Object.defineProperty(file, 'webkitRelativePath', { value: path })
        return file
      }
      setup(INTAKE_WAITING, { initialChoice: ['Haus/EG.pdf', 'Haus/EG.dwg', 'Haus/Post/Anfrage.eml', 'Haus/film.mov'].map(pathed) })
      expect(screen.getByTestId('filing-uploading-count')).toHaveTextContent('3 files will be uploaded')
      expect(screen.getByTestId('filing-summary')).toHaveTextContent('1 file stays here')
      const note = screen.getByTestId('filing-unread-note')
      expect(note).toHaveTextContent('1 CAD drawing (.dwg) and 1 e-mail (.eml, .msg)')
      expect(note).toHaveTextContent('as DXF or PDF too')
    })

    describe('a folder with e-mails', () => {
      const mail = (): File => {
        const file = new File(['x'], 'Anfrage.eml')
        Object.defineProperty(file, 'webkitRelativePath', { value: 'Haus/Post/Anfrage.eml' })
        return file
      }
      const send = async (): Promise<void> => {
        const button = await screen.findByRole('button', { name: /Upload 1 file/ })
        await vi.waitFor(() => expect(button).toBeEnabled())
        fireEvent.click(button)
      }

      it('keeps them with the uploader and the leads unless the person says otherwise', async () => {
        const file = mail()
        setup(INTAKE_WAITING, { initialChoice: [file] })
        expect(screen.getByRole('radio', { name: /Only me and the project leads/ })).toBeChecked()
        await send()
        expect(onFiles).toHaveBeenCalledWith([file])
      })

      it('hands the answer on with the upload', async () => {
        const file = mail()
        setup(INTAKE_WAITING, { initialChoice: [file] })
        fireEvent.click(screen.getByRole('radio', { name: /Everyone in the project/ }))
        await send()
        expect(onFiles).toHaveBeenCalledWith([file], expect.objectContaining({ mailsReleased: true }))
      })
    })

    it('asks nothing about e-mails when there are none', () => {
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER })
      expect(screen.queryByTestId('filing-mail-question')).toBeNull()
    })

    it('discards a choice without sending anything', async () => {
      const user = userEvent.setup()
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER })
      await user.click(screen.getByRole('button', { name: 'Choose another folder' }))
      expect(screen.queryByTestId('filing-choice-card')).toBeNull()
      expect(screen.getByTestId('intake-upload-zone')).toBeInTheDocument()
      expect(onFiles).not.toHaveBeenCalled()
    })
  })

  describe('sensitive data', () => {
    it("names what the office's list keeps on the server of the choice, and where", async () => {
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER })
      openTree()
      expect(await screen.findByTestId('filing-held')).toHaveTextContent('3 files stay on the server')
      expect(screen.getByTestId('filing-screening')).toHaveTextContent('Matches for “Honorar” and “Vertrag”')
      expect(row('Wohnbau Nord/07_Honorare')).toHaveTextContent('2 stay here')
      expect(row('Wohnbau Nord/06_Verträge')).toHaveTextContent('1 stays here')
    })

    it('lets a project manager set an office term aside for this project, previewed before it is saved', async () => {
      const user = userEvent.setup()
      const client = fakeFilingClient(FILING_SCREENING, [])
      const save = vi.spyOn(client, 'saveScreening')
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER }, client)
      openTree()

      await user.click(await screen.findByRole('button', { name: 'Adjust for this project' }))
      const editor = await screen.findByTestId('filing-screening-editor')
      await user.click(within(editor).getByRole('button', { name: '“Vertrag” applies in this project' }))
      expect(within(editor).getByTestId('filing-screening-preview')).toHaveTextContent('With this list, 2 files stay on the server.')
      expect(screen.getByTestId('filing-held')).toHaveTextContent('2 files stay on the server')
      await user.click(within(editor).getByRole('button', { name: 'Save for the project' }))

      expect(save).toHaveBeenCalledWith(INTAKE_WAITING.projectId, { addedNameTerms: [], removedNameTerms: ['Vertrag'] })
      await vi.waitFor(() => expect(screen.queryByTestId('filing-screening-editor')).toBeNull())
      expect(screen.getByTestId('filing-screening')).toHaveTextContent("this project's list")
    })

    it('shows the list without a way to change it to a member who does not manage the project', async () => {
      const user = userEvent.setup()
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER }, fakeFilingClient(FILING_SCREENING_READONLY, []))
      openTree()
      expect(await screen.findByText('Only someone who manages the project can change its list.')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Adjust for this project' })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'See who opens what' }))
      expect(within(await screen.findByTestId('filing-access')).queryByRole('button', { name: /Restrict/ })).toBeNull()
    })

    it('waits with the upload while the list cannot be read, and offers to load it again', async () => {
      const client = fakeFilingClient(FILING_SCREENING, [])
      client.loadScreening = vi.fn().mockRejectedValue(new Error('down'))
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER }, client)
      expect(await screen.findByRole('button', { name: 'Load again' })).toBeInTheDocument()
      fireEvent.click(within(footer()).getByRole('button', { name: /Upload 15 files/ }))
      expect(onFiles).not.toHaveBeenCalled()
    })
  })

  describe('folder access', () => {
    it("lists the choice's top folders as new, with the way to restrict one before its files arrive", async () => {
      const user = userEvent.setup()
      const client = fakeFilingClient(FILING_SCREENING, [])
      const ensure = vi.spyOn(client, 'ensureFolder')
      setup(INTAKE_WAITING, { initialChoice: FILING_PROJECT_FOLDER }, client)
      openTree()

      expect(screen.getByTestId('filing-access-summary')).toHaveTextContent('Everyone in the project sees every folder')
      await user.click(await screen.findByRole('button', { name: 'Restrict a folder' }))
      const access = await screen.findByTestId('filing-access')
      const paths = within(access)
        .getAllByTestId('filing-access-row')
        .map((element) => element.dataset.path)
      expect(paths).toContain('Wohnbau Nord/07_Honorare')
      expect(paths).not.toContain('Wohnbau Nord/Backup')
      await user.click(within(access).getByRole('button', { name: 'Restrict “07_Honorare” before uploading' }))
      expect(ensure).toHaveBeenCalledWith(INTAKE_WAITING.projectId, 'Wohnbau Nord/07_Honorare')
    })

    it("shows who opens each of the project's folders", async () => {
      const user = userEvent.setup()
      setup(INTAKE_READY, {}, fakeFilingClient(FILING_SCREENING, FILING_FOLDERS_UPLOADED))
      const summary = screen.getByTestId('filing-access-summary')
      await vi.waitFor(() => expect(summary).toHaveTextContent('2 folders are restricted'))
      await user.click(within(summary).getByRole('button', { name: 'Manage access' }))
      const access = await screen.findByTestId('filing-access')
      const fees = within(access)
        .getAllByTestId('filing-access-row')
        .find((element) => element.dataset.path === 'Wohnbau Nord/07_Honorare')
      expect(fees).toHaveTextContent('Only the people on its own list')
      expect(within(access).getAllByTestId('filing-access-row')[0]).toHaveTextContent('Everyone in the project, by project role')
      expect(within(access).getByRole('button', { name: 'Change access to “07_Honorare”' })).toBeInTheDocument()
    })
  })

  describe("the agent's open filing suggestions", () => {
    const [permits] = INTAKE_FILING
    const onSettled = vi.fn()
    const filing = (entries = suggestionsByFolder(INTAKE_FILING)) => ({ filing: { entries, onSettled } })
    let current = permits.proposal

    beforeEach(() => {
      useFakeStream()
      current = permits.proposal
      server.use(
        http.get('/api/proposals/:id', ({ params }) =>
          HttpResponse.json({ proposal: INTAKE_FILING.find((entry) => entry.proposal.id === params.id)?.proposal ?? current })
        ),
        http.post(`/api/proposals/${permits.proposal.id}/apply`, () => {
          current = { ...permits.proposal, status: 'applied', canDecide: false, results: [] }
          return HttpResponse.json({ proposal: current })
        })
      )
    })
    afterEach(resetKit)

    it('renders the filing bar, one line per target folder with the files that go there', async () => {
      setup(INTAKE_READY, filing())

      const section = screen.getByTestId('intake-filing')
      expect(within(section).getByRole('heading', { name: 'Filing' })).toBeInTheDocument()
      const bar = within(section).getByTestId('filing-bar')
      expect(bar).toHaveAttribute('role', 'group')
      const lines = within(bar).getAllByTestId('filing-bar-line')
      expect(lines).toHaveLength(2)
      expect(lines[0]).toHaveTextContent('Behörde/Bescheide')
      expect(lines[0]).toHaveTextContent('2 files')
      expect(lines[0]).toHaveTextContent('Bescheid_MA37_Aufstockung.pdf, Stellungnahme_MA19_Ortsbild.pdf')
      expect(lines[1]).toHaveTextContent('Gutachten')
      expect(within(lines[1]).getByText('new')).toBeInTheDocument()
      expect(await within(lines[1]).findByRole('button', { name: 'Create and move' })).toBeInTheDocument()
    })

    it('applies through the proposals service and tells the page to re-read', async () => {
      const user = userEvent.setup()
      setup(INTAKE_READY, filing())

      const [permitsLine] = screen.getAllByTestId('filing-bar-line')
      await user.click(await within(permitsLine).findByRole('button', { name: 'Move' }))

      expect(await screen.findByText('Moved to “Behörde/Bescheide”.')).toBeInTheDocument()
      await vi.waitFor(() => expect(onSettled).toHaveBeenCalled())
    })

    it('draws nothing when there is no open suggestion', () => {
      setup(INTAKE_READY, filing([]))
      expect(screen.queryByTestId('intake-filing')).toBeNull()
    })

    it('draws nothing once the setup is finished', () => {
      setup(INTAKE_COMPLETED, filing())
      expect(screen.queryByTestId('intake-filing')).toBeNull()
    })
  })
})
