import 'server-only'
import { resolveJurisdiction } from '@/lib/base-knowledge/context/jurisdiction'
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
  'The state, or the country for national law, whose binding law this call reads: a full name, alias or territory id. ' +
  'Omitted, the project’s site. Without a project site, a call that reads building law is refused until this is passed: ' +
  'the office’s own place is never assumed. Never read from the question; an unknown or ambiguous value is refused with the names it accepts.'

function readsBuildingLaw(op: BackendOperation, args: Record<string, unknown>): boolean {
  if (op.reads === 'law') return true
  const shelf = typeof args.shelf === 'string' ? args.shelf.trim() : ''
  return shelf === '' || shelf === BUILDING_LAW_SHELF
}

function unplacedSiteRefusal(
  op: BackendOperation,
  args: Record<string, unknown>,
  context: KnowledgeContext,
  projectId: string | null,
): string | null {
  const leaf = context.gate?.leaves?.[0]
  if (!op.resolvesJurisdiction || leaf?.basis !== 'office' || !readsBuildingLaw(op, args)) return null
  const place = leaf.places[0] ?? leaf.territoryId
  const missing = projectId
    ? 'this project has no site in its profile'
    : 'this conversation belongs to no project, so it has no project site'
  const own = op.reads === 'law' ? '' : ` A search of the project’s or the office’s own documents needs none: name its \`shelf\`.`
  return (
    `${op.name} needs \`jurisdiction\` to know whose building law binds: ${missing}, and the office’s default place (${place}) is no project’s site. ` +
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
    const unplaced = unplacedSiteRefusal(op, args, turnContext, projectId)
    if (unplaced) throw new JurisdictionRefusal(unplaced, 'site_unknown')
    return { knowledgeContext: turnContext }
  }
  const resolved = resolveJurisdiction(await releasedJurisdictions(organizationId), turnContext, token)
  if (!resolved.ok) throw new JurisdictionRefusal(resolved.message)
  const jurisdiction = resolved.jurisdiction.territoryId
  return { jurisdiction, knowledgeContext: await contextForJurisdiction(organizationId, projectId, turnContext, jurisdiction) }
}
