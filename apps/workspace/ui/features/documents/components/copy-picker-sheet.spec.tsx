import { fireEvent, render, screen, waitFor, within } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { CopyTargetList } from '@/lib/projects/document-copy-runs/types'
import { CopyHereContext, CopyPickerSheet, type CopyHere } from './copy-picker-sheet'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const HERE = '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7'
const OTHER = 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e'

const TARGETS: CopyTargetList = {
  targets: [
    { scope: 'project', projectId: HERE, name: 'Schule' },
    { scope: 'project', projectId: OTHER, name: 'Kita' },
    { scope: 'office_shelf', takes: 'pages' },
    { scope: 'personal' },
  ],
}

function serve(down: (url: string, method: string) => boolean = () => false): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (down(url, init?.method ?? 'GET')) throw new TypeError('Failed to fetch')
    if (url === '/api/documents/copy-targets') return Response.json(TARGETS)
    if (url === `/api/projects/${OTHER}/folders` && init?.method === 'POST') {
      return Response.json({ folder: { id: 'new', parentId: null, name: 'Neu', path: 'Neu' } }, { status: 201 })
    }
    if (url === `/api/projects/${OTHER}/folders`) {
      return Response.json({
        folders: [
          { id: 'plans', parentId: null, name: 'Pläne', path: 'Pläne', access: 'write' },
          { id: 'contracts', parentId: null, name: 'Verträge', path: 'Verträge', access: 'read' },
        ],
        rootAccess: 'write',
      })
    }
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderSheet(onPick = vi.fn(), takes: CopyHere['takes'] = 'everything', pagesOnly = false) {
  render(
    <CopyHereContext.Provider value={{ target: { scope: 'project', projectId: HERE }, takes }}>
      <CopyPickerSheet
        open
        onOpenChange={() => {}}
        title="Kopieren nach …"
        destinations={[{ folder: { id: 'site', parentId: null, name: 'Baustelle' }, label: 'Baustelle' }]}
        pagesOnly={pagesOnly}
        onPick={onPick}
      />
    </CopyHereContext.Provider>
  )
  return onPick
}

async function choose(name: string): Promise<void> {
  const trigger = await screen.findByTestId('copy-shelf-switcher')
  await waitFor(() => expect(trigger).not.toBeDisabled())
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
  fireEvent.click(screen.getByRole('option', { name }))
}

describe('CopyPickerSheet', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.unstubAllGlobals())

  it('offers this shelf and the other shelves the reader may write, never this shelf twice', async () => {
    serve()
    renderSheet()
    const trigger = await screen.findByTestId('copy-shelf-switcher')
    await waitFor(() => expect(trigger).not.toBeDisabled())
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    const options = screen.getAllByRole('option').map((option) => option.textContent)
    expect(options).toEqual(['This project', 'Kita', 'My files'])
    expect(screen.queryByRole('option', { name: 'Schule' })).toBeNull()
  })

  it('offers the library that takes pages alone for a page, and only for a page', async () => {
    serve()
    renderSheet(vi.fn(), 'everything', true)
    const trigger = await screen.findByTestId('copy-shelf-switcher')
    await waitFor(() => expect(trigger).not.toBeDisabled())
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' })
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['This project', 'Kita', 'Office library', 'My files'])
  })

  it('opens on the first other shelf for a reader who may not write this one, and never offers this one', async () => {
    serve()
    renderSheet(vi.fn(), 'nothing')
    const list = await screen.findByTestId('folder-picker-list')
    await within(list).findByTestId('folder-picker-plans')
    expect(within(list).queryByTestId('folder-picker-site')).toBeNull()
    fireEvent.pointerDown(screen.getByTestId('copy-shelf-switcher'), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Kita', 'My files'])
  })

  it('loads the folders of another shelf, keeps its read-only folders out of reach, and names the shelf on the pick', async () => {
    const fetchMock = serve()
    const onPick = renderSheet()
    await choose('Kita')
    const list = await screen.findByTestId('folder-picker-list')
    await within(list).findByTestId('folder-picker-plans')
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${OTHER}/folders`)
    expect(within(list).queryByTestId('folder-picker-site')).toBeNull()
    await waitFor(() => expect(within(list).getByTestId('folder-picker-contracts')).toBeDisabled())
    fireEvent.click(within(list).getByTestId('folder-picker-plans'))
    expect(onPick).toHaveBeenCalledWith('plans', 'Kita / Pläne', {
      target: { scope: 'project', projectId: OTHER },
      shelfName: 'Kita',
    })
  })

  it('creates a new folder on the other shelf through its own folder list', async () => {
    const fetchMock = serve()
    renderSheet()
    await choose('Kita')
    fireEvent.click(await screen.findByTestId('folder-picker-new-folder'))
    const form = await screen.findByTestId('folder-picker-new-folder-form')
    fireEvent.change(within(form).getByRole('textbox'), { target: { value: 'Neu' } })
    fireEvent.keyDown(within(form).getByRole('textbox'), { key: 'Enter' })
    await screen.findByTestId('folder-picker-new')
    expect(fetchMock).toHaveBeenCalledWith(`/api/projects/${OTHER}/folders`, expect.objectContaining({ method: 'POST' }))
  })

  it('says a folder could not be created without a connection, and leaves its name to try again', async () => {
    serve((url, method) => method === 'POST')
    renderSheet()
    await choose('Kita')
    fireEvent.click(await screen.findByTestId('folder-picker-new-folder'))
    const field = within(await screen.findByTestId('folder-picker-new-folder-form')).getByRole('textbox')
    fireEvent.change(field, { target: { value: 'Neu' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not create folder. Please try again.'))
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('Neu')
  })

  it('says the other shelves could not be loaded, and loads them on another try', async () => {
    let offline = true
    serve((url) => offline && url === '/api/documents/copy-targets')
    renderSheet(vi.fn(), 'nothing')
    expect(await screen.findByText('The other shelves could not be loaded.')).toBeInTheDocument()
    expect(screen.queryByTestId('copy-shelf-switcher')).toBeNull()

    offline = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('folder-picker-plans')).toBeInTheDocument()
    expect(screen.queryByText('The other shelves could not be loaded.')).toBeNull()
  })
})
