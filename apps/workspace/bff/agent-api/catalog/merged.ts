import type { AgentOperation, MergedOperation, ShelfRoutes } from '../operation'
import { variantsOfRoutes } from '../variants'
import { bimMergedOperations } from './bim-operations'
import { cadMergedOperations } from './cad'
import { collaborationMergedOperations } from './collaboration-operations'
import { connectorMergedOperations } from './connector-operations'
import { conversationMergedOperations } from './conversation-operations'
import { documentMergedOperations } from './document-operations'
import { fileRunMergedOperations } from './file-run-operations'
import { folderMergedOperations } from './folder-operations'
import { knowledgeMergedOperations } from './knowledge-operations'
import { mailMergedOperations } from './mail-operations'
import { organizationMergedOperations } from './organization-operations'
import { platformCadReleaseMergedOperations } from './platform-cad-releases'
import { projectMergedOperations } from './project-operations'
import { reviewMergedOperations } from './review-operations'
import { sensitiveMergedOperations } from './sensitive-operations'
import { taskMergedOperations } from './task-operations'

export const MERGED_OPERATIONS = [
  ...fileRunMergedOperations,
  ...folderMergedOperations,
  ...documentMergedOperations,
  ...projectMergedOperations,
  ...reviewMergedOperations,
  ...conversationMergedOperations,
  ...collaborationMergedOperations,
  ...taskMergedOperations,
  ...bimMergedOperations,
  ...cadMergedOperations,
  ...mailMergedOperations,
  ...knowledgeMergedOperations,
  ...organizationMergedOperations,
  ...connectorMergedOperations,
  ...sensitiveMergedOperations,
  ...platformCadReleaseMergedOperations,
] as const

type Merged = (typeof MERGED_OPERATIONS)[number]

type PersonalRouteNameOf<R> = R extends { readonly personal: AgentOperation } ? R['personal']['name'] : never

type RouteNamesOf<R> = R extends ShelfRoutes
  ? R['project']['name'] | R['office']['name'] | PersonalRouteNameOf<R>
  : R extends AgentOperation
    ? R['name']
    : never

type VariantsOf<M> = M extends MergedOperation<string, infer V> ? V : never

export type VariantRouteName = Merged extends infer M ? (M extends Merged ? RouteNamesOf<VariantsOf<M>[keyof VariantsOf<M>]> : never) : never

export type VariantKey = Merged extends infer M
  ? M extends Merged
    ? `${M['name']}#${keyof VariantsOf<M> & string}`
    : never
  : never

export type MergedOperationName = Merged['name']

export const VARIANTS_OF_ROUTES = variantsOfRoutes(MERGED_OPERATIONS)

export { isVariantRoute, routeNamesOf, variantKeyOfRoute, variantOfRoute } from './merged-routes'

const mergedByName = new Map<string, MergedOperation>(MERGED_OPERATIONS.map((op) => [op.name, op]))

export function findMergedOperation(name: string): MergedOperation | undefined {
  return mergedByName.get(name)
}
