import { render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { CadEntry } from './cad-entry'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/features/cad', () => ({ CadDoorway: () => null }))

const enter = (spoken: 'de' | null) =>
  render(
    <I18nProvider initialLocale="en" fixedLocale>
      <CadEntry spoken={spoken} />
    </I18nProvider>
  )

describe('the entrance from the CAD program', () => {
  beforeEach(() => {
    document.documentElement.lang = 'en'
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({}))))
  })

  it('speaks the language of the program to a person who has chosen none', async () => {
    enter('de')
    await waitFor(() => expect(document.documentElement.lang).toBe('de'))
  })

  it('leaves the language alone otherwise', () => {
    enter(null)
    expect(document.documentElement.lang).toBe('en')
    expect(fetch).not.toHaveBeenCalled()
  })
})
