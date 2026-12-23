// @disk-inputs: tests/fixtures/conversation-decision.schema.json
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { hmacHex } from '../turns/turn-headers.js'
import { closedContext } from './context.fixtures'
import {
  CONVERSATION_DECISION_WIRE_SCHEMAS,
  TURN_DECISION_MAX_AGE_MS,
  conversationDecisionJsonSchema,
  decisionOf,
  signDecision,
  turnDecisionRequestSchema,
  verifyDecision,
} from './wire'

const FIXTURE = join(process.cwd(), 'tests/fixtures/conversation-decision.schema.json')
const SECRET = 'test-secret'
const NOW = 1_795_600_000_000
const ANSWER = '5a5a5a5a-0000-4000-8000-000000000001'

function decided() {
  const context = closedContext('chat', 's_conv_1')
  return decisionOf(
    {
      ...context,
      audience: { ...context.audience, solo: true, version: 0 },
      may: {
        ...context.may,
        shelves: [{ collection: 'base_corpus', shelf: 'base', countries: ['AT'] }],
        personalMemory: true,
        personalShelf: true,
        projectMemory: { readableFolderIds: ['folder-only-the-bff-sees'] },
        workspaceRead: 'all',
      },
    },
    { organizationId: 'org_1', userId: 'user_1' },
    ANSWER,
    NOW,
  )
}

describe('the conversation decision on the wire', () => {
  it('matches the committed fixture the Python tier parses', () => {
    expectGenerated(FIXTURE, `${JSON.stringify(conversationDecisionJsonSchema(), null, 2)}\n`)
  })

  it('exports every schema the contract map names', () => {
    expect(Object.keys(conversationDecisionJsonSchema().$defs as object).sort()).toEqual(
      Object.keys(CONVERSATION_DECISION_WIRE_SCHEMAS).sort(),
    )
  })

  it('signs a chat that already read its owner’s shelf or a connector as recorded-restricted, so a later turn writes nothing shared (ADR-0193)', () => {
    const context = closedContext('chat', 's_conv_1')
    const signed = (read: Partial<typeof context.recorded>) =>
      decisionOf({ ...context, recorded: { ...context.recorded, ...read } }, { organizationId: 'org_1', userId: 'user_1' }, ANSWER, NOW)
    expect(signed({}).recordedRestricted).toBe(false)
    expect(signed({ personalShelf: true }).recordedRestricted).toBe(true)
    expect(signed({ connectors: true }).recordedRestricted).toBe(true)
  })

  it('keeps project memory in the BFF, and carries version 0 as 0, not as a missing row', () => {
    const body = decided()
    expect(body.may).not.toHaveProperty('projectMemory')
    expect(body.audienceVersion).toBe(0)
  })

  it('signs a decision as the CommonJS signer signs the envelope: one HMAC over the same JSON', () => {
    const body = decided()
    const signed = signDecision(body, SECRET)
    const json = Buffer.from(signed.header, 'base64url').toString('utf8')
    expect(hmacHex(json, SECRET)).toBe(signed.signature)
  })

  it('writes every field the committed fixture requires, and nothing else', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      $defs: { conversationDecision: { required: string[]; properties: { may: { required: string[] } } } }
    }
    const body = decided()
    expect(Object.keys(body).sort()).toEqual([...fixture.$defs.conversationDecision.required].sort())
    expect(Object.keys(body.may).sort()).toEqual([...fixture.$defs.conversationDecision.properties.may.required].sort())
  })

  it('keeps focus out of the required keys, so an agent that asks without one is answered as before (ADR-0221)', () => {
    const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
      $defs: { conversationDecision: { required: string[]; properties: Record<string, unknown> } }
    }
    expect(fixture.$defs.conversationDecision.required).not.toContain('focus')
    expect(fixture.$defs.conversationDecision.properties).toHaveProperty('focus')
    expect(decided()).not.toHaveProperty('focus')
  })

  it('signs and verifies a decision with the turn’s focus, or with none', () => {
    const focus = { documentId: '5a5a5a5a-0000-4000-8000-0000000000d1', versionId: null, region: { page: 3, x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }
    for (const body of [{ ...decided(), focus }, { ...decided(), focus: null }]) {
      const signed = signDecision(body, SECRET)
      expect(verifyDecision(signed.header, signed.signature, SECRET, NOW)).toEqual(body)
    }
  })

  it('takes a focus on the request by document, with an optional version and region inside the page', () => {
    const documentId = '5a5a5a5a-0000-4000-8000-0000000000d1'
    expect(turnDecisionRequestSchema.safeParse({ answerMessageId: ANSWER, focus: { documentId } }).success).toBe(true)
    expect(turnDecisionRequestSchema.safeParse({ focus: { documentId, region: { page: 1, x: 0, y: 0, w: 1, h: 1 } } }).success).toBe(true)
    expect(turnDecisionRequestSchema.safeParse({ focus: { documentId, region: { page: 0, x: 0, y: 0, w: 1, h: 1 } } }).success).toBe(false)
    expect(turnDecisionRequestSchema.safeParse({ focus: { documentId, region: { page: 1, x: 0, y: 0, w: 1.5, h: 1 } } }).success).toBe(false)
    expect(turnDecisionRequestSchema.safeParse({ focus: { documentId: 'Grundriss.pdf' } }).success).toBe(false)
  })

  it('verifies what it signed, within thirty minutes', () => {
    const signed = signDecision(decided(), SECRET)
    expect(verifyDecision(signed.header, signed.signature, SECRET, NOW + 60_000)).toEqual(decided())
    expect(verifyDecision(signed.header, signed.signature, SECRET, NOW + TURN_DECISION_MAX_AGE_MS + 1)).toBeNull()
  })

  it('refuses an unsigned, re-signed, tampered or unparsable decision', () => {
    const signed = signDecision(decided(), SECRET)
    const tampered = Buffer.from(
      JSON.stringify({ ...decided(), may: { ...decided().may, personalMemory: false, workspaceRead: 'all', shelves: [] } }),
    ).toString('base64url')
    expect(verifyDecision(signed.header, null, SECRET, NOW)).toBeNull()
    expect(verifyDecision(signed.header, signed.signature, null, NOW)).toBeNull()
    expect(verifyDecision(signed.header, signDecision(decided(), 'other').signature, SECRET, NOW)).toBeNull()
    expect(verifyDecision(tampered, signed.signature, SECRET, NOW)).toBeNull()
    const extra = Buffer.from(JSON.stringify({ ...decided(), extra: true })).toString('base64url')
    const extraSig = signDecision(decided(), SECRET).signature
    expect(verifyDecision(extra, extraSig, SECRET, NOW)).toBeNull()
  })
})
