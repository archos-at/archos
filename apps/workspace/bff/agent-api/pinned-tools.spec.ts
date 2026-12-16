// @disk-inputs: ../../packages/agent/src/agent/tools/workspace/pinned_tools.json
/**
 * @vitest-environment node
 */

import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { BACKEND_OPERATIONS } from './backend-operations'
import { AGENT_OPERATIONS, doorCallOf } from './catalog'
import { agentInputSchemaOf } from './discovery-input-schema'
import { agentWritesOf, isPinnedForAgent, PINNED_TOOL_GROUP, pinnedToolName } from './exposure'
import { annotationsOf } from './operation'

const FIXTURE = resolve(__dirname, '../../../../packages/agent/src/agent/tools/workspace/pinned_tools.json')

function pinnedTools() {
  const catalog = AGENT_OPERATIONS.filter((op) => isPinnedForAgent(op.name)).map((op) => {
    const annotations = annotationsOf(op)
    return {
      name: op.name,
      tool: pinnedToolName(op.name),
      call: doorCallOf(op.name),
      title: annotations.title,
      description: op.description,
      inputSchema: agentInputSchemaOf(op),
      annotations,
      agentWrites: annotations.readOnlyHint ? null : agentWritesOf(op.name),
      feature: op.feature ?? null,
    }
  })
  const backend = BACKEND_OPERATIONS.filter((op) => isPinnedForAgent(op.name)).map((op) => ({
    name: op.name,
    tool: pinnedToolName(op.name),
    call: { name: op.name, input: {} },
    title: op.annotations.title,
    description: op.description,
    inputSchema: op.inputSchema,
    annotations: op.annotations,
    agentWrites: null,
    feature: op.feature ?? null,
  }))
  return [...catalog, ...backend]
}

describe('the operations the in-product agent is served as named tools', () => {
  it('are the committed fixture', () => {
    const generated =
      JSON.stringify(
        {
          comment:
            'Written by apps/workspace/bff/agent-api/pinned-tools.spec.ts from the exposure config: every operation with `agent: \'tool\'` (ADR-0221); `call` is what the tool sends the door. ' +
            'Read by tools/workspace. Regenerate with `task generate`.',
          group: PINNED_TOOL_GROUP,
          tools: pinnedTools(),
        },
        null,
        2,
      ) + '\n'
    expectGenerated(FIXTURE, generated)
  })

  it('name each tool once, so two operations never bind to one name', () => {
    const tools = pinnedTools().map((tool) => tool.tool)
    expect(new Set(tools).size).toBe(tools.length)
  })
})
