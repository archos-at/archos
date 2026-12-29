import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import brandDesign from '@/shared/document-design/default/design.json'
import { withSomethingOpening } from '@/components/motion/once-still.fixtures'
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
    <I18nProvider initialLocale="de">
      <OfficeLookProvider officeName="Büro Berger" rights={{ canManage: props.canManage, designsInChat: true, holder: 'o:u' }}>
        <DesignSystemEditor designsInChat {...props} />
      </OfficeLookProvider>
    </I18nProvider>
  )

const textRow = () => screen.getByLabelText('Hex-Wert von Textfarbe')

afterEach(() => vi.unstubAllGlobals())

describe('DesignSystemEditor', () => {
  it('loads the office’s own system: its slots, faces, rules and files', async () => {
    office('organization')
    renderEditor({ canManage: true })
    expect(await screen.findByDisplayValue('Büro Berger')).toBeTruthy()
    expect((textRow() as HTMLInputElement).value).toBe('#2e2c29')
    expect(within(screen.getByTestId('design-system-typeface')).getByRole('combobox').textContent).toContain('General Sans')
    expect(screen.getByTestId('design-system-sample-page').textContent).toContain('Büro Berger')
    expect(within(screen.getByTestId('design-system-face-heading')).getByText('General Sans')).toBeTruthy()
    expect(screen.getByDisplayValue('# Regeln')).toBeTruthy()
    expect(within(screen.getByTestId('design-system-file-logo')).getByText('SVG')).toBeTruthy()
    expect(screen.queryByTestId('design-system-save-bar')).toBeNull()
  })

  it('says under its title what the section is for, as the other office sections do', async () => {
    office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    expect(screen.getByText(/in denen die Dateien Ihres Büros entstehen/)).toBeInTheDocument()
  })

  it('holds its fields in a form that the save button submits, so Enter saves a change and only a change', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    const form = textRow().closest('form') as HTMLFormElement
    const patches = () => calls.filter((call) => call.method === 'PATCH')

    fireEvent.submit(form)
    expect(patches()).toHaveLength(0)

    await userEvent.clear(textRow())
    await userEvent.type(textRow(), '#111111')
    const save = screen.getByRole('button', { name: 'Speichern' }) as HTMLButtonElement
    expect(save.type).toBe('submit')
    expect(save.getAttribute('form')).toBe(form.id)

    fireEvent.submit(form)
    await waitFor(() => expect(patches()).toHaveLength(1))
  })

  it('has no button among its fields that would submit them by accident', async () => {
    office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')

    const form = textRow().closest('form') as HTMLFormElement
    expect(within(form).getByTestId('design-system-file-logo')).toBeInTheDocument()
    expect(form.querySelectorAll('button').length).toBeGreaterThan(3)
    expect([...form.querySelectorAll('button:not([type])')].map((button) => button.textContent)).toEqual([])
  })

  it('lets the office choose its design language and add its own words, drawn at once and saved together', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    const titles = within(await screen.findByRole('group', { name: 'Farbe auf' })).getByRole('radio', { name: 'Titeln' })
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
      revision: detail.revision,
      design: { language: { titles: 'quiet', accent: 'titles', tables: 'grid', align: 'left', logo: 'top-right' } },
    })
  })

  it('shows a saved logo in its row and where it stands on the sheet', async () => {
    office('organization')
    detail.design.assets.logo = 'assets/logo.svg'
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:logo')
    try {
      renderEditor({ canManage: true })
      expect((await screen.findByTestId('logo-thumbnail')).getAttribute('src')).toBe('blob:logo')
      await userEvent.click(screen.getByRole('radio', { name: 'Unten links' }))
      expect(within(screen.getByTestId('design-system-sample-page')).getByTestId('sample-logo').dataset.place).toBe('bottom-left')
    } finally {
      detail.design.assets.logo = null
    }
  })

  it('offers no logo position without a logo, and no title colour where titles take the accent', async () => {
    office('organization')
    renderEditor({ canManage: true })
    expect(await screen.findByLabelText('Hex-Wert von Titelfarbe')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Logoposition' })).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: 'Titeln' }))
    expect(screen.queryByLabelText('Hex-Wert von Titelfarbe')).toBeNull()
  })

  it('does not pass over what somebody else saved meanwhile, and lets the person decide', async () => {
    let taken = false
    const calls = office('organization', () => {
      if (taken) return Response.json({ designSystem: { ...detail, projectId: null, unusedFiles: [] } })
      taken = true
      return Response.json({ error: 'changed', code: 'CONFLICT' }, { status: 409 })
    })
    renderEditor({ canManage: true })
    await userEvent.click(await screen.findByRole('radio', { name: 'Raster' }))
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    expect(await within(screen.getByTestId('design-system-save-bar')).findByTestId('design-system-overtaken')).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Raster' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Meine Fassung speichern' }))
    await waitFor(() => expect(screen.queryByTestId('design-system-overtaken')).toBeNull())
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(2)
  })

  it('says which file works when one that does not is dropped', async () => {
    office('platform')
    renderEditor({ canManage: true })
    const stage = within(await screen.findByTestId('look-invitation')).getByTestId('look-stage')
    fireEvent.drop(stage, { dataTransfer: { types: ['Files'], files: [new File(['x'], 'Logo.ai')] } })
    expect((await screen.findByTestId('look-files-refused')).textContent).toBe(
      'Logo.ai lässt sich hier nicht lesen. Eine Word-, PowerPoint- oder PDF-Datei geht.'
    )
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

  it('says at once and in plain words that a text colour cannot be read, and holds back Save until it can', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    await userEvent.clear(textRow())
    await userEvent.type(textRow(), '#ffff00')
    const row = textRow().closest('li') as HTMLElement
    expect(within(row).getByText('Zu hell für weißes Papier. Wählen Sie eine dunklere Farbe.')).toBeTruthy()
    const bar = within(screen.getByTestId('design-system-save-bar'))
    expect(bar.getByText('Eine Angabe passt noch nicht.')).toBeTruthy()
    expect(bar.getByRole('button', { name: 'Speichern' })).toBeDisabled()

    fireEvent.change(textRow(), { target: { value: '#333333' } })
    expect(within(row).queryByTestId('design-system-refusal')).toBeNull()
    fireEvent.change(screen.getByLabelText('Hex-Wert von Papier'), { target: { value: '#101010' } })
    expect(within(row).getByText('Zu dunkel für dieses Papier. Wählen Sie eine hellere Farbe.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Hex-Wert von Papier'), { target: { value: '#ffffff' } })
    expect(screen.queryByTestId('design-system-refusal')).toBeNull()
    expect(bar.getByRole('button', { name: 'Speichern' })).toBeEnabled()
    expect(calls.every((call) => call.method === 'GET')).toBe(true)
  })

  it('tells a refusal inside the save bar and at its slot, and forgets it once the slot changes', async () => {
    office('organization', () =>
      Response.json({ error: 'refused', code: 'UNPROCESSABLE', details: { problems: ['name is empty', 'the design system holds more than 3 bytes; remove a file'] } }, { status: 422 })
    )
    renderEditor({ canManage: true })
    const name = await screen.findByDisplayValue('Büro Berger')
    await userEvent.type(name, ' x')
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    const bar = within(screen.getByTestId('design-system-save-bar'))
    expect(await bar.findByText('Nicht gespeichert')).toBeTruthy()
    expect(bar.getByText('Das Erscheinungsbild ist größer als 24 MiB; entfernen Sie eine Datei.')).toBeTruthy()
    expect(within(name.parentElement as HTMLElement).getByTestId('design-system-refusal')).toBeTruthy()
    await userEvent.type(name, 'y')
    expect(screen.queryByTestId('design-system-refusal')).toBeNull()
    expect(bar.queryByText('Nicht gespeichert')).toBeNull()
  })

  it('opens the own font files as often as they are asked for', async () => {
    office('organization')
    renderEditor({ canManage: true })
    const own = await screen.findByRole('button', { name: 'Eigene Schriftdatei' })
    const groups = ['settings', 'fonts'].map((id) => screen.getByTestId(`design-system-more-${id}`) as HTMLDetailsElement)
    for (let time = 0; time < 2; time += 1) {
      await userEvent.click(own)
      expect(groups.map((group) => group.open)).toEqual([true, true])
      for (const group of [...groups].reverse()) {
        await act(async () => {
          group.open = false
          group.dispatchEvent(new Event('toggle'))
        })
      }
      expect(groups.map((group) => group.open)).toEqual([false, false])
    }
  })

  it('goes to the own font files once their sections have opened, not while they grow', async () => {
    office('organization')
    renderEditor({ canManage: true })
    const own = await screen.findByRole('button', { name: 'Eigene Schriftdatei' })
    const opening = withSomethingOpening()
    try {
      await userEvent.click(own)
      await waitFor(() => expect(opening.lookedAt).toHaveBeenCalled())
      expect(opening.goTo).not.toHaveBeenCalled()
      opening.finish()
      await waitFor(() => expect(opening.goTo).toHaveBeenCalledWith({ block: 'center' }))
    } finally {
      opening.restore()
    }
  })

  it('asks before a link drops unsaved changes, and warns when the tab closes', async () => {
    office('organization')
    renderEditor({ canManage: true })
    await userEvent.click(await screen.findByRole('radio', { name: 'Raster' }))
    const closing = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(closing)
    expect(closing.defaultPrevented).toBe(true)
    push.mockClear()
    await userEvent.click(screen.getByRole('link', { name: 'Im Chat ändern' }))
    expect(push).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByRole('button', { name: 'Weiter bearbeiten' }))
    expect(screen.getByRole('radio', { name: 'Raster' })).toBeChecked()
    await userEvent.click(screen.getByRole('link', { name: 'Im Chat ändern' }))
    await userEvent.click(await screen.findByTestId('unsaved-edit-confirm'))
    expect(push).toHaveBeenCalledWith(expect.stringContaining('/chat?new=1&ask='))
  })

  it('sets titles of pages and slides in three steps, and finds the way back to the saved size', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    const sizes = within(await screen.findByRole('group', { name: 'Titelgröße' }))
    await userEvent.click(sizes.getByRole('radio', { name: 'Groß' }))
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    const { design: sent } = calls.find((call) => call.method === 'PATCH')?.body as { design: DesignJson }
    const type = sent.type as unknown as { print: { title: { size: number } }; slide: { title: number } }
    expect([type.print.title.size, type.slide.title]).toEqual([28, 32])
    await userEvent.click(await sizes.findByRole('radio', { name: 'Mittel' }))
    expect(screen.queryByTestId('design-system-save-bar')).toBeNull()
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
    await waitFor(() => expect(push).toHaveBeenCalledWith('/app/personal/chat?new=1'))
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
