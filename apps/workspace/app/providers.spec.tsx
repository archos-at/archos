import type { ReactNode } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AppConfig } from '@/shared/context'
import { identifyPosthog, registerPosthogContext, resetPosthog } from '@/lib/analytics/posthog'
import { fetchUserPreferences, patchUserPreferences } from '@/lib/user-preferences/client'
import { Providers } from './providers'

const layoutState = {
  theme: 'dark',
  setTheme: vi.fn(),
  fetchDataSources: vi.fn(),
  availableDataSources: [] as Array<{ id: string }>,
  setEnabledDataSources: vi.fn(),
}

type ThemeListener = (state: { theme: string }, prev: { theme: string }) => void
const themeListeners = new Set<ThemeListener>()
const turnTheme = (theme: string): void => {
  const prev = { theme: layoutState.theme }
  layoutState.theme = theme
  themeListeners.forEach((listener) => listener({ theme }, prev))
}

const chatState = {
  currentConversation: null as { id: string; enabledDataSourceIds?: string[] } | null,
  reconnectToActiveJob: vi.fn(),
  cleanupOrphanedStartingBanners: vi.fn(),
  isDeepResearchStreaming: false,
  loadServerConversations: vi.fn(),
}

const authKitProps = vi.fn()
vi.mock('@workos-inc/authkit-nextjs/components', () => ({
  AuthKitProvider: ({ children, ...props }: { children: ReactNode }) => {
    authKitProps(props)
    return <>{children}</>
  },
}))

const authState = {
  isAuthenticated: false,
  isLoading: false,
  authRequired: false,
  user: null as { id: string; email?: string; name?: string } | null,
  organizationId: undefined as string | undefined,
}

vi.mock('@/adapters/auth', () => ({
  SessionStanding: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuth: () => ({
    ...authState,
    signIn: vi.fn(async () => {}),
    signOut: vi.fn(async () => {}),
  }),
}))

vi.mock('@/components/shell/signed-out-dialog', () => ({ SignedOutDialog: () => null }))

vi.mock('@/lib/analytics/posthog', () => ({
  DISABLED_POSTHOG_CONFIG: { host: '', projectToken: '', sessionReplay: false, replaySampleRate: 0, proxy: false },
  initPosthogClient: vi.fn(),
  identifyPosthog: vi.fn(),
  registerPosthogContext: vi.fn(),
  resetPosthog: vi.fn(),
  isPosthogEnabled: vi.fn(() => true),
}))

vi.mock('@/features/layout', () => ({
  useLayoutStore: Object.assign(
    (selector: (state: typeof layoutState) => unknown) => selector(layoutState),
    {
      getState: () => layoutState,
      subscribe: (listener: ThemeListener) => {
        themeListeners.add(listener)
        return () => themeListeners.delete(listener)
      },
    }
  ),
}))

vi.mock('@/lib/user-preferences/client', () => ({
  fetchUserPreferences: vi.fn(async () => ({})),
  patchUserPreferences: vi.fn(async () => true),
}))

vi.mock('@/features/chat/store', () => ({
  useChatStore: Object.assign(
    (selector: (state: typeof chatState) => unknown) => selector(chatState),
    {
      getState: () => chatState,
    }
  ),
}))

const baseConfig: AppConfig = {
  authRequired: true,
  fileUpload: {
    acceptedTypes: '.pdf',
    acceptedMimeTypes: ['application/pdf'],
    maxFileSize: 100 * 1024 * 1024,
    maxIfcFileSize: 0,
    maxTotalSize: 100 * 1024 * 1024,
    maxFileCount: 10,
  },
}

const enabledPosthog = {
  host: 'https://eu.i.posthog.com',
  projectToken: 'phc_test',
  sessionReplay: true,
  replaySampleRate: 1,
  proxy: true,
}

