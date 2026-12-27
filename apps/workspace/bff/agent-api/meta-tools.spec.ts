// @disk-inputs: ../../packages/agent/src/agent/tools/workspace/meta_tools.json
/**
 * @vitest-environment node
 */

import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { metaToolsFor } from './discovery'
import { AGENT_DOMAINS } from './operation'

const CREDENTIALS = ['turn', 'person'] as const

const FIXTURE = resolve(__dirname, '../../../../packages/agent/src/agent/tools/workspace/meta_tools.json')

describe('the meta-tools the in-product agent reads', () => {
  it('are the committed fixture', () => {
    const generated =
      JSON.stringify(
        {
          comment:
            'Written by apps/workspace/bff/agent-api/meta-tools.spec.ts from metaToolsFor (discovery.ts), the in-product variant. Read by tools/workspace/register.py. Regenerate with `task generate`.',
          tools: metaToolsFor({ credential: CREDENTIALS[0] }),
        },
        null,
        2,
      ) + '\n'
    expectGenerated(FIXTURE, generated)
  })

  it('send the agent past search to its own tools, and keep "Start here" for external clients', () => {
    const [own, external] = CREDENTIALS.map((credential) => metaToolsFor({ credential })['search-operations']!.description)
    expect(own).toContain("your own tools' work")
    expect(own).toContain('BIM checks')
    expect(own).not.toMatch(/Start here|building-law|BIM models\)/)
    expect(external).toContain('Start here')
  })

  it('offer every caller the office door’s domains, never the operator console', () => {
    const domainsOf = (credential: (typeof CREDENTIALS)[number]) =>
      (metaToolsFor({ credential })['search-operations']!.inputSchema as { properties: { domain: { enum: string[] } } }).properties.domain.enum
    for (const credential of CREDENTIALS) {
      expect(domainsOf(credential)).toEqual(AGENT_DOMAINS.filter((domain) => domain !== 'platform'))
    }
  })
})
