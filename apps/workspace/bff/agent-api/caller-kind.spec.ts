// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'

import { callsTo, importsOf, nodesOf, parseSource, sourcesNaming, ts } from '@/test-utils/source-ast'

const PRINCIPAL = 'bff/agent-api/principal.ts'

function readsActorOfAPrincipal(source: ts.SourceFile): boolean {
  return nodesOf(source, ts.isPropertyAccessExpression).some(
    (access) => access.name.text === 'actor' && /principal$/i.test(access.expression.getText(source)),
  )
}

function namesOutsideAgent(source: ts.SourceFile): boolean {
  return nodesOf(source, ts.isStringLiteral).some((literal) => literal.text === 'external_agent')
}

const DOOR_HELPERS = ['callDoorOf', 'actingDoor'] as const

const BRANCHES_ON_THE_DOOR: Readonly<Record<string, string>> = {
  'bff/agent-api/call-origin.ts callDoorOf': 'row 31: the door label, telemetry only once rows 34 to 37 read the credential',
  'bff/agent-api/telemetry.ts callDoorOf': 'row 32: a label on each event',
  'bff/agent-api/own-shelf.ts callDoorOf': 'row 28: which shelf a door reads',
  'bff/agent-api/discovery-call.ts kindOf': 'row 13: the backend context kind a call is signed with',
  'bff/agent-asks/service.ts actingDoor': 'row 40: forwarded to the ask’s turn for telemetry',
  'bff/cross-project/service.ts actingDoor': 'row 37: a turn without a conversation is refused',
  'bff/documents/personal-shelf-door.ts actingDoor': 'row 36: the personal shelf as row 28',
  'bff/documents/draft-writer.ts actingDoor': 'row 35: whose draft a write makes',
  'bff/documents/draft-writer.ts kindOf': 'row 35: whose draft a write makes',
  'bff/drawing-tape/engine.ts kindOf': 'row 34: the UI’s own measuring, which no door calls',
}

function doorBranches(file: string): string[] {
  const source = parseSource(file)
  const contextKind = importsOf(source).some((edge) => edge.specifier.includes('conversation-context') && edge.names.includes('kindOf'))
  const helpers = contextKind ? [...DOOR_HELPERS, 'kindOf'] : DOOR_HELPERS
  return helpers.filter((name) => callsTo(source, name).length > 0).map((name) => `${file} ${name}`)
}

describe('the door answers a call by what it carries, not by which agent makes it (ADR-0225)', () => {
  it('reads no principal’s actor: read its credential, its turn or its earned grant', () => {
    const readers = sourcesNaming(['actor']).filter((file) => readsActorOfAPrincipal(parseSource(file)))
    expect(readers, 'docs/design/one-client.md names what each read becomes').toEqual([])
  })

  it('names the outside agent’s actor only where a credential is verified', () => {
    expect(namesOutsideAgent(parseSource(PRINCIPAL))).toBe(true)
    const naming = sourcesNaming(['external_agent']).filter((file) => file !== PRINCIPAL && namesOutsideAgent(parseSource(file)))
    expect(naming).toEqual(['bff/agent-api/testing/platform-door-script.ts'])
  })

  it('branches on the door a call came through only where docs/design/one-client.md settles it, row by row', () => {
    const branches = sourcesNaming([...DOOR_HELPERS, 'kindOf']).flatMap(doorBranches).sort()
    expect(branches, 'read the credential instead, or name the row that keeps the branch').toEqual(Object.keys(BRANCHES_ON_THE_DOOR).sort())
  })
})
