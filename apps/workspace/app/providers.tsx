'use client'

import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components'
import { SessionStanding } from '@/adapters/auth'
import { watchLayerSteps } from '@/shared/navigation/layer-steps'
import { MotionConfig } from 'motion/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { useNewTabsInTheBrowser } from '@/components/shell/inside-program'
import { SignedOutDialog } from '@/components/shell/signed-out-dialog'
import { pageHoldsTypedText } from '@/shared/session/typed-text'
import { AppConfigProvider, type AppConfig, useAppConfig } from '@/shared/context'
import { useLayoutStore } from '@/features/layout'
import { useChatStore } from '@/features/chat/store'
import { useUnsavedChats } from '@/features/chat/hooks/use-unsaved-chats'
import { sourcesOfConversation } from '@/features/chat/lib/conversation-sources'
import { useUnsentPages } from '@/features/documents/pages/hooks/use-unsent-pages'
import type { ThemeMode } from '@/features/layout'
import { I18nProvider, useLocale, type Locale } from '@/i18n'
import { THEME_COLOR } from './theme-boot'
import type { InitialAuth } from './initial-auth'
import { fetchUserPreferences, patchUserPreferences } from '@/lib/user-preferences/client'
import { useAuth } from '@/adapters/auth'
import {
  DISABLED_POSTHOG_CONFIG,
  identifyPosthog,
  initPosthogClient,
  isPosthogEnabled,
  registerPosthogContext,
  resetPosthog,
} from '@/lib/analytics/posthog'

interface ProvidersProps {
  children: ReactNode
  config: AppConfig
  locale: Locale
  initialAuth?: InitialAuth
}

const THEME_MODES: ReadonlySet<string> = new Set(['system', 'light', 'dark'])
const isThemeMode = (value: unknown): value is ThemeMode =>
  typeof value === 'string' && THEME_MODES.has(value)

const PostHogIdentitySync = (): null => {
  const { authRequired, isAuthenticated, user, organizationId } = useAuth()
  const { posthog: posthogConfig = DISABLED_POSTHOG_CONFIG, posthogIdentity } = useAppConfig()
  const { locale } = useLocale()
  const previousDistinctId = useRef<string | null>(null)
  const distinctId = authRequired && isAuthenticated && user?.id ? user.id : null

  useEffect(() => {
    initPosthogClient(posthogConfig, posthogIdentity)
  }, [posthogConfig, posthogIdentity])

  useEffect(() => {
    if (!distinctId) {
      if (previousDistinctId.current && isPosthogEnabled()) resetPosthog()
      previousDistinctId.current = null
      return
    }
    if (!isPosthogEnabled() || previousDistinctId.current === distinctId) return

    if (previousDistinctId.current) resetPosthog()
    identifyPosthog(distinctId)
    previousDistinctId.current = distinctId
  }, [distinctId])

  useEffect(() => {
    if (!distinctId || !isPosthogEnabled()) return
    const serverKnowsOrganization = posthogIdentity?.organizationId === organizationId
    registerPosthogContext({
      organizationId,
      organizationName: serverKnowsOrganization ? posthogIdentity?.organizationName : null,
      role: serverKnowsOrganization ? posthogIdentity?.role : null,
      locale,
    })
  }, [distinctId, organizationId, posthogIdentity, locale])

  return null
}

