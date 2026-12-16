// @disk-inputs: tests/fixtures/exposure.json
/**
 * @vitest-environment node
 */

import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'


import { AGENT_ASK_OPERATIONS } from '@/lib/agent-asks/ask-wire'
import { PROPOSAL_DECISION_OPERATIONS } from '@/lib/proposals/operation-applier'
import { BACKEND_OPERATIONS, AGENT_TOOL_FOR } from './backend-operations'
import { AGENT_OPERATIONS, DOOR_OPERATIONS, MERGED_OPERATIONS, variantOfRoute } from './catalog'
import { agentWritesOf, exposureOf, isPinnedForAgent, isRouteOfferedTo, rowOfferedTo } from './exposure'
import { EXPOSURE, type Exposure, WITHHELD_CATEGORIES } from './exposure.config'
import { variantKey } from './variants'
import { APP_TOOLS } from './catalog/app-views'
import { type AgentOperation, type Sensitivity, annotationsOf, isMerged, routesOf } from './operation'
import { callDecision, maySeeSensitive, SENSITIVE_SCOPE, visibleOperations, visibleVariants } from './policy'
import type { AgentPrincipal } from './principal'
import { HELD_MAIL, OFFERED, SENSITIVE } from './exposure-presets'
import { mailThreadChange } from './catalog/mail-operations'

const IN_PRODUCT_ACTOR = 'piloti' as const

const FIXTURE = join(process.cwd(), 'tests/fixtures/exposure.json')
const NATIVE = /^native:(?:[a-z][a-z0-9_]*|[a-z][a-z0-9]*(?:-[a-z0-9]+)+)$/

const MOVED_TO_THE_DOOR: ReadonlySet<string> = new Set(['law-lookup', 'ifc-measure', 'dxf-measure', 'drawing-measure', 'document-look', 'knowledge-search'])

const entries = EXPOSURE as Readonly<Record<string, Exposure>>
const entry = (name: string): Exposure => exposureOf(name) as Exposure
const variantKeys = MERGED_OPERATIONS.flatMap((op) => Object.keys(op.variants).map((value) => variantKey(op.name, value)))
const plainlyOffered = (exposure: Exposure): boolean =>
  exposure.needs === undefined && exposure.shortcut === undefined && exposure.office !== false && exposure.platform !== true

