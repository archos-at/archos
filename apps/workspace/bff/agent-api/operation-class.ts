import { findBackendOperation } from './backend-operations'
import { findDoorOperation } from './catalog'
import type { OperationInput } from './dispatch'
import { type DoorOperation, type ToolAnnotations, type VariantRoutes, annotationsOf, isMerged, routesOf } from './operation'
import { routeCall } from './variants'

export type OperationClass = 'read' | 'change' | 'delete'

export const CLASS_TOOLS = { read: 'read-operation', change: 'change-operation', delete: 'delete-operation' } as const

export type ClassTool = (typeof CLASS_TOOLS)[OperationClass]

export const CALL_TOOLS: ReadonlySet<string> = new Set(['call-operation', ...Object.values(CLASS_TOOLS)])

export function classOf({ readOnlyHint, destructiveHint }: Pick<ToolAnnotations, 'readOnlyHint' | 'destructiveHint'>): OperationClass {
  if (readOnlyHint) return 'read'
  return destructiveHint ? 'delete' : 'change'
}

export function classesOf(annotations: readonly Parameters<typeof classOf>[0][]): OperationClass[] {
  const found = new Set(annotations.map(classOf))
  return (Object.keys(CLASS_TOOLS) as OperationClass[]).filter((each) => found.has(each))
}

/** The tool that runs an operation, or, where its values differ in class, the tool for each. */
export function toolsText(values: readonly (readonly [value: string, classes: readonly OperationClass[]])[], discriminator: string): string {
  const classes = (Object.keys(CLASS_TOOLS) as OperationClass[]).filter((each) => values.some(([, of]) => of.includes(each)))
  if (classes.length === 1) return CLASS_TOOLS[classes[0] as OperationClass]
  return classes.map((each) => `${CLASS_TOOLS[each]} (${discriminator} ${values.filter(([, of]) => of.includes(each)).map(([value]) => value).join(', ')})`).join('; ')
}

/** The class the catalog gives this call: its operation, and the variant and shelf its input picks. */
export function classOfCall(name: string, input: unknown): OperationClass {
  const op = findDoorOperation(name)
  if (!op) {
    const backend = findBackendOperation(name)
    return backend ? classOf(backend.annotations) : 'read'
  }
  const routed = routeCall(op, (input ?? {}) as OperationInput)
  return classOf(annotationsOf('refusal' in routed ? op : routed.op))
}

export function classesOfVariant(routes: VariantRoutes): OperationClass[] {
  return classesOf(routesOf(routes).map((route) => annotationsOf(route)))
}

export function toolsOf(op: DoorOperation, values: readonly string[] = isMerged(op) ? Object.keys(op.variants) : []): string {
  if (!isMerged(op)) return CLASS_TOOLS[classOf(annotationsOf(op))]
  return toolsText(values.map((value) => [value, classesOfVariant(op.variants[value] as VariantRoutes)]), op.discriminator)
}
