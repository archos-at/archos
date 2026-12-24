import { act, type ReactElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import { ViewerActionsSettings } from './viewer-actions-settings'

const settings = (): ReactElement => (
  <I18nProvider initialLocale="de" fixedLocale>
    <ViewerActionsSettings />
  </I18nProvider>
)

test('the switch shows what is chosen, which the server cannot know', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  const chosen = (): string | null | undefined => container.querySelector('[role="switch"]')?.getAttribute('aria-checked')
  container.innerHTML = renderToString(settings())
  expect(chosen()).toBe('false')

  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  const root = await act(async () => hydrateRoot(container, settings()))
  expect(consoleError.mock.calls.flat().join(' ')).not.toMatch(/hydrat/i)
  expect(chosen()).toBe('true')

  act(() => root.unmount())
  container.remove()
  consoleError.mockRestore()
})
