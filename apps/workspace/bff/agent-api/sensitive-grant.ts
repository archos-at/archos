import type { Sensitivity } from './operation'

export const SENSITIVE_SCOPE = 'documents:sensitive'

export const SENSITIVE_SCOPE_ENFORCED_BY_WORKOS = false

export function earnedGrant(
  optIns: readonly Sensitivity[],
  scopes: readonly string[],
  scopeEnforced: boolean = SENSITIVE_SCOPE_ENFORCED_BY_WORKOS,
): Sensitivity[] {
  return scopeEnforced && scopes.includes(SENSITIVE_SCOPE) ? [...optIns] : []
}
