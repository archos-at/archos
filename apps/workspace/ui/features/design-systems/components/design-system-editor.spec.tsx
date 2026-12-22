import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import brandDesign from '@/shared/document-design/default/design.json'
import { I18nProvider } from '@/i18n'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { DesignSystemEditor } from './design-system-editor'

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
      <DesignSystemEditor designsInChat {...props} />
    </I18nProvider>
  )

const textRow = () => screen.getByLabelText('Hex-Wert von Fließtext')

afterEach(() => vi.unstubAllGlobals())

describe('DesignSystemEditor', () => {
  it('loads the office’s own system: its slots, faces, rules and files', async () => {
    office('organization')
    renderEditor({ canManage: true })
    expect(await screen.findByDisplayValue('Büro Berger')).toBeTruthy()
    expect((textRow() as HTMLInputElement).value).toBe('#2e2c29')
    expect(
      within(screen.getByTestId('design-system-font-heading')).getByText('Überschriften')
    ).toBeTruthy()
    expect(screen.getByTestId('design-system-sample-page').textContent).toContain('Büro Berger')
    expect(screen.getAllByDisplayValue('General Sans').length).toBeGreaterThan(0)
    expect(screen.getByDisplayValue('# Regeln')).toBeTruthy()
    expect(within(screen.getByTestId('design-system-file-logo')).getByText('Keine')).toBeTruthy()
    expect(screen.queryByTestId('design-system-save-bar')).toBeNull()
  })

  it('shows a picked highlight colour on the sample page at once, then saves it', async () => {
    const calls = office('organization')
    renderEditor({ canManage: true })
    await screen.findByDisplayValue('Büro Berger')
    await userEvent.click(screen.getByRole('button', { name: '#1d4ed8 verwenden' }))
    const page = screen.getByTestId('design-system-sample-page')
    expect(page.innerHTML).toContain('border-color: #1d4ed8')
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

  it('offers a manager an own system where the brand default serves, starting from it', async () => {
    const calls = office('platform')
    renderEditor({ canManage: true })
    expect(await screen.findByText(/Standard-Erscheinungsbild/)).toBeTruthy()
    expect(textRow().hasAttribute('readonly')).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Von Hand anlegen' }))
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true))
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({ from: 'platform-default' })
  })

  it('sends a manager to a new chat with the request written, the office’s and a project’s each to its own', async () => {
    office('platform')
    const { unmount } = renderEditor({ canManage: true })
    const link = async (name: string) =>
      new URL((await screen.findByRole('link', { name })).getAttribute('href') ?? '', 'https://grid.test')
    const fresh = await link('Im Chat gestalten')
    expect(fresh.pathname).toBe('/app/personal/chat')
    expect(fresh.searchParams.get('new')).toBe('1')
    expect(fresh.searchParams.get('ask')).toMatch(/^Gestalte das Erscheinungsbild unseres Büros/)
    unmount()

    office('organization')
    renderEditor({ canManage: true, projectId: PROJECT })
    const project = await link('Im Chat gestalten')
    expect(project.pathname).toBe(`/app/projects/${PROJECT}/chat`)
    expect(project.searchParams.get('ask')).toMatch(/^Gestalte ein eigenes Erscheinungsbild für dieses Projekt/)
  })

  it('asks for a change where the office already has its own, and offers a reader no chat', async () => {
    office('organization')
    const { unmount } = renderEditor({ canManage: true })
    const link = await screen.findByRole('link', { name: 'Im Chat ändern' })
    expect(new URL(link.getAttribute('href') ?? '', 'https://grid.test').searchParams.get('ask')).toMatch(
      /^Überarbeite das Erscheinungsbild unseres Büros/
    )
    unmount()
    office('organization')
    renderEditor({ canManage: false })
    await screen.findByDisplayValue('Büro Berger')
    expect(screen.queryByTestId('design-in-chat')).toBeNull()
  })

  it('offers no chat to an office whose agent works without skills', async () => {
    office('organization')
    renderEditor({ canManage: true, designsInChat: false })
    await screen.findByDisplayValue('Büro Berger')
    expect(screen.queryByTestId('design-in-chat')).toBeNull()
  })

  it('reads a project’s own system through resolve with its projectId', async () => {
    const calls = office('organization')
    renderEditor({ canManage: false, projectId: PROJECT })
    await screen.findByDisplayValue('Büro Berger')
    expect(calls[0]?.url).toBe(`/api/design-systems/resolved?projectId=${PROJECT}`)
    expect(screen.getByText(/Dieses Projekt verwendet das Erscheinungsbild des Büros/)).toBeTruthy()
  })
})
