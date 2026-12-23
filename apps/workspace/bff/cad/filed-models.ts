import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled, isIfcModelsEnabled } from '@/lib/authz/feature-flags'
import { withFiledState } from '@/lib/bim/with-filed-state'
import { listAccessibleModels } from '@/lib/bim/model-service'
import { calendarDayIn } from '@/lib/format'
import { officeTimeZone } from '@/lib/organizations/time-zone'

const LOOKED_THROUGH = 20
const TOLD = 3

const clockIn = (timeZone: string, at: Date): string =>
  new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone }).format(at)

/** The project's own readable models with the state each is of, for a turn whose model is not open. */
export async function filedModelsForTurn(
  session: AuthorizedSession,
  projectId: string
): Promise<{ name: string; at: string; by: string | null }[]> {
  if (!isCadConnectorEnabled(session) || !isIfcModelsEnabled(session)) return []
  const listed = await listAccessibleModels(session, projectId, { limit: LOOKED_THROUGH })
  const own = listed.filter((model) => model.projectId === projectId && model.status === 'ready').slice(0, TOLD)
  const [models, timeZone] = await Promise.all([withFiledState(session, projectId, own), officeTimeZone(session.organizationId)])
  return models.flatMap(({ displayName, filename, filed }) => {
    if (!filed) return []
    const at = new Date(filed.at)
    return [{ name: displayName ?? filename, at: `${calendarDayIn(timeZone, at)} ${clockIn(timeZone, at)}`, by: filed.by }]
  })
}
