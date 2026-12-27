import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OfficeCopyingProvider, OfficeRolloutCard } from '@/features/cad'
import { I18nProvider } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { modelName } from '@/lib/model-config/model-makers'
import { providerKeeping, type ZdrStanding } from '@/lib/model-config/provider-keeping'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { ZdrGroupNotice, ZdrPolicySection, type ZdrCoverage } from './zdr-policy-section'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
import { toast } from 'sonner'

const CHECKED: ZdrCoverage = { status: 'checked', blockedGroups: [], unresolvedGroups: [] }

const section = (props: Partial<Parameters<typeof ZdrPolicySection>[0]> = {}) => {
  const onChanged = vi.fn(async () => undefined)
  render(
    <ZdrPolicySection
      zdrOnly
      zdrApplicable
      provider={null}
      coverage={CHECKED}
      onChanged={onChanged}
      {...props}
    />
  )
  return { onChanged }
}

describe('ZdrPolicySection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        Response.json({ zdrOnly: JSON.parse(String(init?.body)).enabled, zdrApplicable: true, zdrCoverage: null })
      )
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('turning it off needs the "I understand" box before the destructive confirm enables', async () => {
    const { onChanged } = section()
    fireEvent.click(screen.getByRole('switch'))
    const confirm = await screen.findByTestId('zdr-disable-confirm')
    expect(confirm).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('checkbox'))
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).toEqual({ enabled: false })
  })

  it('says plainly while ZDR is off that the providers may keep what they get', () => {
    section({ zdrOnly: false, coverage: null })
    expect(screen.getByTestId('zdr-standing')).toHaveAttribute('data-standing', 'allowed')
    expect(screen.getByTestId('zdr-standing')).toHaveTextContent(/^The AI providers may keep what your office sends them/)
  })

  it('names a 403 as a permission problem, not a generic failure', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 403 }))
    section({ zdrOnly: false, coverage: null })
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Manage AI models/)))
  })

  it('disables the switch when ZDR cannot apply to the org’s own provider, and says why', () => {
    section({ zdrApplicable: false, provider: 'openai', coverage: null })
    expect(screen.getByRole('switch')).toBeDisabled()
    expect(screen.getByRole('switch')).not.toBeChecked()
    expect(screen.getByText(/contract with OpenAI\b/)).toBeInTheDocument()
    expect(screen.queryByText(/\bopenai\b/)).not.toBeInTheDocument()
    expect(screen.getByTestId('zdr-standing')).toHaveAttribute('data-standing', 'unenforceable')
  })

  it('says in one sentence what the switch does and keeps the full scope behind “What exactly?”', async () => {
    section()
    expect(screen.getByText(/go only to providers that keep none of it/)).toBeInTheDocument()
    expect(screen.queryByText(/Tavily/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'What exactly?' }))
    const details = await screen.findByRole('dialog')
    expect(details).toHaveTextContent(/zero data retention/)
    expect(details).toHaveTextContent(/web searches go to the search provider Tavily/)
  })

  it('says it cannot be checked for every model when the ZDR list could not be read, and that nothing is kept', () => {
    section({ coverage: { status: 'unknown', blockedGroups: [], unresolvedGroups: [] } })
    expect(screen.getByTestId('zdr-standing')).toHaveTextContent(/^The AI providers keep nothing from your office: every question goes only to providers that keep nothing\. Whether every model .* cannot be checked right now/)
  })

  it('leaves the switch to be used while it cannot be read whether the rule reaches the office’s key', () => {
    section({ zdrApplicable: null, coverage: null })
    expect(screen.getByRole('switch')).toBeEnabled()
    expect(screen.getByTestId('zdr-standing')).toHaveAttribute('data-standing', 'key-unchecked')
  })
})

describe('the AI settings and the page about Archicad', () => {
  const INSTALLER: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: null }
  const bothPages = (standing: ZdrStanding) => {
    render(
      <I18nProvider initialLocale="de">
        <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
          <ZdrPolicySection zdrOnly={standing.zdrOnly} zdrApplicable={standing.zdrApplicable} provider={null} coverage={standing.zdrCoverage} onChanged={vi.fn()} />
          <OfficeCopyingProvider initial={{ on: true, choice: { kind: 'default' } }} canEdit save={(on) => Promise.resolve({ on, choice: { kind: 'default' } })}>
            <OfficeRolloutCard installers={[INSTALLER]} facts={{ storedIn: 'Wien', keeping: providerKeeping(standing, modelName), models: null, gateway: null }} />
          </OfficeCopyingProvider>
        </AppConfigProvider>
      </I18nProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: /^Für das ganze Büro einrichten/ }))
    return { archicad: screen.getByTestId('cad-rollout-where').textContent ?? '' }
  }

  const BLOCKED: ZdrCoverage = { status: 'checked', blockedGroups: [{ group: 'small', modelId: 'lab/jev-1', source: 'org', reason: 'not_zdr' }], unresolvedGroups: [] }
  it.each<[string, ZdrStanding]>([
    ['it is met', { zdrOnly: true, zdrApplicable: true, zdrCoverage: CHECKED }],
    ['a model has no provider that keeps nothing', { zdrOnly: true, zdrApplicable: true, zdrCoverage: BLOCKED }],
    ['it cannot be checked for every model', { zdrOnly: true, zdrApplicable: true, zdrCoverage: { status: 'unknown', blockedGroups: [], unresolvedGroups: [] } }],
    ['it cannot be read whether the rule reaches the office’s key', { zdrOnly: true, zdrApplicable: null, zdrCoverage: CHECKED }],
    ['the office lets the providers keep', { zdrOnly: false, zdrApplicable: true, zdrCoverage: null }],
    ['the office’s own key goes where the rule cannot reach', { zdrOnly: true, zdrApplicable: false, zdrCoverage: null }],
  ])('say the same one line when %s', (_case, standing) => {
    const { archicad } = bothPages(standing)
    const line = screen.getByTestId('zdr-standing').textContent ?? ''
    expect(line).toMatch(/^(Die KI-Anbieter (behalten nichts|dürfen behalten)|Ob die KI-Anbieter etwas von Ihrem Büro behalten)\b/)
    expect(archicad).toContain(line)
  })
})

describe('ZdrGroupNotice', () => {
  it('names the model, where it comes from, and that requests are refused', () => {
    render(
      <ZdrGroupNotice
        groupId="small"
        coverage={{
          status: 'checked',
          blockedGroups: [{ group: 'small', modelId: 'vendor/x', source: 'platform', reason: 'not_zdr' }],
          unresolvedGroups: [],
        }}
      />
    )
    expect(screen.getByTestId('zdr-notice-small')).toHaveTextContent(
      'vendor/x (platform default) is offered by no provider that keeps nothing'
    )
  })
})
