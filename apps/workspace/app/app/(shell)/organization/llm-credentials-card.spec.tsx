import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { LlmCredentialsCard } from './llm-credentials-card'
import { buildSessionRecordingOptions } from '@/lib/analytics/posthog'
import { REPLAY_BLOCK_CLASS } from '@/lib/analytics/posthog-config'

vi.mock('posthog-js', () => ({ default: {} }))

describe('LlmCredentialsCard BYOK key input', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ credentials: [], mode: 'byok', secretBackend: 'local' })
      )
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const keyInput = async (): Promise<HTMLElement> => {
    render(<LlmCredentialsCard />)
    await waitFor(() => expect(document.getElementById('byok-api-key')).not.toBeNull())
    return document.getElementById('byok-api-key')!
  }

  test('connects on Enter once the key is long enough, and not before', async () => {
    const input = await keyInput()
    const posts = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')

    await userEvent.type(input, 'short{Enter}')
    expect(posts()).toHaveLength(0)

    await userEvent.type(input, '-and-long{Enter}')
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(JSON.parse(String(posts()[0]?.[1]?.body))).toMatchObject({ apiKey: 'short-and-long' })
  })

  test('carries ph-no-capture and data-ph-no-capture', async () => {
    const input = await keyInput()
    expect(input).toHaveClass(REPLAY_BLOCK_CLASS)
    expect(input).toHaveAttribute('data-ph-no-capture')
    expect(input).toHaveAttribute('type', 'password')
  })

  test('is matched by the recorder block selector, so a replay draws a placeholder instead', async () => {
    const input = await keyInput()
    expect(screen.getByLabelText(/api/i)).toBe(input)
    const selector = buildSessionRecordingOptions(1).blockSelector ?? ''
    expect(selector.split(', ')).toContain('[data-ph-no-capture]')
    expect(input.matches('[data-ph-no-capture]')).toBe(true)
  })

  test('dates a revoked key in the language of the screen', async () => {
    const createdAt = '2026-12-09T12:00:00.000Z'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          credentials: [{ id: 'cred-1', provider: 'openrouter', label: 'Büro', keyHint: '…abcd', status: 'revoked', createdAt }],
          mode: 'byok',
          secretBackend: 'local',
        })
      )
    )
    render(
      <I18nProvider initialLocale="de">
        <LlmCredentialsCard />
      </I18nProvider>
    )
    expect(await screen.findByText(new RegExp(new Date(createdAt).toLocaleDateString('de')))).toBeInTheDocument()
  })
})
