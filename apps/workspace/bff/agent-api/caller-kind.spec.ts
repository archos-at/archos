// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'

import { nodesOf, parseSource, productionSources, ts } from '@/test-utils/source-ast'

const PRINCIPAL = 'bff/agent-api/principal.ts'

function readsActorOfAPrincipal(source: ts.SourceFile): boolean {
  return nodesOf(source, ts.isPropertyAccessExpression).some(
    (access) => access.name.text === 'actor' && /principal$/i.test(access.expression.getText(source)),
  )
}

function namesOutsideAgent(source: ts.SourceFile): boolean {
  return nodesOf(source, ts.isStringLiteral).some((literal) => literal.text === 'external_agent')
}

describe('the door answers a call by what it carries, not by which agent makes it (ADR-0225)', () => {
  it('reads no principal’s actor: read its credential, its turn or its earned grant', () => {
    const readers = productionSources().filter((file) => readsActorOfAPrincipal(parseSource(file)))
    expect(readers, 'docs/design/one-client.md names what each read becomes').toEqual([])
  })

  it('names the outside agent’s actor only where a credential is verified', () => {
    expect(namesOutsideAgent(parseSource(PRINCIPAL))).toBe(true)
    const naming = productionSources().filter((file) => file !== PRINCIPAL && namesOutsideAgent(parseSource(file)))
    expect(naming).toEqual(['bff/agent-api/testing/platform-door-script.ts'])
  })
})
