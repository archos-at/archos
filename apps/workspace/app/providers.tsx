'use client'

import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { AuthKitProvider } from '@workos-inc/authkit-nextjs/components'
import { SessionStanding } from '@/adapters/auth'
import { watchLayerSteps } from '@/shared/navigation/layer-steps'
import { MotionConfig } from 'motion/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { SignedOutDialog } from '@/components/shell/signed-out-dialog'
import { pageHoldsTypedText } from '@/shared/session/typed-text'
import { AppConfigProvider, type AppConfig, useAppConfig } from '@/shared/context'
import { useLayoutStore } from '@/features/layout/store'
import type { ThemeMode } from '@/features/layout/types'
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

  return <>{children}</>
}

const LayerSteps = (): null => {
  useEffect(watchLayerSteps, [])
  return null
}

const reloadIntoSignIn = (): void => {
  if (!pageHoldsTypedText()) window.location.reload()
}

export const Providers = ({ children, config, locale, initialAuth }: ProvidersProps): ReactNode => {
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
              <ThemeWrapper>{children}</ThemeWrapper>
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
