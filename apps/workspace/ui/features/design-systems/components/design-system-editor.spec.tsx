import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import brandDesign from '@/shared/document-design/default/design.json'
import { I18nProvider } from '@/i18n'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { takeCarried } from '@/shared/carried-to-chat'
import { OfficeLookProvider } from '../office-look'
import { DesignSystemEditor } from './design-system-editor'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

const ID = '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44'
const PROJECT = '0b3c9d2e-1f4a-4b5c-8d6e-7f8091a2b3c4'

const design = (): DesignJson => ({
  ...(structuredClone(brandDesign) as unknown as DesignJson),
  name: 'Büro Berger',
})

const detail = {
  id: ID,
  name: 'Büro Berger',
  scope: 'organization',
  revision: 'a'.repeat(64),
  design: design(),
  readme: '# Regeln\n',
  manifest: { fonts: [] },
  files: [],
}

type Call = { url: string; method: string; body: unknown }

function office(
  scope: 'organization' | 'platform',
  patch: (body: { design: DesignJson }) => Response = () =>
    Response.json({ designSystem: { ...detail, projectId: null, unusedFiles: [] } })
) {
  const calls: Call[] = []
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url: input, method, body })
    if (input.startsWith('/api/design-systems/resolved')) {
      return Response.json({
        designSystem: {
          id: scope === 'platform' ? 'platform-default' : ID,
          name: 'x',
          scope,
          revision: 'r',
          projectId: null,
        },
      })
    }
    if (method === 'PATCH') return patch(body)
    if (method === 'POST')
      return Response.json(
        { designSystem: { ...detail, projectId: null, unusedFiles: [] } },
        { status: 201 }
      )
    return Response.json({ designSystem: { ...detail, scope } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

const renderEditor = (props: { canManage: boolean; projectId?: string; designsInChat?: boolean }) =>
  render(
    <I18nProvider initialLocale="de" fixedLocale>
      <OfficeLookProvider officeName="Büro Berger" rights={{ canManage: props.canManage, designsInChat: true, holder: 'o:u' }}>
        <DesignSystemEditor designsInChat {...props} />
      </OfficeLookProvider>
    </I18nProvider>
  )

const textRow = () => screen.getByLabelText('Hex-Wert von Text')

afterEach(() => vi.unstubAllGlobals())

describe('DesignSystemEditor', () => {
  it('loads the office’s own system: its slots, faces, rules and files', async () => {
    office('organization')
    renderEditor({ canManage: true })
    expect(await screen.findByDisplayValue('Büro Berger')).toBeTruthy()
    expect((textRow() as HTMLInputElement).value).toBe('#2e2c29')
    expect(within(screen.getByTestId('design-system-typeface')).getByRole('combobox').textContent).toContain('General Sans')
    expect(screen.getByTestId('design-system-sample-page').textContent).toContain('Büro Berger')
    expect(screen.getAllByDisplayValue('General Sans').length).toBeGreaterThan(0)
    expect(screen.getByDisplayValue('# Regeln')).toBeTruthy()
    expect(within(screen.getByTestId('design-system-file-logo')).getByText('SVG')).toBeTruthy()
    expect(screen.queryByTestId('design-system-save-bar')).toBeNull()
  })

  it('lets the office choose its design language and add its own words, drawn at once and saved together', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    const titles = within(await screen.findByRole('group', { name: 'Akzent für' })).getByRole('radio', { name: 'Titel' })
    await userEvent.click(titles)
    await userEvent.click(screen.getByRole('radio', { name: 'Raster' }))
    expect(screen.getByText('Das Haus öffnet sich zum Garten.').getAttribute('style')).toContain('color: #c42b1c')
    const words = screen.getByLabelText('In eigenen Worten')
    await userEvent.clear(words)
    await userEvent.type(words, 'Titel klein.')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
      readme: 'Titel klein.',
      design: { language: { titles: 'quiet', accent: 'titles', tables: 'grid', corners: 'square' } },
    })
  })

  it('shows the design language to someone who may not change it, and takes no choice from them', async () => {
    office('organization')
    renderEditor({ canManage: false })
    expect(await screen.findByRole('radio', { name: 'Raster' })).toBeDisabled()
  })

  it('shows a picked highlight colour on the sample page at once, then saves it', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    await userEvent.click(screen.getByRole('button', { name: '#1d4ed8 verwenden' }))
    const page = screen.getByTestId('design-system-sample-page')
    expect(page.innerHTML).toContain('color: #1d4ed8')
    expect(screen.getByText('Ungespeicherte Änderungen')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    const patch = calls.find((call) => call.method === 'PATCH') as Call & {
      body: { design: DesignJson }
    }
    expect((patch.body.design.color.accent as { value: string }).value).toBe('#1d4ed8')
    expect((patch.body.design.color.accentSoft as { value: string }).value).toBe('#e8edfb')
  })

  it('saves an edit through design-system-update', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    await userEvent.clear(textRow())
    await userEvent.type(textRow(), '#1a1a1a')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    const patch = calls.find((call) => call.method === 'PATCH') as Call & {
      body: { design: DesignJson; readme: string }
    }
    expect(patch.url).toBe(`/api/design-systems/${ID}`)
    expect((patch.body.design.color.text as { value: string }).value).toBe('#1a1a1a')
    expect(patch.body.readme).toBe('# Regeln\n')
  })

  it('shows a refusal at the slot it names and keeps the person’s edits', async () => {
    const problem = 'color.text #bbbbbb reaches 1.92:1 against paper #ffffff; text needs 4.5:1'
    office('organization', () =>
      Response.json(
        { error: 'refused', code: 'UNPROCESSABLE', details: { problems: [problem] } },
        { status: 422 }
      )
    )
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    await userEvent.clear(textRow())
    await userEvent.type(textRow(), '#bbbbbb')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))

    expect(await screen.findByText('Nicht gespeichert')).toBeTruthy()
    const row = textRow().closest('li') as HTMLElement
    expect(
      within(row).getByText('Fließtext erreicht gegen Papier nur 1.92:1; Text braucht 4.5:1.')
    ).toBeTruthy()
    expect(within(row).getByText(problem)).toBeTruthy()
    expect(screen.getAllByTestId('design-system-refusal')).toHaveLength(1)
    expect((textRow() as HTMLInputElement).value).toBe('#bbbbbb')
    expect(textRow().getAttribute('aria-invalid')).toBe('true')
  })

  it('shows a person without the permission the system read-only', async () => {
    const calls = office('organization')
    renderEditor({ canManage: false })
    await screen.findByDisplayValue('Büro Berger')
    expect(screen.getByTestId('design-system-read-only').textContent).toContain(
      'Nur wer das Erscheinungsbild des Büros verwalten darf'
    )
    expect(textRow().hasAttribute('readonly')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Hochladen' })).toBeNull()
    expect(calls.every((call) => call.method === 'GET')).toBe(true)
  })

  it('shows an office without a look its files as they are, and one file is enough to change that', async () => {
    office('platform')
    renderEditor({ canManage: true })
    expect(await screen.findByRole('heading', { name: 'Geben Sie Büro Berger ein eigenes Aussehen' })).toBeTruthy()
    expect(screen.getByTestId('design-system-sample-page').textContent).toContain('Büro Berger')
    expect(screen.queryByRole('textbox')).toBeNull()
    const letter = new File(['x'], 'Briefpapier.docx')
    await userEvent.upload(screen.getByTestId('look-file-input'), letter)
    expect(push).toHaveBeenCalledWith('/app/personal/chat?new=1')
    expect(takeCarried()).toEqual({
      files: [letter],
      message: 'Gib unserem Büro ein eigenes Erscheinungsbild, übernommen aus der angehängten Datei.',
    })
  })

  it('starts without a file too, a project in its own chat', async () => {
    office('organization')
    renderEditor({ canManage: true, projectId: PROJECT })
    await userEvent.click(await screen.findByRole('button', { name: 'Ohne Datei beginnen' }))
    expect(push).toHaveBeenCalledWith(`/app/projects/${PROJECT}/chat?new=1`)
    expect(takeCarried()).toEqual({ files: [], message: 'Gib diesem Projekt ein eigenes Erscheinungsbild.' })
  })

  it.each([
    [true, 'Logo und Farben selbst festlegen'],
    [false, 'Logo und Farben festlegen'],
  ])('sets a look up by hand in the office’s name (chat %s)', async (designsInChat, name) => {
    const calls = office('platform')
    renderEditor({ canManage: true, designsInChat })
    await userEvent.click(await screen.findByRole('button', { name }))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true))
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ name: 'Büro Berger', from: 'platform-default' })
    expect(screen.queryByRole('button', { name: 'Briefpapier hochladen' }) !== null).toBe(designsInChat)
  })

  it('changes an own look in the chat, which it offers neither a reader nor an office without skills', async () => {
    office('organization')
    const { unmount } = renderEditor({ canManage: true })
    const link = await screen.findByRole('link', { name: 'Im Chat ändern' })
    expect(new URL(link.getAttribute('href') ?? '', 'https://grid.test').searchParams.get('ask')).toBe(
      'Ändere das Erscheinungsbild unseres Büros: '
    )
    unmount()
    for (const props of [{ canManage: false }, { canManage: true, designsInChat: false }]) {
      office('organization')
      const view = renderEditor(props)
      await screen.findByDisplayValue('Büro Berger')
      expect(screen.queryByRole('link', { name: 'Im Chat ändern' })).toBeNull()
      view.unmount()
    }
  })

  it('reads a project’s own system through resolve with its projectId', async () => {
    const calls = office('organization')
    renderEditor({ canManage: false, projectId: PROJECT })
    expect(await screen.findByText('Nur wer dieses Projekt verwaltet, kann sein Erscheinungsbild ändern.')).toBeTruthy()
    expect(calls[0]?.url).toBe(`/api/design-systems/resolved?projectId=${PROJECT}`)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
