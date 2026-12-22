// @disk-inputs: tests/fixtures/workspace/catalog.json
/**
 * @vitest-environment node
 */

import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'

vi.mock('@/lib/agent-api/telemetry', () => ({ recordOperationCalled: vi.fn(), recordCapabilityMissing: vi.fn() }))

import { describeOperation, SENSITIVE_MATCH_NOTE, searchOperations } from '@/lib/agent-api/discovery'
import {
  annotationsOf,
  descriptionOf,
  type DoorOperation,
  isDestructiveVariant,
  isMerged,
  isShelfRoutes,
  routesOf,
  shelvesOf,
  type VariantRoutes,
} from '@/lib/agent-api/operation'
import { visibleBackendOperations, visibleOperations, visibleVariants } from '@/lib/agent-api/policy'
import type { AgentPrincipal } from '@/lib/agent-api/principal'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'

const FILE = join(process.cwd(), 'tests/fixtures/workspace/catalog.json')
const LIMIT = 10

const session = {
  userId: 'user_eval',
  email: 'eval@example.test',
  name: 'Eval',
  accessToken: '',
  organizationId: 'org_eval',
  organizationMembershipId: 'om_eval',
  role: 'admin' as const,
  permissions: [],
  featureFlags: [...REGISTRY_FLAG_SLUGS],
}
vi.stubEnv('REQUIRE_AUTH', 'true')
const agent: AgentPrincipal = { actor: 'piloti', credential: 'turn', session, clientId: null, scopes: [] }
const ctx = { principal: agent }

export const SEARCH_QUERIES = [
  'add member project',
  'Mitglied zu Projekt hinzufügen',
  'list project members',
  'Projektmitglieder anzeigen',
  'list projects',
  'Projekte auflisten',
  'create task',
  'Aufgabe erstellen',
  'inbox unread',
  'ungelesene Nachrichten im Eingang',
  'rename document',
  'Dokument umbenennen',
  'move document folder',
  'Datei in Ordner verschieben',
  'create folder',
  'Ordner anlegen',
  'document versions',
  'Fassungen eines Dokuments',
  'request review release',
  'Freigabe anfordern',
  'project memory',
  'Projektgedächtnis merken',
  'list proposals',
  'offene Vorschläge',
  'assign document responsible',
  'Verantwortlich zuweisen',
  'annotation reply',
  'Anmerkung beantworten',
  'conversation share',
  'Unterhaltung teilen',
  '',
  'a project list',
  '(a+)+$',
] as const

interface Hit {
  name: string
}

function searchNames(query: string): string[] {
  const result = searchOperations(ctx, { query, limit: LIMIT })
  const operations = (result.structuredContent as { operations?: Hit[] } | undefined)?.operations ?? []
  return operations.map((op) => op.name)
}

function described(name: string, variant?: string): { describe: string; describeText: string } {
  const result = describeOperation(ctx, { name, ...(variant ? { variant } : {}) })
  const first = result.content[0]
  const data = result.structuredContent as { summary: string; description: string; inputSchema: unknown; variants?: Record<string, string> }
  const text = first && first.type === 'text' ? first.text : ''
  const values = Object.entries(data.variants ?? {}).map(([value, line]) => `\n${value}: ${line}`).join('')
  return {
    describe: JSON.stringify(data),
    describeText: text
      .replace(values, () => (values ? '\n{values}' : ''))
      .replace(JSON.stringify(data.inputSchema), () => '{inputSchema}')
      .replace(data.description, () => '{description}')
      .replace(data.summary, () => '{summary}'),
  }
}

function variantsOf(op: DoorOperation) {
  if (!isMerged(op)) return {}
  const variants = Object.fromEntries(
    visibleVariants(agent, op).map((value) => [value, op.variants[value] as VariantRoutes] as const).map(([value, routes]) => [
      value,
      {
        summary: routes.summary,
        domains: [...new Set(routesOf(routes).map((route) => route.domain))],
        readOnly: annotationsOf(isShelfRoutes(routes) ? routes.project : routes).readOnlyHint,
        destructive: isDestructiveVariant(routes),
        routes: isShelfRoutes(routes) ? Object.fromEntries(shelvesOf(routes).map(([shelf, route]) => [shelf, route.name])) : { any: routes.name },
        ...described(op.name, value),
      },
    ]),
  )
  return { discriminator: op.discriminator, defaultValue: op.defaultValue ?? null, variants }
}

function render(): string {
  const operations = visibleOperations(agent).map((op) => {
    const annotations = annotationsOf(op, isMerged(op) ? visibleVariants(agent, op) : undefined)
    return {
      name: op.name,
      domain: op.domain,
      summary: op.summary,
      description: isMerged(op) ? descriptionOf(op, visibleVariants(agent, op)) : op.description,
      readOnly: annotations.readOnlyHint,
      destructive: annotations.destructiveHint,
      ...described(op.name),
      ...variantsOf(op),
    }
  })
  const backend = visibleBackendOperations(agent).map((op) => ({
    name: op.name,
    domain: op.domain,
    summary: op.summary,
    description: op.description,
    readOnly: op.annotations.readOnlyHint,
    destructive: op.annotations.destructiveHint,
    ...described(op.name),
  }))
  const search = Object.fromEntries(SEARCH_QUERIES.map((query) => [query, searchNames(query)]))
  const fixture = {
    comment:
      'Written by app/api/mcp/workspace-eval.fixture.spec.ts from the real catalog; served by ' +
      'evals/turn_census/fixture_workspace.py. Regenerate with `task generate`.',
    limit: LIMIT,
    operations: [...operations, ...backend],
    search,
  }
  return `${JSON.stringify(fixture, null, 1)}\n`
}

describe('the workspace eval catalog', () => {
  it('is what the production door shows for the in-product agent', () => {
    const rendered = render()
    expectGenerated(FILE, rendered)
  })

  it('finds for a German request what the English one finds', () => {
    const why =
      'The search weighs a word by how few operations use it, so a common verb in another operation’s description ' +
      '(or an argument named after one, `added_since`) can flip this rank. Reword the description you changed.'
    expect(searchNames('Mitglied zu Projekt hinzufügen')[0], why).toBe('project-update')
    expect(searchNames('add member project')[0], why).toBe('project-update')
  })

  it('does not let the people list pass for a project role: its hit says so, and the search says what is hidden', () => {
    const result = searchOperations(ctx, { query: 'Mitglied zu Projekt hinzufügen', limit: LIMIT })
    const content = result.structuredContent as { operations: { name: string; summary: string }[]; next: string }
    expect(content.operations[0]).toMatchObject({ name: 'project-update', summary: expect.stringMatching(/grants no access/) })
    expect(content.next.startsWith(SENSITIVE_MATCH_NOTE)).toBe(true)
  })

})
