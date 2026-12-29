import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { ListTime } from './list-time'

const time = () => (
  <I18nProvider initialLocale="de">
    <ListTime date="2026-10-15T08:48:00Z" locale="de" />
  </I18nProvider>
)

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a mail’s time rendered on the server and hydrated later', () => {
  it('says today’s time from the server’s first paint and hydrates without a mismatch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:00Z'))
    const container = document.createElement('div')
    container.innerHTML = renderToString(time())
    document.body.append(container)
    expect(container.textContent).toBe('10:48')

    vi.setSystemTime(new Date('2026-10-15T12:01:00Z'))
    const recoverable = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    await act(async () => {
      root = hydrateRoot(container, time(), { onRecoverableError: recoverable })
    })
    expect(recoverable).not.toHaveBeenCalled()
    expect(container.textContent).toBe('10:48')
    act(() => root?.unmount())
    container.remove()
  })
})
