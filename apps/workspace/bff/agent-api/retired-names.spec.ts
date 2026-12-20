/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))
vi.mock('./dispatch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./dispatch')>()),
  callOperation: vi.fn(),
}))

import { MERGED_OPERATIONS, variantOfRoute } from './catalog'
import { describeOperation, runOperation } from './discovery'
import { callOperation } from './dispatch'
import { type MergedOperation, type VariantRoutes, routesOf } from './operation'
import { findCallableOperation, findVisibleOperation, isRetiredName, retiredNameRefusal, visibleVariants } from './policy'
import type { AgentPrincipal } from './principal'
import { scriptCallRefusal } from './script-run'
import { REGISTRY_FLAG_SLUGS } from '@/lib/authz/feature-flags'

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
const agent: AgentPrincipal = { actor: 'external_agent', credential: 'person', session, clientId: 'eval', scopes: [] }

const routesAt = (op: MergedOperation, value: string) => routesOf((op.variants as Readonly<Record<string, VariantRoutes>>)[value]!)

const shown = MERGED_OPERATIONS.flatMap((op) =>
  visibleVariants(agent, op).flatMap((value) =>
    routesAt(op, value)
      .filter((route) => route.name !== op.name)
      .map((route) => ({ route: route.name, op, value })),
  ),
)
const hidden = MERGED_OPERATIONS.flatMap((op) =>
  Object.keys(op.variants)
    .filter((value) => !visibleVariants(agent, op).includes(value))
    .flatMap((value) => routesAt(op, value).map((route) => route.name))
    .filter((route) => route !== op.name),
)

describe('a route name a merged operation absorbed', () => {
  it('is retired at the door for every value a caller sees, and still found inside', () => {
    expect(shown.length).toBeGreaterThan(200)
    for (const { route } of shown) {
      expect(isRetiredName(route), route).toBe(true)
      expect(findCallableOperation(agent, route), route).toBeUndefined()
      expect(findVisibleOperation(agent, route), route).toBeDefined()
    }
  })

  it('is answered with the call that replaces it: the operation, its value and the shelf', () => {
    for (const { route, op, value } of shown) {
      const refusal = retiredNameRefusal(agent, route)
      expect(refusal, route).toContain(`\`${op.name}\` with \`${op.discriminator}: ${value}\``)
      expect(refusal?.includes('office_shelf'), route).toBe(variantOfRoute(route)?.shelf === 'office')
    }
  })

  it('names nothing of a value the caller may not see', () => {
    expect(hidden.length).toBeGreaterThan(0)
    for (const route of hidden) expect(retiredNameRefusal(agent, route), route).toBeUndefined()
  })

  it('leaves a merged operation and an operation of its own callable', () => {
    for (const op of MERGED_OPERATIONS) expect(isRetiredName(op.name), op.name).toBe(false)
    expect(findCallableOperation(agent, 'bim-model-query')).toBeDefined()
  })

  it('refuses a call and a description by the old name, and runs nothing', async () => {
    const { route, op, value } = shown[0]!
    const call = await runOperation({ principal: agent }, route, {})
    const described = describeOperation({ principal: agent }, { name: route })
    for (const result of [call, described]) {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.content)).toContain(`${op.discriminator}: ${value}`)
    }
    expect(callOperation).not.toHaveBeenCalled()
  })

  it('is refused inside a script with the same pointer', () => {
    const { route, op } = shown[0]!
    expect(scriptCallRefusal(agent, route, {})).toContain(`\`${op.name}\``)
  })
})
