import 'server-only'

import { annotationsOf, isMerged, routesOf, type VariantRoutes } from './operation'
import { CLASS_TOOLS, classesOf } from './operation-class'
import { findCallableOperation, findVisibleBackendOperation, visibleVariants } from './policy'
import type { AgentPrincipal } from './principal'
import { SCRIPT_RUN } from './script-run-offer'

/** `script-run` for work that only reads; it takes the same input. */
export const SCRIPT_READ_TOOL = {
  title: 'Run a reading script',
  description:
    `${SCRIPT_RUN} for work that only reads, with the same module form, sandbox and limits: find, go through, filter and ` +
    'compute over what is there. Its `tools` holds only operations that read, and a value of one that changes or deletes ' +
    'is refused: it files nothing and changes no record, and files it makes are handed over as downloads. ' +
    `${SCRIPT_RUN}'s description says how to call them and make files.`,
}

/** Whether the name is an operation with no value that only reads. A name that is no operation is refused when called, with why. */
export function changes(principal: AgentPrincipal, name: string): boolean {
  const op = findCallableOperation(principal, name)
  if (!op) return findVisibleBackendOperation(principal, name)?.annotations.readOnlyHint === false
  const routes = isMerged(op) ? visibleVariants(principal, op).flatMap((value) => routesOf(op.variants[value] as VariantRoutes)) : [op]
  return !classesOf(routes.map((route) => annotationsOf(route))).includes('read')
}

export function notInAReadingScript(operations: readonly string[]): string {
  return `Not in \`tools\`, since they change or delete: ${operations.join(', ')}. ${SCRIPT_RUN} runs what changes; a deletion runs with ${CLASS_TOOLS.delete} on its own.`
}