describe('the exposure config', () => {
  it('has an entry for every operation, the read tools and the app-only tools, and for nothing else (no silent default)', () => {
    const names = [
      ...DOOR_OPERATIONS.filter((op) => !isMerged(op)).map((op) => op.name),
      ...variantKeys,
      ...BACKEND_OPERATIONS.map((op) => op.name),
      ...APP_TOOLS.map((tool) => tool.name),
    ]
    expect(names.filter((name) => !Object.hasOwn(entries, name)), 'give each an entry in exposure.config.ts').toEqual([])
    expect(Object.keys(entries).filter((name) => !names.includes(name)), 'no operation has this name').toEqual([])
  })

  it('withholds from everyone, with a category and a reason', () => {
    for (const [name, exposure] of Object.entries(entries)) {
      if (!exposure.withheld) continue
      expect(WITHHELD_CATEGORIES, name).toContain(exposure.withheld.category)
      expect(exposure.withheld.reason.length, name).toBeGreaterThan(30)
      expect({ office: exposure.office, needs: exposure.needs, shortcut: exposure.shortcut, platform: exposure.platform }, name).toEqual({
        office: undefined,
        needs: undefined,
        shortcut: undefined,
        platform: undefined,
      })
    }
  })

  it('says why wherever an entry is not plainly offered to an outside agent and to the in-product agent', () => {
    const silent = Object.entries(entries)
      .filter(([, exposure]) => !plainlyOffered(exposure) && !exposure.withheld)
      .filter(([, exposure]) => (exposure.reason ?? '').length < 20)
      .map(([name]) => name)
    expect(silent, 'give the entry a `reason`').toEqual([])
  })

  it('offers the platform domain on the platform door, and only there', () => {
    for (const op of AGENT_OPERATIONS) {
      const exposure = entry(op.name)
      if (exposure.withheld) continue
      expect(exposure.platform === true, op.name).toBe(op.domain === 'platform')
      if (op.domain === 'platform') expect([exposure.office, exposure.needs, exposure.shortcut], op.name).toEqual([undefined, undefined, undefined])
    }
    for (const op of BACKEND_OPERATIONS) expect(entry(op.name).platform, op.name).toBeUndefined()
  })

  it('never offers a turn what it may not propose: a sensitive operation, an ask, a decision on a proposal', () => {
    const session = { userId: 'user_1', organizationId: 'org_1', role: 'admin', permissions: [] } as unknown as AgentPrincipal['session']
    const turn: AgentPrincipal = { actor: IN_PRODUCT_ACTOR, credential: 'turn', session, clientId: null, scopes: [SENSITIVE_SCOPE] }
    const seen = new Set(visibleOperations(turn).map((op) => op.name))
    for (const op of MERGED_OPERATIONS) {
      if (!seen.has(op.name)) continue
      for (const value of visibleVariants(turn, op)) {
        const routes = routesOf((op.variants as Record<string, Parameters<typeof routesOf>[0]>)[value] as Parameters<typeof routesOf>[0])
        expect(routes.filter((route) => route.sensitivity).map((route) => route.name), `${op.name} ${value}`).toEqual([])
      }
    }
    for (const op of AGENT_OPERATIONS) if (op.sensitivity && seen.has(op.name)) throw new Error(`${op.name} is sensitive`)
    for (const op of MERGED_OPERATIONS) {
      for (const [value, routes] of Object.entries(op.variants)) {
        expect(routesOf(routes).map((route) => entry(route.name)), variantKey(op.name, value)).toEqual(
          routesOf(routes).map(() => entries[variantKey(op.name, value)]),
        )
      }
    }
    for (const name of [...AGENT_ASK_OPERATIONS, ...PROPOSAL_DECISION_OPERATIONS]) {
      expect(entry(name).needs?.turn, name).toBe('never')
    }
  })

  it('keeps a held mail’s text and bytes from every agent, and evidence off every door (ADR-0137, D22)', () => {
    for (const name of ['inbound-mail-text-get', 'inbound-mail-part-content-get']) expect(entry(name), name).toMatchObject(HELD_MAIL)
    const evidence = Object.entries(entries).filter(([, exposure]) => exposure.withheld?.category === 'evidence').map(([name]) => name)
    expect(evidence).toContain('mail-get#held-original')
    for (const op of AGENT_OPERATIONS.filter((candidate) => /\/original$/.test(candidate.path))) {
      expect(entry(op.name).withheld?.category, op.name).toBe('evidence')
    }
  })

  it('lets no agent make a standing decision to follow a mail thread, and ends one only on the person’s yes (D31)', () => {
    const follow = AGENT_OPERATIONS.find((op) => op.name === 'mail-thread-follow')
    expect(follow?.sensitivity).toBe('control')
    expect(entry('mail-thread-follow')).toMatchObject(SENSITIVE)
    expect(entry('mail-thread-unfollow')).toEqual(OFFERED)
    const unfollow = AGENT_OPERATIONS.find((op) => op.name === 'mail-thread-unfollow') as AgentOperation
    expect(unfollow.personDecides).toBe(true)
    const session = { userId: 'user_1', organizationId: 'org_1', role: 'admin', permissions: [] } as unknown as AgentPrincipal['session']
    const inProduct: AgentPrincipal = { actor: IN_PRODUCT_ACTOR, credential: 'turn', session, clientId: null, scopes: [SENSITIVE_SCOPE] }
    const names = visibleOperations(inProduct).map((op) => op.name)
    expect(names).not.toContain('control-change')
    expect(visibleVariants(inProduct, mailThreadChange)).toContain('unfollow')
    expect(callDecision(inProduct, unfollow)).toBe('propose')
    expect(maySeeSensitive(inProduct, 'control')).toBe(false)
    const outside = (sensitiveGrant: Sensitivity[]): AgentPrincipal => ({
      actor: 'external_agent',
      credential: 'person',
      session,
      clientId: 'c',
      scopes: [SENSITIVE_SCOPE],
      sensitiveGrant,
    })
    expect(maySeeSensitive(outside(['control']), 'control')).toBe(true)
    expect(maySeeSensitive(outside([]), 'control')).toBe(false)
  })

  it('lets the person decide held mail: filing and dismissing run for an outside agent only on their yes', () => {
    for (const name of ['inbound-mail-file', 'inbound-mail-dismiss']) {
      expect(AGENT_OPERATIONS.find((op) => op.name === name)?.requiresPersonConfirmation, name).toBeDefined()
    }
  })

  it('offers an app-only tool to a view and to no model, and names only operations on the door (ADR-0142)', () => {
    const operations = new Set(AGENT_OPERATIONS.map((op) => op.name))
    for (const tool of APP_TOOLS) {
      expect(entry(tool.name), tool.name).toMatchObject({ office: false, app: true })
      expect(operations.has(tool.name), `${tool.name} must not be an operation name`).toBe(false)
      expect(isRouteOfferedTo('person', tool.operation), `${tool.operation} must be on the office door`).toBe(true)
    }
    for (const [name, exposure] of Object.entries(entries)) {
      if (exposure.app) expect(APP_TOOLS.map((tool) => tool.name), name).toContain(name)
    }
  })

  it('names a native tool by its bound name or an operation by its own, and gives each read tool its own', () => {
    for (const [name, exposure] of Object.entries(entries)) {
      if (exposure.shortcut && exposure.shortcut !== 'tool') expect(exposure.shortcut, name).toMatch(NATIVE)
    }
    for (const op of BACKEND_OPERATIONS.filter((op) => !MOVED_TO_THE_DOOR.has(op.name))) {
      expect(entry(op.name).shortcut, op.name).toBe(`native:${AGENT_TOOL_FOR[op.tool] ?? op.tool}`)
    }
  })

  it('offers a backend read that moved through the door (one-client step 4) to our agent like any client: found by search, run by call-operation, no named tool', () => {
    for (const name of MOVED_TO_THE_DOOR) {
      const op = BACKEND_OPERATIONS.find((candidate) => candidate.name === name)
      expect(entry(name).shortcut, name).toBeUndefined()
      expect(isPinnedForAgent(name), name).toBe(false)
      expect(rowOfferedTo('turn', entry(name)), name).toBe(true)
      expect(Boolean(op?.answersWithSources || op?.answersWithRecords), name).toBe(true)
    }
  })

  it('says how the agent writes only on a write the agent is offered, and why wherever it writes directly', () => {
    const operations = new Map<string, AgentOperation>(AGENT_OPERATIONS.map((op) => [op.name, op]))
    for (const op of MERGED_OPERATIONS) {
      for (const [value, routes] of Object.entries(op.variants)) operations.set(variantKey(op.name, value), routesOf(routes)[0] as AgentOperation)
    }
    for (const [name, exposure] of Object.entries(entries)) {
      if (!exposure.agentWrites) continue
      const op = operations.get(name)
      expect(op, `${name}: agentWrites is for a catalog write`).toBeDefined()
      expect(annotationsOf(op as AgentOperation).readOnlyHint, `${name}: a read runs anyway`).toBe(false)
      expect(rowOfferedTo('turn', exposure), `${name}: no turn is offered it`).toBe(true)
      if (exposure.agentWrites === 'direct') expect((exposure.reason ?? '').length, `${name}: say why it runs directly`).toBeGreaterThan(30)
    }
  })

  it('serves a named tool to the agent only for an operation on its door, never a sensitive one', () => {
    for (const op of AGENT_OPERATIONS) {
      if (entry(op.name).shortcut !== 'tool') continue
      expect(entry(op.name).withheld, op.name).toBeUndefined()
      expect(op.sensitivity, op.name).toBeUndefined()
    }
  })

  it('states confirming on the operation, never as a direct write: what the person decides a turn proposes on a card', () => {
    for (const op of AGENT_OPERATIONS) {
      if (!op.personDecides && !op.requiresPersonConfirmation && !op.sensitivity) continue
      expect(agentWritesOf(op.name), op.name).toBe('propose')
    }
  })

  it('names a turn need only where a row is one credential’s alone: an ask, a decision on a card, a turn’s own record, a link a turn must not mint', () => {
    const needs = Object.entries(entries).filter(([, exposure]) => exposure.needs?.turn).map(([name, exposure]) => `${name} ${exposure.needs?.turn}`)
    expect(needs.sort()).toEqual(
      [
        'agent-ask#ask never',
        'agent-ask#cancel never',
        'agent-ask-get never',
        'document-upload#link never',
        'project-get#intake-needs only',
        'project-intake-change#reading-record only',
        'project-intake-change#reading-withdraw only',
        'proposal-change#apply never',
        'proposal-change#create only',
        'proposal-change#dismiss never',
        'proposal-change#undo-change never',
        'review-change#respond never',
      ].sort(),
    )
  })

  it('leaves no memory row to a turn alone: every agent writes a note with memory-change `act: create`', () => {
    const alone = Object.entries(entries).filter(([name, exposure]) => /^(personal-)?memory-change#/.test(name) && exposure.needs?.turn === 'only')
    expect(alone.map(([name]) => name)).toEqual([])
    expect(entries['memory-change#create']).toMatchObject({ agentWrites: 'direct' })
    expect(entries['memory-change#create']?.needs).toBeUndefined()
    for (const retired of ['memory-change#project-create', 'memory-change#organization-create', 'personal-memory-change#create']) {
      expect(entries[retired], retired).toBeUndefined()
    }
  })

  it('is what tests/fixtures/exposure.json says (`task generate` rewrites it)', () => {
    const rendered = render()
    expectGenerated(FIXTURE, rendered)
  })
})

function render(): string {
  const row = (name: string, kind: 'catalog' | 'variant' | 'backend', domain: string, sensitivity: string | null) => {
    const exposure = entries[name] as Exposure
    return [
      name,
      {
        kind,
        domain,
        sensitivity,
        external: rowOfferedTo('person', exposure),
        agent: sensitivity ? false : (exposure.shortcut ?? rowOfferedTo('turn', exposure)),
        ...(exposure.needs?.turn ? { turn: exposure.needs.turn } : {}),
        agentWrites: exposure.agentWrites ?? null,
        platform: exposure.platform === true,
        withheld: exposure.withheld ?? null,
        ...(exposure.licensedText ? { licensedText: exposure.licensedText } : {}),
        reason: exposure.reason ?? null,
      },
    ] as const
  }
  const variantRow = (key: string, routes: readonly AgentOperation[]) => {
    const [name, fields] = row(key, 'variant', routes[0]?.domain ?? '', routes[0]?.sensitivity ?? null)
    return [name, { ...fields, routes: routes.map((route) => route.name) }] as const
  }
  const operations = Object.fromEntries([
    ...AGENT_OPERATIONS.filter((op) => !variantOfRoute(op.name)).map((op) => row(op.name, 'catalog', op.domain, op.sensitivity ?? null)),
    ...MERGED_OPERATIONS.flatMap((op) =>
      Object.entries(op.variants).map(([value, routes]) => variantRow(variantKey(op.name, value), routesOf(routes))),
    ),
    ...BACKEND_OPERATIONS.map((op) => row(op.name, 'backend', op.domain, null)),
  ])
  const appTools = Object.fromEntries(
    APP_TOOLS.map((tool) => [tool.name, { view: tool.view, operation: tool.operation, app: entry(tool.name).app === true, reason: entry(tool.name).reason ?? null }])
  )
  const fixture = {
    comment:
      'Who sees each capability: apps/workspace/bff/agent-api/exposure.config.ts, written by exposure.config.spec.ts ' +
      '(`task generate`). `external` is whether a person’s token is offered it, `agent` whether a turn is (a turn holds no ' +
      'sensitivity grant): true, false, "tool" ' +
      '(served to our agent as a named tool, pinned_tools.json) or "native:<tool>" (our agent’s client uses that tool; the door ' +
      'hides the operation from a turn). `turn` is the row’s need, where it has one: "only" a turn, or "never" a turn. ' +
      'Sensitivity and the person’s yes are properties of the operation, read against the call for every client. ' +
      '`agentWrites` is how a turn’s write runs: "direct", or null for a proposal. ' +
      '`appTools` are the MCP Apps views’ app-only tools (ADR-0142), each running the operation it names. A `variant` row is ' +
      'one value of a merged operation (`folder-change#create`), keyed `<operation>#<value>`; `routes` are the catalog ' +
      'operations it runs, one per shelf where it has one.',
    operations,
    appTools,
  }
  return `${JSON.stringify(fixture, null, 1)}\n`
}
