// @disk-inputs: ../../packages/agent/src/agent/common/merged_routes.json, ../../packages/agent/src/agent/common/command_policy.json, ../cad-connector/src/cad_connector/command_policy.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { ANSWERED_IN_TURN, answersOnly } from './answers-only'
import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS, MERGED_OPERATIONS } from './catalog'
import { flatFieldsOf } from './flat-input'
import { type AgentOperation, isShelfRoutes, shelvesOf, annotationsOf } from './operation'

const FIXTURE = resolve(__dirname, '../../../../packages/agent/src/agent/common/merged_routes.json')
const COMMANDS_FIXTURE = resolve(__dirname, '../../../../packages/agent/src/agent/common/command_policy.json')

const COMMAND_POLICY = resolve(__dirname, '../../../cad-connector/src/cad_connector/command_policy.json')

function routesOf(op: (typeof MERGED_OPERATIONS)[number]): Record<string, string | Record<string, string>> {
  return Object.fromEntries(
    Object.entries(op.variants).map(([value, routes]) => [
      value,
      isShelfRoutes(routes) ? Object.fromEntries(shelvesOf(routes).map(([shelf, route]) => [shelf, route.name])) : routes.name,
    ]),
  )
}

const namesOf = (operations: readonly { name: string }[]) => operations.map((op) => op.name).sort()

function reads(): string[] {
  return namesOf([
    ...AGENT_OPERATIONS.filter((op) => annotationsOf(op).readOnlyHint),
    ...BACKEND_OPERATIONS.filter((op) => op.annotations.readOnlyHint),
  ])
}

function commandAccess(): Record<string, string> {
  const { commands } = JSON.parse(readFileSync(COMMAND_POLICY, 'utf8')) as { commands: Record<string, { access: string }> }
  return Object.fromEntries(Object.entries(commands).map(([name, { access }]) => [name, access]))
}

function startsModel(): string[] {
  return namesOf([...AGENT_OPERATIONS, ...BACKEND_OPERATIONS].filter((op) => op.startsModel))
}

function placesOf(op: AgentOperation): { params?: string[]; query?: string[]; body?: true; renamed?: Record<string, string> } {
  const known = [...flatFieldsOf(op).known]
  const plain = (slot: string) => known.filter(([name, field]) => field.slot === slot && field.key === name).map(([name]) => name)
  const renamed = known.filter(([name, field]) => field.key !== name).map(([name, { slot, key }]) => [name, `${slot}.${key}`])
  const [params, query] = [plain('params'), plain('query')]
  return {
    ...(params.length > 0 ? { params } : {}),
    ...(query.length > 0 ? { query } : {}),
    ...(op.body ? { body: true as const } : {}),
    ...(renamed.length > 0 ? { renamed: Object.fromEntries(renamed) } : {}),
  }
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
          places: Object.fromEntries(AGENT_OPERATIONS.map((op) => [op.name, placesOf(op)])),
          reads: reads(),
          answersOnly: answersOnly(),
          answeredInTurn: ANSWERED_IN_TURN,
          startsModel: startsModel(),
        },
        null,
        2,
      ) + '\n'
    expectGenerated(FIXTURE, generated)
  })

  it('carries what each command of the CAD program does', () => {
    expectGenerated(COMMANDS_FIXTURE, JSON.stringify({ 'cad-read': commandAccess() }, null, 2) + '\n')
  })
})
