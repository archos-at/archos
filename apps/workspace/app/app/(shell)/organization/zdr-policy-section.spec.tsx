import { fireEvent, render, screen, waitFor } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OfficeCopyingProvider, OfficeRolloutCard } from '@/features/cad'
import { I18nProvider } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'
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

  it('shows a persistent banner while ZDR is off', () => {
    section({ zdrOnly: false, coverage: null })
    expect(screen.getByTestId('zdr-off-banner')).toHaveTextContent(/may store/i)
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
    expect(screen.queryByTestId('zdr-off-banner')).not.toBeInTheDocument()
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

  it('says the coverage is unknown when the ZDR list could not be read', () => {
    section({ coverage: { status: 'unknown', blockedGroups: [], unresolvedGroups: [] } })
    expect(screen.getByTestId('zdr-coverage-unknown')).toBeInTheDocument()
  })
})

describe('the AI settings and the page about Archicad', () => {
  const INSTALLER: CadInstaller = { system: 'windows', signed: false, fileName: 'setup.exe', address: 'https://files.example.test/setup.exe', version: null, sha256: null }
  const bothPages = (standing: ZdrStanding) => {
    render(
      <I18nProvider initialLocale="de" fixedLocale>
        <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
          <ZdrPolicySection zdrOnly={standing.zdrOnly} zdrApplicable={standing.zdrApplicable !== false} provider={null} coverage={standing.zdrCoverage} onChanged={vi.fn()} />
          <OfficeCopyingProvider initial canEdit save={(on) => Promise.resolve(on)}>
            <OfficeRolloutCard installers={[INSTALLER]} facts={{ storedIn: 'Wien', keeping: providerKeeping(standing), models: null }} />
          </OfficeCopyingProvider>
        </AppConfigProvider>
      </I18nProvider>
    )
    return { archicad: screen.getByTestId('cad-rollout-where').textContent ?? '' }
  }

  it('say the same thing when it cannot be checked that every model runs at a provider that keeps nothing', () => {
    const { archicad } = bothPages({ zdrOnly: true, zdrApplicable: true, zdrCoverage: { status: 'unknown', blockedGroups: [], unresolvedGroups: [] } })
    const warning = screen.getByTestId('zdr-coverage-unknown').textContent ?? ''
    expect(warning.length).toBeGreaterThan(0)
    expect(archicad).toContain(warning)
    expect(archicad).not.toContain('Dort wird nichts davon gespeichert')
  })

  it('promise that nothing is kept only where the AI settings warn of nothing', () => {
    const { archicad } = bothPages({ zdrOnly: true, zdrApplicable: true, zdrCoverage: { status: 'checked', blockedGroups: [], unresolvedGroups: [] } })
    expect(screen.queryByTestId('zdr-coverage-unknown')).toBeNull()
    expect(archicad).toContain('Dort wird nichts davon gespeichert oder zum Trainieren verwendet.')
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
