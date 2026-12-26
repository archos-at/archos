import 'server-only'
import type { UserSession } from '@/lib/auth/types'
import { isFeatureEnabled } from '@/lib/authz/feature-flags'
import { FEATURE_IDS, featureOf, lineageOf, type FeatureId } from './map'

/** The features this person's office has switched on. */
export function featuresHeldBy(session: Pick<UserSession, 'featureFlags'>): FeatureId[] {
  return FEATURE_IDS.filter((id) =>
    lineageOf(id).every((each) => (featureOf(each).flags ?? []).every((flag) => isFeatureEnabled(session, flag))),
  )
}
