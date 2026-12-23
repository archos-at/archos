import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isConnectorsEnabled } from '@/lib/authz/feature-flags'

export function requireConnectors(session: AuthorizedSession): void {
  if (!isConnectorsEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.connectors)
}
