import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { I18nProvider } from '@/i18n'
import { ModelConfigCard } from './model-config-card'

const GROUP = { label: '', description: '', requirements: { requiredParameters: [], minContextLength: 0 } }

const config = {
  agentGroups: [{ id: 'agent', ...GROUP }, { id: 'small', ...GROUP }],
  defaults: { agent: 'anthropic/claude-opus-5.5', small: 'openai/gpt-6-luna' },
  modelNames: { 'anthropic/claude-opus-5.5': 'Claude Opus 5.5', 'openai/gpt-6-luna': 'GPT-6 Luna' },
  catalogSource: null,
  zdrOnly: false,
  zdrApplicable: true,
  zdrCoverage: null,
  activeVersion: null,
}
const versions = {
  versions: [{ id: 'v1', version: 1, overrides: { small: { model: 'openai/gpt-6-luna' } }, comment: null, createdBy: 'u', createdAt: '2026-12-20T10:00:00Z' }],
  activeVersionId: null,
}

afterEach(() => vi.unstubAllGlobals())

describe('the models an office uses', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => Response.json(url.startsWith('/api/organization/model-config/versions') ? versions : config))
    )
  })

  it('are named as a person reads them, with the id only for whoever points at it', async () => {
    render(
      <I18nProvider initialLocale="en">
        <ModelConfigCard />
      </I18nProvider>
    )
    const chat = await screen.findByTestId('model-name-agent')
    expect(chat).toHaveTextContent(/^Claude Opus 5\.5$/)
    expect(chat.getAttribute('title')).toBe('anthropic/claude-opus-5.5')
    expect(screen.getByTestId('model-name-small')).toHaveTextContent(/^GPT-6 Luna$/)
    expect(screen.queryByText(/anthropic\/|openai\//)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Version history/ }))
    const entry = await screen.findByText(/^Helper tasks: GPT-6 Luna$/)
    expect(entry.getAttribute('title')).toBe('openai/gpt-6-luna')
  })
})

function stubOffice(): void {
  const office = { zdrOnly: false }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/organization/model-config/zdr') {
        office.zdrOnly = (JSON.parse(String(init?.body)) as { enabled: boolean }).enabled
        return Response.json({})
      }
      if (url.startsWith('/api/organization/model-config/models')) {
        return Response.json({
          models: [{ id: 'vendor/chosen', name: 'Chosen One', contextLength: 8192, creditsPerRequest: null, zdrSafe: true }],
        })
      }
      return Response.json({
        agentGroups: [{ id: 'answers', label: 'Answers', description: 'Writes the answer', requirements: GROUP.requirements }],
        defaults: { answers: 'vendor/default' },
        catalogSource: null,
        zdrOnly: office.zdrOnly,
        zdrCoverage: {
          status: 'checked',
          blockedGroups: [{ group: 'answers', modelId: 'vendor/default', source: 'platform', reason: 'not_zdr' }],
          unresolvedGroups: [],
        },
        activeVersion: null,
      })
    })
  )
}

describe('ModelConfigCard', () => {
  test('keeps a model chosen but not saved yet, by its name, when the zero-retention switch is turned', async () => {
    stubOffice()
    const user = userEvent.setup()
    render(<ModelConfigCard />)

    await user.click(await screen.findByRole('button', { name: 'Change' }))
    await user.click(await screen.findByRole('option', { name: /vendor\/chosen/ }))
    expect(screen.getByRole('button', { name: 'Save as new version' })).toBeInTheDocument()
    await user.click(screen.getByRole('switch'))

    await waitFor(() => expect(screen.getByRole('switch')).toBeChecked())
    expect(screen.getByTestId('model-name-answers')).toHaveTextContent(/^Chosen One$/)
    expect(screen.getByTestId('model-name-answers').getAttribute('title')).toBe('vendor/chosen')
    expect(screen.getByRole('button', { name: 'Save as new version' })).toBeInTheDocument()
  })
  test('names what zero retention blocks only while the switch is on', async () => {
    stubOffice()
    const user = userEvent.setup()
    render(<ModelConfigCard />)

    await user.click(await screen.findByRole('switch'))
    expect(await screen.findByTestId('zdr-notice-answers')).toBeInTheDocument()

    await user.click(screen.getByRole('switch'))
    await user.click(await screen.findByRole('checkbox'))
    await user.click(screen.getByTestId('zdr-disable-confirm'))
    await waitFor(() => expect(screen.queryByTestId('zdr-notice-answers')).toBeNull())
  })

  test('saves the chosen models on Enter in the comment', async () => {
    stubOffice()
    const user = userEvent.setup()
    render(<ModelConfigCard />)
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    await user.click(await screen.findByRole('option', { name: /vendor\/chosen/ }))

    await user.type(await screen.findByLabelText('Change note (optional)'), 'Trial{Enter}')

    await waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT')?.[0]).toBe('/api/organization/model-config')
    )
  })
})
