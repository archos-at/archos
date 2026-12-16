import { findMergedOperation, variantOfRoute } from '../catalog'
import type { OperationInput } from '../dispatch'
import { shelfArgumentOf } from '../operation'

export function doorCall(route: string, input: OperationInput = {}): [string, OperationInput] {
  const of = variantOfRoute(route)
  const op = of && findMergedOperation(of.operation)
  if (!of || !op) return [route, input]
  const argument = shelfArgumentOf(of.shelf)
  const shelf = argument ? { shelf: argument } : {}
  return [op.name, { ...input, [op.discriminator]: of.variant, ...shelf }]
}
