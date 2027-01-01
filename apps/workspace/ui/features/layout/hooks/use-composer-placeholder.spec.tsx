import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/i18n'
import { useComposerPlaceholder, type ComposerStanding } from './use-composer-placeholder'

const STANDING: ComposerStanding = {
  needsSignIn: false,
  canWrite: true,
  answering: null,
  isResponseMode: false,
  showStop: false,
  steering: false,
  typingAhead: false,
  hasProject: true,
}
const said = (now: Partial<ComposerStanding> = {}) =>
  renderHook(() => useComposerPlaceholder({ ...STANDING, ...now }), {
    wrapper: ({ children }: { children: ReactNode }) => <I18nProvider initialLocale="de">{children}</I18nProvider>,
  }).result.current

describe('the empty message field at rest', () => {
  it('invites a follow-up under an answer', () => {
    expect(said().resting).toBe('Weiterfragen …')
  })

  it('asks for the answer, not for another question, while the agent waits for one', () => {
    const { open, resting } = said({ isResponseMode: true })
    expect(resting).toBe(open)
    expect(resting).not.toBe(said().resting)
  })
})
