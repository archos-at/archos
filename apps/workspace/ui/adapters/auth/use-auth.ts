'use client'

import { announceSignOut } from '@/shared/session/sign-out'
import { useCallback, useMemo } from 'react'
import { useAuth as useAuthKit, useAccessToken } from '@workos-inc/authkit-nextjs/components'
import { useAppConfig } from '@/shared/context'
import { resetPosthog } from '@/lib/analytics/posthog'
import { forgetThisDevice } from '@/lib/push/browser'
import { useSessionAbsence } from './session-standing'
import type { AuthContext } from './types'

/** Who a page without sign-in belongs to; a chat of anyone else is not shown there. */
export const NO_SIGN_IN_USER_ID = 'default-user'

const DEFAULT_USER = {
  id: NO_SIGN_IN_USER_ID,
  name: 'Default User',
  email: null,
  image: null,
}

const loadPushClient = async () => (await import('@/lib/push/client')).pushClient

const serverDevices = {
  listDevices: async () => (await loadPushClient()).listDevices(),
  removeDevice: async (id: string) => (await loadPushClient()).removeDevice(id),
}

export const useAuth = (): AuthContext => {
  const { authRequired } = useAppConfig()
  const absence = useSessionAbsence()
  const {
    user,
    organizationId: authKitOrganizationId,
    loading: sessionLoading,
    getAuth,
    signOut: authKitSignOut,
  } = useAuthKit()
  const {
    accessToken,
    loading: tokenLoading,
    error: tokenError,
    getAccessToken,
  } = useAccessToken()

  const handleSignIn = useCallback(async (): Promise<void> => {
    if (!authRequired) return
    await getAuth({ ensureSignedIn: true })
  }, [authRequired, getAuth])

  const handleSignOut = useCallback(async (): Promise<void> => {
    if (!authRequired) return
    announceSignOut()
    resetPosthog()
    await forgetThisDevice(serverDevices, { serverWithinMs: 1500 })
    await authKitSignOut({ returnTo: '/' })
  }, [authRequired, authKitSignOut])

  const name = useMemo(() => {
    if (!user) return null
    if (user.firstName && user.lastName) {
      return `${user.firstName} ${user.lastName}`
    }
    return user.firstName || user.lastName || user.name || null
  }, [user])

  if (!authRequired) {
    return {
      isAuthenticated: true,
      isLoading: false,
      authRequired: false,
      user: DEFAULT_USER,
      accessToken: undefined,
      idToken: undefined,
      organizationId: undefined,
      error: undefined,
      signIn: async () => {},
      signOut: async () => {},
      getAccessToken: async () => undefined,
    }
  }

  const isAuthenticated = !!user && !!accessToken
  const isLoading = sessionLoading || tokenLoading || (!isAuthenticated && absence === null)

  return {
    isAuthenticated,
    isLoading,
    authRequired: true,
    user: user
      ? {
          id: user.id,
          email: user.email,
          name,
          image: user.profilePictureUrl ?? null,
        }
      : null,
    accessToken,
    idToken: accessToken,
    organizationId: authKitOrganizationId,
    error: tokenError?.message,
    absence,
    signIn: handleSignIn,
    signOut: handleSignOut,
    getAccessToken,
  }
}
