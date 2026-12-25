import 'server-only'
import { NOTHING_RELEASED, listedJurisdictions, resolveJurisdiction, type Jurisdiction } from '@/lib/base-knowledge/context/jurisdiction'
import { releasedJurisdictions } from '@/lib/base-knowledge/context/released-jurisdictions'
import { knowledgeContextForJurisdiction, knowledgeContextForTurn } from '@/lib/base-knowledge/context/service'
import type { KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import type { BackendOperation, JsonSchemaObject } from './backend-operations'

export class JurisdictionRefusal extends Error {
  constructor(
    message: string,
    readonly code: 'invalid_jurisdiction' | 'site_unknown' = 'invalid_jurisdiction',
  ) {
    super(message)
  }
}

const BUILDING_LAW_SHELF = 'base'

const JURISDICTION_ARGUMENT =
  'The state or country whose law this call reads (full name, alias or territory id). ' +
  'Omitted: the project’s site; without one the call is refused. ' +
  'Never read from the question; an unknown or ambiguous value is refused with the names it accepts.'

function readsBuildingLaw(op: BackendOperation, args: Record<string, unknown>): boolean {
  if (op.reads === 'law') return true
  const shelf = typeof args.shelf === 'string' ? args.shelf.trim() : ''
  return shelf === '' || shelf === BUILDING_LAW_SHELF
}

function needsJurisdiction(op: BackendOperation, args: Record<string, unknown>, context: KnowledgeContext): boolean {
  return op.resolvesJurisdiction === true && context.gate?.state === 'site_unknown' && readsBuildingLaw(op, args)
}

function unplacedSiteRefusal(op: BackendOperation, projectId: string | null, held: readonly Jurisdiction[]): string {
  const missing = projectId
    ? 'this project has no site in its profile'
    : 'this conversation belongs to no project, so it has no project site'
  const own = op.reads === 'law' ? '' : ` A search of the project’s or the office’s own documents needs none: name its \`shelf\`.`
  if (held.length === 0) return `${op.name} reads no building law here: ${NOTHING_RELEASED}${own}`
  return (
    `${op.name} needs \`jurisdiction\` to know whose building law binds: ${missing}. The office has building law for ${listedJurisdictions(held)}. ` +
    `Pass \`jurisdiction\` for the place the person names, or ask them where the project is.${own}`
  )
}

export function withJurisdictionArgument(schema: JsonSchemaObject): JsonSchemaObject {
  const given = schema.properties?.jurisdiction
  if (typeof given !== 'object' || given === null) return schema
  return { ...schema, properties: { ...schema.properties, jurisdiction: { ...given, description: JURISDICTION_ARGUMENT } } }
}

async function contextForJurisdiction(
  organizationId: string,
  projectId: string | null,
  turnContext: KnowledgeContext,
  territoryId: string
): Promise<KnowledgeContext> {
  const leaf = turnContext.gate?.leaves?.[0]
  const chain = leaf ? (turnContext.chains?.[leaf.territoryId] ?? []) : []
  if (leaf?.basis === 'project' && (leaf.territoryId === territoryId || chain.includes(territoryId))) return turnContext
  return knowledgeContextForJurisdiction(organizationId, projectId, territoryId)
}

export interface LawOfCall {
  readonly knowledgeContext: KnowledgeContext
  readonly jurisdiction?: string
}

export async function lawOfCall(
  op: BackendOperation,
  args: Record<string, unknown>,
  organizationId: string,
  projectId: string | null,
): Promise<LawOfCall> {
  const turnContext = await knowledgeContextForTurn(organizationId, projectId, undefined, null, 'operation')
  const token = op.resolvesJurisdiction && typeof args.jurisdiction === 'string' ? args.jurisdiction.trim() : ''
  if (!token) {
    if (!needsJurisdiction(op, args, turnContext)) return { knowledgeContext: turnContext }
    throw new JurisdictionRefusal(unplacedSiteRefusal(op, projectId, await releasedJurisdictions(organizationId)), 'site_unknown')
  }
  const resolved = resolveJurisdiction(await releasedJurisdictions(organizationId), turnContext, token)
  if (!resolved.ok) throw new JurisdictionRefusal(resolved.message)
  const jurisdiction = resolved.jurisdiction.territoryId
  return { jurisdiction, knowledgeContext: await contextForJurisdiction(organizationId, projectId, turnContext, jurisdiction) }
}