const useThemeEffect = (theme: ThemeMode): void => {
  useLayoutEffect(() => {
    const applyDark = (isDark: boolean): void => {
      const root = document.documentElement
      if (root.classList.contains('dark') !== isDark) {
        root.setAttribute('data-theme-turning', '')
        root.classList.toggle('dark', isDark)
        void root.offsetHeight
        root.removeAttribute('data-theme-turning')
      }
      const color = isDark ? THEME_COLOR.dark : THEME_COLOR.light
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
        .forEach((meta) => meta.setAttribute('content', color))
    }

    const current = useLayoutStore.getState().theme
    if (current !== 'system') {
      applyDark(current === 'dark')
      return
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    applyDark(mediaQuery.matches)
    const handleChange = (e: MediaQueryListEvent): void => applyDark(e.matches)
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [theme])
}

const useDataSourcesInit = (): void => {
  const fetchDataSources = useLayoutStore((state) => state.fetchDataSources)
  const availableDataSources = useLayoutStore((state) => state.availableDataSources)

  useEffect(() => {
    if (availableDataSources === null) {
      void fetchDataSources()
    }
  }, [fetchDataSources, availableDataSources])
}

const useDataSourceSessionRestore = (): void => {
  const availableDataSources = useLayoutStore((state) => state.availableDataSources)
  const setEnabledDataSources = useLayoutStore((state) => state.setEnabledDataSources)
  const conversationId = useChatStore((state) => state.currentConversation?.id)
  const restoredRef = useRef(false)

  useEffect(() => {
    if (restoredRef.current || !availableDataSources) return

    const conversation = useChatStore.getState().currentConversation
    if (!conversation) return

    setEnabledDataSources(sourcesOfConversation(conversation, availableDataSources))
    restoredRef.current = true
  }, [availableDataSources, conversationId, setEnabledDataSources])
}

const useThemePreferenceSync = (): void => {
  const setTheme = useLayoutStore((state) => state.setTheme)

  useEffect(() => {
    let cancelled = false
    let chosenHere = false
    let applyingSaved = false
    const stopSaving = useLayoutStore.subscribe((state, prev) => {
      if (applyingSaved || state.theme === prev.theme) return
      chosenHere = true
      void patchUserPreferences({ theme: state.theme })
    })
    void fetchUserPreferences().then((prefs) => {
      if (cancelled || chosenHere || !isThemeMode(prefs.theme)) return
      applyingSaved = true
      setTheme(prefs.theme)
      applyingSaved = false
    })
    return () => {
      cancelled = true
      stopSaving()
    }
  }, [setTheme])
}

const ThemeWrapper = ({ children }: { children: ReactNode }): ReactNode => {
  const theme = useLayoutStore((state) => state.theme)

  useThemeEffect(theme)

  useThemePreferenceSync()

  useDataSourcesInit()

  useDataSourceSessionRestore()

  return <>{children}</>
}

const useConversationsInit = (): void => {
  const loadedRef = useRef(false)

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true
    void useChatStore.getState().loadServerConversations()
  }, [])
}

const LayerSteps = (): null => {
  useEffect(watchLayerSteps, [])
  return null
}

const reloadIntoSignIn = (): void => {
  if (!pageHoldsTypedText()) window.location.reload()
}

export const Providers = ({ children, config, locale, initialAuth }: ProvidersProps): ReactNode => {
  const content = (
    <ThemeWrapper>
      <ConversationsHydrator>
        {children}
      </ConversationsHydrator>
    </ThemeWrapper>
  )

  return (
    <AppConfigProvider config={config}>
      <I18nProvider initialLocale={locale}>
        <AuthKitProvider initialAuth={initialAuth} onSessionExpired={reloadIntoSignIn}>
          <SessionStanding>
          {/* reducedMotion="user" disables transform/layout animations for users
              with prefers-reduced-motion, app-wide. */}
          <MotionConfig reducedMotion="user">
            {/* The primitive's delay (first tooltip waits, the next ones in a
                chain open at once); no app-wide override. */}
            <TooltipProvider>
              <PostHogIdentitySync />
              <LayerSteps />
              {content}
            </TooltipProvider>
            <Toaster />
            <SignedOutDialog />
          </MotionConfig>
          </SessionStanding>
        </AuthKitProvider>
      </I18nProvider>
    </AppConfigProvider>
  )
}

const ConversationsHydrator = ({ children }: { children: ReactNode }): ReactNode => {
  useConversationsInit()
  useUnsavedChats()
  useUnsentPages()
  useNewTabsInTheBrowser()
  return <>{children}</>
}
