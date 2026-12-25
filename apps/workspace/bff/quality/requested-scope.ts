import { BadRequestError } from '@/lib/api/errors'
import { parseQualityScopeStrict, type QualityScope, type QualityScopeError } from './scope'
import { isUuid } from '@/lib/ids'

const MAX_SCOPE_IDS = 200

export interface RefusedQualityScope {
  error: QualityScopeError | 'too_many_values' | 'invalid_value'
  param: 'from' | 'to' | 'org' | 'project'
}

function refusedIds(scope: QualityScope): RefusedQualityScope | null {
  if (scope.organizationIds.length > MAX_SCOPE_IDS) return { error: 'too_many_values', param: 'org' }
  if (scope.projectIds.length > MAX_SCOPE_IDS) return { error: 'too_many_values', param: 'project' }
  if (scope.projectIds.some((id) => !isUuid(id))) return { error: 'invalid_value', param: 'project' }
  return null
}

export function parseRequestedQualityScope(
  params: URLSearchParams,
  now: Date = new Date()
): { ok: true; scope: QualityScope } | ({ ok: false } & RefusedQualityScope) {
  const parsed = parseQualityScopeStrict(params, now)
  if (!parsed.ok) return { ...parsed, param: parsed.error === 'invalid_to' ? 'to' : 'from' }
  const refused = refusedIds(parsed.scope)
  return refused ? { ok: false, ...refused } : parsed
}

export function requireQualityScope(params: URLSearchParams): QualityScope {
  const parsed = parseRequestedQualityScope(params)
  if (parsed.ok) return parsed.scope
  const { error, param } = parsed
  throw new BadRequestError(`Invalid parameter "${param}" (${error}).`, { param, error })
}
