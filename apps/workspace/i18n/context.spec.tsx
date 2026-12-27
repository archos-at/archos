import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, useLocale } from './index'

const Switcher = () => {
  const { locale, setLocale } = useLocale()
  return <button onClick={() => setLocale('en')}>{locale}</button>
}

describe('I18nProvider', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('takes the language the server chose without asking again, and saves a new choice', async () => {
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)

    const user = userEvent.setup()
    render(
      <I18nProvider initialLocale="de">
        <Switcher />
      </I18nProvider>
    )
    expect(fetchSpy).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'de' }))

    expect(screen.getByRole('button')).toHaveTextContent('en')
    expect(document.cookie).toContain('locale=en')
    expect(document.documentElement.lang).toBe('en')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it('keeps the language shown in its cookie although nobody chose it, so a page without the server still knows it', () => {
    document.cookie = 'locale=; path=/; max-age=0'
    render(
      <I18nProvider initialLocale="de">
        <Switcher />
      </I18nProvider>
    )
    expect(document.cookie).toContain('locale=de')
  })

  it('replaces a cookie left from another language with the one shown', () => {
    document.cookie = 'locale=en; path=/'
    render(
      <I18nProvider initialLocale="de">
        <Switcher />
      </I18nProvider>
    )
    expect(document.cookie).toContain('locale=de')
  })
})
