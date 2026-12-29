import type { ComponentProps } from 'react'
import type { AuthKitProvider } from '@workos-inc/authkit-nextjs/components'
import { withAuth } from '@workos-inc/authkit-nextjs'

export type InitialAuth = NonNullable<ComponentProps<typeof AuthKitProvider>['initialAuth']>

/** What the browser's auth provider would otherwise ask for once mounted, never with the access token. */
export async function readInitialAuth(): Promise<InitialAuth | undefined> {
  try {
    const { accessToken: _keptOnTheServer, ...auth } = { accessToken: undefined, ...(await withAuth()) }
    return auth
  } catch {
    return undefined
  }
}
