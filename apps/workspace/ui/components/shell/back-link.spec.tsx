import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { I18nProvider } from '@/i18n'
import { BackLink } from './back-link'
import { writeTrail, type ReturnTrail } from '@/lib/navigation/return-trail'

const visits = (...paths: string[]): ReturnTrail => paths.map((path) => ({ path }))

const back = vi.fn()
let pathname = '/app/office-shelf'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back, push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => pathname,
}))

function renderBackLink() {
  return render(<BackLink fallbackHref="/app/projects" fallbackLabel="Back to projects" />)
}

function setHistoryLength(length: number): void {
  Object.defineProperty(window.history, 'length', { configurable: true, get: () => length })
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  pathname = '/app/office-shelf'
  setHistoryLength(3)
})

describe('BackLink — where it points', () => {
  test('falls back to the server-resolved link when the tab has no trail', async () => {
    renderBackLink()
    const link = screen.getByTestId('back-link')
    await waitFor(() => expect(link).toHaveTextContent('Back to projects'))
    expect(link).toHaveAttribute('href', '/app/projects')
  })

  test('points at the page the reader actually came from, and names it', async () => {
    writeTrail(visits('/app/projects/p1/files', '/app/office-shelf'))
    renderBackLink()

    const link = screen.getByTestId('back-link')
    await waitFor(() => expect(link).toHaveTextContent('Back to Documents'))
    expect(link).toHaveAttribute('href', '/app/projects/p1/files')
  })

  test('says the way back to a place in one plain German phrase', async () => {
    writeTrail(visits('/app/profile', '/app/office-shelf'))
    render(<I18nProvider initialLocale="de"><BackLink fallbackHref="/app" fallbackLabel="Zurück" /></I18nProvider>)
    await waitFor(() => expect(screen.getByTestId('back-link').textContent).toBe('Zurück zu Ihrem Profil'))
  })

  test('names the PROJECT the reader came out of, when the project said its name', async () => {
    writeTrail([
      { path: '/app/projects/p1/files', label: 'Stadthaus Wien' },
      { path: '/app/office-shelf' },
    ])
    renderBackLink()

    const link = screen.getByTestId('back-link')
    await waitFor(() => expect(link).toHaveTextContent('Back to Stadthaus Wien'))
    expect(link).toHaveAttribute('href', '/app/projects/p1/files')
  })

  test('says only "Back" for a real page it cannot name', async () => {
    writeTrail(visits('/app/onboarding/organization', '/app/office-shelf'))
    renderBackLink()

    const link = screen.getByTestId('back-link')
    await waitFor(() => expect(link).toHaveTextContent('Back'))
    expect(link).toHaveTextContent(/^Back$/)
    expect(link).toHaveAttribute('href', '/app/onboarding/organization')
  })

  test('rewinds a trail that has moved past this page, as the recorder does', () => {
    writeTrail(visits('/app/projects/p1/files', '/app/office-shelf', '/app/inbox'))
    renderBackLink()

    expect(screen.getByTestId('back-link')).toHaveAttribute('href', '/app/projects/p1/files')
  })

  test('names the page just left before the recorder has written this one down', () => {
    writeTrail(visits('/app/projects/p1/files'))
    renderBackLink()

    const link = screen.getByTestId('back-link')
    expect(link).toHaveTextContent('Back to Documents')
    expect(link).toHaveAttribute('href', '/app/projects/p1/files')
  })

  test('the server shows no words it might have to swap: the label keeps its room, unseen, until the trail is read', () => {
    const served = document.createElement('div')
    served.innerHTML = renderToString(<BackLink fallbackHref="/app/projects" fallbackLabel="Back to projects" />)
    expect(served.querySelector('a span')).toHaveClass('opacity-0')

    renderBackLink()
    expect(screen.getByText('Back to projects')).not.toHaveClass('opacity-0')
  })
})

describe('BackLink — how it navigates', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'navigation')
  })

  const tabWent = (...paths: string[]): void => {
    const entries = paths.map((path) => ({ url: `${window.location.origin}${path}` }))
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: { entries: () => entries, currentEntry: { index: entries.length - 1 } },
    })
  }

  test.each<[string, string[], number]>([
    ['the page itself, whatever was open on it', ['/app/projects/p1/files?doc=d1', '/app/office-shelf'], 1],
    ['a page outside the app, as after a sign-in elsewhere', ['/app/office-shelf'], 0],
    ['another view of this page', ['/app/projects/p1/files', '/app/office-shelf', '/app/office-shelf?doc=d2'], 0],
  ])('steps back only onto the page it names: behind it is %s', async (_, paths, steps) => {
    tabWent(...paths)
    writeTrail(visits('/app/projects/p1/files', '/app/office-shelf'))
    const user = userEvent.setup()
    renderBackLink()
    await waitFor(() => expect(screen.getByTestId('back-link')).toHaveTextContent('Back to Documents'))

    await user.click(screen.getByTestId('back-link'))
    expect(back).toHaveBeenCalledTimes(steps)
    expect(screen.getByTestId('back-link')).toHaveAttribute('href', '/app/projects/p1/files')
  })

  test('goes back through history, so the page is restored as it was left', async () => {
    writeTrail(visits('/app/projects/p1/files', '/app/office-shelf'))
    const user = userEvent.setup()
    renderBackLink()
    await waitFor(() => expect(screen.getByTestId('back-link')).toHaveTextContent('Back to Documents'))

    await user.click(screen.getByTestId('back-link'))
    expect(back).toHaveBeenCalledTimes(1)
  })

  test('leaves a modified click to the browser, so the target still opens in a new tab', async () => {
    writeTrail(visits('/app/projects/p1/files', '/app/office-shelf'))
    const user = userEvent.setup()
    renderBackLink()
    await waitFor(() => expect(screen.getByTestId('back-link')).toHaveTextContent('Back to Documents'))

    await user.keyboard('{Meta>}')
    await user.click(screen.getByTestId('back-link'))
    await user.keyboard('{/Meta}')
    expect(back).not.toHaveBeenCalled()
  })

  test('does not walk a settings tab when the destination is the project', async () => {
    pathname = '/app/organization/models'
    writeTrail(visits('/app/projects/p1/chat', '/app/organization', '/app/organization/models'))
    const user = userEvent.setup()
    renderBackLink()
    await waitFor(() => expect(screen.getByTestId('back-link')).toHaveTextContent('Back to Chat'))

    await user.click(screen.getByTestId('back-link'))
    expect(back).not.toHaveBeenCalled()
    expect(screen.getByTestId('back-link')).toHaveAttribute('href', '/app/projects/p1/chat')
  })

  test('does not call history.back when there is no history to go back to', async () => {
    setHistoryLength(1)
    writeTrail(visits('/app/projects/p1/files', '/app/office-shelf'))
    const user = userEvent.setup()
    renderBackLink()
    await waitFor(() => expect(screen.getByTestId('back-link')).toHaveTextContent('Back to Documents'))

    await user.click(screen.getByTestId('back-link'))
    expect(back).not.toHaveBeenCalled()
  })
})
