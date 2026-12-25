import { findMergedOperation, variantOfRoute } from './catalog'
import type { Place } from './flat-call'
import type { AgentOperation } from './operation'

export function placeOfRoute(route: AgentOperation): Place {
  const of = variantOfRoute(route.name)
  const merged = of && findMergedOperation(of.operation)
  return of && merged ? { op: merged, variant: of.variant, shelf: of.shelf } : { op: route }
}
