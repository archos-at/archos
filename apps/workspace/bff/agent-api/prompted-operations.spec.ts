// @disk-inputs: ../../packages/agent/src/agent/tools/execute/prompted_operations.json
/**
 * @vitest-environment node
 */

import { resolve } from 'node:path'
import { describe, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { BACKEND_OPERATIONS } from './backend-operations'

const MOST_CALLED = ['law-lookup', 'knowledge-search', 'passage-read', 'files-browse', 'document-look'] as const

const PROMPTED = resolve(__dirname, '../../../../packages/agent/src/agent/tools/execute/prompted_operations.json')

describe('the operations whose input the in-product agent has in every prompt', () => {
  it('are the committed fixture', () => {
    const operations = MOST_CALLED.map((called) => {
      const { name, summary, inputSchema } = BACKEND_OPERATIONS.find((op) => op.name === called)!
      return { name, summary, inputSchema }
    })
    const generated =
      JSON.stringify(
        {
          comment:
            'Written by apps/workspace/bff/agent-api/prompted-operations.spec.ts from BACKEND_OPERATIONS. The operations are the ones the in-product agent called most in its traces of 2026-12-09 to 2026-12-23 (454 of the 546 calls read that were no description). Read by tools/execute/prompted_operations.py. Regenerate with `task generate`.',
          operations,
        },
        null,
        2,
      ) + '\n'
    expectGenerated(PROMPTED, generated)
  })
})
