import { findMergedOperation, variantOfRoute } from '../catalog'
import type { OperationInput } from '../dispatch'

export function doorCall(route: string, input: OperationInput = {}): [string, OperationInput] {
  const of = variantOfRoute(route)
  const op = of && findMergedOperation(of.operation)
  if (!of || !op) return [route, input]
  const shelf = of.shelf === 'office' ? { shelf: 'office_shelf' } : {}
  return [op.name, { ...input, [op.discriminator]: of.variant, ...shelf }]
}
