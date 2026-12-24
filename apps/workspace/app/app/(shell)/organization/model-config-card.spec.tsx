import { fireEvent, render, screen } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('the models an office uses', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => Response.json(url.startsWith('/api/organization/model-config/versions') ? versions : config))
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('are named as a person reads them, with the id only for whoever points at it', async () => {
    render(
      <I18nProvider initialLocale="en" fixedLocale>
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
