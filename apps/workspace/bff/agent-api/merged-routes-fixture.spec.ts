// @disk-inputs: ../../packages/agent/src/agent/common/merged_routes.json
/**
 * @vitest-environment node
 */

import { resolve } from 'node:path'
import { describe, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { MERGED_OPERATIONS } from './catalog'
import { isShelfRoutes, shelvesOf } from './operation'

const FIXTURE = resolve(__dirname, '../../../../packages/agent/src/agent/common/merged_routes.json')

function routesOf(op: (typeof MERGED_OPERATIONS)[number]): Record<string, string | Record<string, string>> {
  return Object.fromEntries(
    Object.entries(op.variants).map(([value, routes]) => [
      value,
      isShelfRoutes(routes) ? Object.fromEntries(shelvesOf(routes).map(([shelf, route]) => [shelf, route.name])) : routes.name,
    ]),
  )
}

describe('the route each value of a merged operation runs, as the in-product agent reads it', () => {
  it('is the committed fixture', () => {
    const operations = Object.fromEntries(
      [...MERGED_OPERATIONS]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((op) => [op.name, { discriminator: op.discriminator, defaultValue: op.defaultValue ?? null, routes: routesOf(op) }]),
    )
    const generated =
      JSON.stringify(
        {
          comment:
            'Written by apps/workspace/bff/agent-api/merged-routes-fixture.spec.ts from MERGED_OPERATIONS. Read by agent/common/merged_routes.py. Regenerate with `task generate`.',
          operations,
        },
        null,
        2,
      ) + '\n'
    expectGenerated(FIXTURE, generated)
  })
})