describe('Providers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('hands the server’s sign-in to the auth provider, so it asks for nothing on mount', () => {
    const initialAuth = { user: null } as const

    render(
      <Providers config={baseConfig} locale="en" initialAuth={initialAuth}>
        <div>content</div>
      </Providers>
    )

    expect(authKitProps).toHaveBeenCalledWith(expect.objectContaining({ initialAuth }))
  })

  describe('theme', () => {
    afterEach(() => {
      layoutState.theme = 'dark'
      document.documentElement.classList.remove('dark')
      document.head.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove())
    })

    test('applies the stored theme before paint and points theme-color at it', () => {
      const meta = document.createElement('meta')
      meta.setAttribute('name', 'theme-color')
      meta.setAttribute('content', '#f6f6f4')
      document.head.appendChild(meta)

      render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(document.documentElement.classList.contains('dark')).toBe(true)
      expect(meta.getAttribute('content')).toBe('#0e0e0d')
    })

    test('an explicit light choice removes a dark class the boot script set', () => {
      layoutState.theme = 'light'
      document.documentElement.classList.add('dark')

      render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(document.documentElement.classList.contains('dark')).toBe(false)
    })

    test('turns the page in one step, with no control easing its own colours behind it', () => {
      const turning: boolean[] = []
      const root = document.documentElement
      const toggle = vi.spyOn(root.classList, 'toggle').mockImplementation((name) => {
        turning.push(root.hasAttribute('data-theme-turning'))
        root.classList.add(name)
        return true
      })

      const { rerender } = render(<Providers config={baseConfig} locale="en">content</Providers>)
      rerender(<Providers config={baseConfig} locale="en">content</Providers>)
      toggle.mockRestore()

      expect(turning).toEqual([true])
      expect(root.hasAttribute('data-theme-turning')).toBe(false)
    })

    test('takes over the saved theme without saving it again', async () => {
      layoutState.setTheme.mockImplementation(turnTheme)
      vi.mocked(fetchUserPreferences).mockResolvedValueOnce({ theme: 'light' })

      render(<Providers config={baseConfig} locale="en">content</Providers>)

      await waitFor(() => expect(layoutState.theme).toBe('light'))
      expect(patchUserPreferences).not.toHaveBeenCalled()
    })

    test('keeps and saves a theme chosen before the saved one has arrived', async () => {
      layoutState.setTheme.mockImplementation(turnTheme)
      let arrive = (_: { theme: 'light' }): void => {}
      vi.mocked(fetchUserPreferences).mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))
      layoutState.theme = 'light'

      render(<Providers config={baseConfig} locale="en">content</Providers>)
      act(() => turnTheme('dark'))
      await act(async () => arrive({ theme: 'light' }))

      expect(layoutState.theme).toBe('dark')
      expect(patchUserPreferences).toHaveBeenCalledExactlyOnceWith({ theme: 'dark' })
    })
  })

  describe('the sources of the open chat, once the source list is there', () => {
    afterEach(() => {
      layoutState.availableDataSources = []
      chatState.currentConversation = null
    })

    test.each([
      ['its own selection', ['ris'], ['ris']],
      ['every source, when it saved an empty one', [], ['ris', 'web_search']],
    ])('are %s', (_which, saved, asked) => {
      layoutState.availableDataSources = [{ id: 'ris' }, { id: 'web_search' }]
      chatState.currentConversation = { id: 's_open', enabledDataSourceIds: saved }

      render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(layoutState.setEnabledDataSources).toHaveBeenCalledWith(asked)
    })
  })

  describe('PostHog identity', () => {
    const signedInAs = (id: string): void => {
      authState.authRequired = true
      authState.isAuthenticated = true
      authState.user = { id, email: `${id}@example.com`, name: id }
    }

    const signedOut = (): void => {
      authState.authRequired = true
      authState.isAuthenticated = false
      authState.user = null
    }

    afterEach(() => {
      authState.authRequired = false
      authState.isAuthenticated = false
      authState.user = null
      authState.organizationId = undefined
    })

    test('identifies with the WorkOS user id only, never email or name', () => {
      signedInAs('user-a')
      render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(identifyPosthog).toHaveBeenCalledTimes(1)
      expect(vi.mocked(identifyPosthog).mock.calls[0]).toEqual(['user-a'])
    })

    test('stamps the organization after identifying, and follows an organization switch', () => {
      signedInAs('user-a')
      authState.organizationId = 'org_1'
      const view = render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )
      expect(registerPosthogContext).toHaveBeenLastCalledWith(
        expect.objectContaining({ organizationId: 'org_1', locale: 'en' })
      )
      expect(vi.mocked(identifyPosthog).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(registerPosthogContext).mock.invocationCallOrder[0]!
      )

      authState.organizationId = 'org_2'
      view.rerender(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )
      expect(registerPosthogContext).toHaveBeenLastCalledWith(
        expect.objectContaining({ organizationId: 'org_2' })
      )
      expect(identifyPosthog).toHaveBeenCalledTimes(1)
    })

    test('registers the organization name and role only for the organization the server saw', () => {
      signedInAs('user-a')
      authState.organizationId = 'org_1'
      const identity = {
        distinctId: 'user-a',
        organizationId: 'org_1',
        organizationName: 'Planungsbüro Muster',
        role: 'admin',
        locale: 'en',
      }
      const config = { ...baseConfig, posthog: enabledPosthog, posthogIdentity: identity }
      const view = render(
        <Providers config={config} locale="en">
          <div>content</div>
        </Providers>
      )
      expect(registerPosthogContext).toHaveBeenLastCalledWith({
        organizationId: 'org_1',
        organizationName: 'Planungsbüro Muster',
        role: 'admin',
        locale: 'en',
      })

      authState.organizationId = 'org_2'
      view.rerender(
        <Providers config={config} locale="en">
          <div>content</div>
        </Providers>
      )
      expect(registerPosthogContext).toHaveBeenLastCalledWith({
        organizationId: 'org_2',
        organizationName: null,
        role: null,
        locale: 'en',
      })
    })

    test('does not stamp an organization while signed out', () => {
      signedOut()
      authState.organizationId = 'org_1'
      render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )
      expect(registerPosthogContext).not.toHaveBeenCalled()
    })

    test('resets PostHog when the session is lost without an explicit sign-out', () => {
      signedInAs('user-a')
      const view = render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )
      expect(identifyPosthog).toHaveBeenCalledWith('user-a')

      signedOut()
      view.rerender(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(resetPosthog).toHaveBeenCalled()
    })

    test('does not identify a new user onto the previous identity', () => {
      signedInAs('user-a')
      const view = render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      signedOut()
      view.rerender(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      vi.mocked(resetPosthog).mockClear()
      signedInAs('user-b')
      view.rerender(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(identifyPosthog).toHaveBeenCalledWith('user-b')
    })

    test('does not reset on a first render that was never authenticated', () => {
      signedOut()
      render(
        <Providers config={baseConfig} locale="en">
          <div>content</div>
        </Providers>
      )

      expect(resetPosthog).not.toHaveBeenCalled()
    })
  })
})
