import type { JSX } from 'react'
import { act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { PageView } from '@/lib/pages/page-wire'
import { render, screen } from '@/test-utils'
import type { PageImportRequests } from '../lib/run-page-import'

vi.mock('sonner', () => ({ toast: { loading: vi.fn(() => 'reading'), dismiss: vi.fn(), success: vi.fn(), error: vi.fn() } }))

const POLICY = { enabled: true, nameTerms: ['Schulbau'], nameExceptions: [], contentTerms: [], detectors: [] }
vi.mock('@/adapters/api/upload-screening-policy', () => ({
  loadUploadScreeningPolicy: vi.fn(async () => POLICY),
  UploadScreeningPolicyUnavailableError: class extends Error {},
}))

const office = vi.hoisted(() => ({ created: [] as { title: string; screeningRelease: boolean }[], foldersFail: false }))
vi.mock('../lib/page-import-requests', () => ({
  pageImportRequests: (): PageImportRequests => ({
    ensureFolders: async (paths) => {
      if (office.foldersFail) throw new Error('folders')
      return Object.fromEntries(paths.map((path) => [path, path]))
    },
    upload: async (file) => file.name,
    createPage: async ({ title, released }) => {
      office.created.push({ title, screeningRelease: released })
      return { id: title, title, contentHash: 'h' } as PageView
    },
    savePage: async () => undefined,
    refusalOf: () => ({ screened: false, endsImport: false }),
  }),
}))

import { usePageImport, type PageImport, type PageImportOptions } from '../hooks/use-page-import'
import { EXPORT_FILES, zipFile } from '../lib/page-export.fixtures'
import { PageImportDialog } from './page-import-dialog'

const SHELF = { source: 'project', projectId: 'p1', endpoints: { folders: '/api/projects/p1/folders' } } as unknown as PageImportOptions['shelf']
const refusalOf: PageImportOptions['refusalOf'] = () => null

function setup() {
  const held: { current: PageImport | null } = { current: null }
  const onUploadAsFiles = vi.fn()
  const onOpenPage = vi.fn()
  const onImported = vi.fn()
  function Harness(): JSX.Element {
    const pageImport = usePageImport({ shelf: SHELF, folders: [], refusalOf, onImported })
    held.current = pageImport
    return <PageImportDialog pageImport={pageImport} onUploadAsFiles={onUploadAsFiles} onOpenPage={onOpenPage} />
  }
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <Harness />
    </I18nProvider>
  )
  const drop = async (files: File[], step: string): Promise<{ goesOn: Promise<File[]> }> => {
    let goesOn: Promise<File[]> = Promise.resolve([])
    act(() => {
      goesOn = (held.current as PageImport).offer(files, null)
    })
    await waitFor(() => expect(screen.getByTestId('page-import-dialog')).toHaveAttribute('data-step', step))
    return { goesOn }
  }
  return { drop, held, onUploadAsFiles, onOpenPage, onImported }
}

const EXPORT = zipFile('Export-1b2c.zip', EXPORT_FILES)
const NOTE = new File(['x'], 'Notiz.pdf', { type: 'application/pdf' })
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))

describe('PageImportDialog', () => {
  beforeEach(() => {
    office.created.length = 0
    office.foldersFail = false
  })

  it('names what an export holds, brings it in and opens the top page', async () => {
    const { drop, onOpenPage, onImported } = setup()
    const { goesOn } = await drop([EXPORT, NOTE], 'offer')
    expect(screen.getByRole('heading', { name: '5 Seiten aus Notion übernehmen?' })).toBeInTheDocument()
    expect(screen.getByTestId('page-import-top-pages')).toHaveTextContent('Bürohandbuch4 Seiten darin')

    await userEvent.click(screen.getByTestId('page-import-release'))
    await press('Als Seiten übernehmen')
    await waitFor(() => expect(screen.getByRole('heading', { name: '5 Seiten übernommen' })).toBeInTheDocument())
    expect(office.created).toContainEqual({ title: 'Schulbau', screeningRelease: true })
    expect(office.created).toContainEqual({ title: 'Wohnhaus', screeningRelease: false })
    expect(onImported).toHaveBeenCalledOnce()

    await press('„Bürohandbuch“ öffnen')
    expect(onOpenPage).toHaveBeenCalledWith(expect.objectContaining({ title: 'Bürohandbuch' }))
    expect(await goesOn).toEqual([NOTE])
  })

  it('names a page the office holds back when nobody released it', async () => {
    const { drop } = setup()
    await drop([EXPORT], 'offer')
    await press('Als Seiten übernehmen')
    await waitFor(() => expect(screen.getByTestId('page-import-left-out')).toHaveTextContent('Vom Büro zurückgehaltenBürohandbuch/Projekte/Schulbau'))
    expect(office.created.map(({ title }) => title)).not.toContain('Schulbau')
  })

  it.each([
    ['Nur als Dateien hochladen', [EXPORT, NOTE]],
    ['Abbrechen', []],
  ])('lets the whole drop go on after "%s" as chosen', async (choice, left) => {
    const { drop } = setup()
    const { goesOn } = await drop([EXPORT, NOTE], 'offer')
    await press(choice)
    expect(await goesOn).toEqual(left)
    expect(office.created).toEqual([])
    expect(screen.queryByTestId('page-import-dialog')).toBeNull()
  })

  it('leaves any other archive to the ordinary upload', async () => {
    const { held } = setup()
    const plans = zipFile('Pläne.zip', { 'Pläne/EG.pdf': 'x' })
    await expect(act(() => (held.current as PageImport).offer([plans], null))).resolves.toEqual([plans])
    expect(screen.queryByTestId('page-import-dialog')).toBeNull()
  })

  it('says which format to choose for an export made in another one', async () => {
    const { drop } = setup()
    await drop([zipFile('Export-1b2c.zip', { 'Bürohandbuch a1b2c3d4e5f60718293a4b5c6d7e8f90.html': '<html></html>' })], 'otherFormat')
    expect(screen.getByText(/als HTML erstellt.*„Markdown & CSV“/)).toBeInTheDocument()
  })

  it('keeps the offer when the import could not begin', async () => {
    office.foldersFail = true
    const { drop } = setup()
    await drop([EXPORT], 'offer')
    await press('Als Seiten übernehmen')
    expect(await screen.findByTestId('page-import-problem')).toHaveTextContent('es wurde nichts angelegt')
    expect(screen.getByRole('button', { name: 'Als Seiten übernehmen' })).toBeEnabled()
  })

  it('takes the archive picked in the dialog, and says so when it is not an export', async () => {
    const { held, onUploadAsFiles } = setup()
    act(() => held.current?.choose(null))
    const input = screen.getByTestId('page-import-input')
    await userEvent.upload(input, zipFile('Pläne.zip', { 'EG.pdf': 'x' }))
    expect(await screen.findByTestId('page-import-problem')).toHaveTextContent('In „Pläne.zip“ sind keine Seiten aus Notion.')

    await userEvent.upload(screen.getByTestId('page-import-input'), EXPORT)
    await userEvent.click(await screen.findByRole('button', { name: 'Nur als Dateien hochladen' }))
    await waitFor(() => expect(onUploadAsFiles).toHaveBeenCalledWith([EXPORT], null))
  })
})
