import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { CadInstaller } from '@/lib/cad/setup-wire'

const { capturePosthog } = vi.hoisted(() => ({ capturePosthog: vi.fn() }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog }))

const { InstallerOffer } = await import('./installer-offer')

const installer = (system: CadInstaller['system']): CadInstaller => ({
  system,
  signed: true,
  fileName: `Setup-${system}`,
  address: `/api/cad/installer/${system}`,
  version: '0.1.0.148',
  sha256: null,
})

const at = (platform: string): void => {
  Object.defineProperty(window.navigator, 'platform', { value: platform, configurable: true })
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true })
}

afterEach(() => capturePosthog.mockClear())

describe('the installer offered on a computer', () => {
  it('is told once, with the kind of computer and how many files there are, never a name or an address', () => {
    at('MacIntel')
    const { rerender } = render(
      <I18nProvider initialLocale="de" fixedLocale>
        <InstallerOffer installers={[installer('windows'), installer('macos')]} />
      </I18nProvider>
    )
    rerender(
      <I18nProvider initialLocale="de" fixedLocale>
        <InstallerOffer installers={[installer('windows'), installer('macos')]} />
      </I18nProvider>
    )
    expect(capturePosthog.mock.calls).toEqual([['cad_installer_offered', { computer: 'macos', offered: 2 }]])
  })
})
