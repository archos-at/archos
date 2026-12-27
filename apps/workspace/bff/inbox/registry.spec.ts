/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { INBOX_ITEM_TYPES } from '@/lib/db/schema/inbox'
import {
  INBOX_TYPE_DEFINITIONS,
  inboxGroupKey,
  inboxIsReachable,
  inboxItemIsActionable,
  MARK_ANCHORED_INBOX_TYPES,
  PROPOSAL_ANCHORED_INBOX_TYPES,
  platformInboxTypes,
  visibleInboxTypes,
} from './registry'

describe('inboxGroupKey', () => {
  it('collapses a `collapse` type onto one key per resource, anchor or not', () => {
    const withoutAnchor = inboxGroupKey('conversation.activity', 'conversation', 'conv_1')
    const withAnchor = inboxGroupKey('conversation.activity', 'conversation', 'conv_1', 'msg_9')

    expect(withAnchor).toBe(withoutAnchor)
    expect(withoutAnchor).toBe('conversation.activity:conversation:conv_1')
  })

  it('keys a `per-anchor` type per anchor, so each mention is its own row', () => {
    const first = inboxGroupKey('mention.requested', 'conversation', 'conv_1', 'msg_1')
    const second = inboxGroupKey('mention.requested', 'conversation', 'conv_1', 'msg_2')

    expect(first).not.toBe(second)
    expect(first).toBe('mention.requested:conversation:conv_1:msg_1')
  })

  it('throws for a `per-anchor` type with no anchor instead of silently collapsing', () => {
    expect(() => inboxGroupKey('mention.requested', 'conversation', 'conv_1')).toThrow(/groups per anchor/)
    expect(() => inboxGroupKey('mention.requested', 'conversation', 'conv_1', null)).toThrow(
      /groups per anchor/,
    )
  })

  it('separates resources and types that share an id', () => {
    expect(inboxGroupKey('mention.answered', 'conversation', 'conv_1', 'msg_1')).not.toBe(
      inboxGroupKey('mention.requested', 'conversation', 'conv_1', 'msg_1'),
    )
  })
})

describe('the registry itself', () => {
  it('marks mention requests actionable and everything else informational', () => {
    expect(inboxItemIsActionable('mention.requested')).toBe(true)
    expect(inboxItemIsActionable('mention.answered')).toBe(false)
    expect(inboxItemIsActionable('conversation.shared_with_you')).toBe(false)
    expect(inboxItemIsActionable('conversation.activity')).toBe(false)
  })
})

describe('visibleInboxTypes — the gate is registry-driven, not a hardcoded list', () => {
  it('shows every tenant type when collaboration is on — never a platform one', () => {
    const tenantTypes = INBOX_ITEM_TYPES.filter(
      (type) => INBOX_TYPE_DEFINITIONS[type].gate !== 'platform',
    )
    expect(visibleInboxTypes(true, true)).toEqual(tenantTypes)
  })

  it('shows exactly the types the REGISTRY marks operational when collaboration is off', () => {
    const expected = INBOX_ITEM_TYPES.filter(
      (type) => INBOX_TYPE_DEFINITIONS[type].gate === 'operational',
    )

    expect(visibleInboxTypes(false, false)).toEqual(expected)
    expect(expected.length).toBeGreaterThan(0)
  })

  it('shows what asks about a decision only to an office that keeps a decision log', () => {
    const kept = visibleInboxTypes(true, true).filter((type) => !visibleInboxTypes(true, false).includes(type))
    expect(kept).toEqual(['decision.confirm_requested', 'decision.answered'])
  })
})

describe('platformInboxTypes — the platform lane is disjoint from every tenant lane', () => {
  it('is exactly the types the registry gates on the platform', () => {
    expect(platformInboxTypes()).toEqual(
      INBOX_ITEM_TYPES.filter((type) => INBOX_TYPE_DEFINITIONS[type].gate === 'platform'),
    )
    expect(platformInboxTypes()).toContain('feedback.submitted')
  })

  it('shares no type with a tenant lane, collaboration on or off', () => {
    for (const collaboration of [true, false]) {
      const tenant = new Set(visibleInboxTypes(collaboration, true))
      for (const type of platformInboxTypes()) {
        expect(tenant.has(type), `${type} leaked into a tenant lane`).toBe(false)
      }
    }
  })
})

describe('inboxIsReachable', () => {
  it('is true without collaboration, because an operational type is registered', () => {
    expect(inboxIsReachable(false)).toBe(true)
    expect(inboxIsReachable(true)).toBe(true)
  })
})

describe('the agent types', () => {
  const asks = ['agent.asks_you', 'agent.proposal_waiting'] as const
  const reports = ['agent.work_done', 'agent.work_failed'] as const

  it('count in the badge only while a person has something to decide', () => {
    for (const type of asks) expect(inboxItemIsActionable(type), type).toBe(true)
    for (const type of reports) expect(inboxItemIsActionable(type), type).toBe(false)
  })

  it('are one row per mark or proposal, never collapsed', () => {
    for (const type of [...asks, ...reports]) {
      expect(INBOX_TYPE_DEFINITIONS[type].grouping, type).toBe('per-anchor')
      expect(() => inboxGroupKey(type, 'document', 'doc_1'), type).toThrow(/groups per anchor/)
    }
    expect(inboxGroupKey('agent.asks_you', 'document', 'doc_1', 'ann_1')).not.toBe(
      inboxGroupKey('agent.asks_you', 'document', 'doc_1', 'ann_2'),
    )
  })

  it('stay visible to an office without collaboration: marks are not a chat feature', () => {
    for (const type of [...asks, ...reports]) {
      expect(visibleInboxTypes(false, false), type).toContain(type)
    }
  })

  it('name the types whose anchor is a mark or a proposal, and only those', () => {
    expect([...MARK_ANCHORED_INBOX_TYPES].sort()).toEqual([
      'agent.asks_you',
      'agent.revision_checked',
      'agent.work_done',
      'agent.work_failed',
      'annotation.activity',
      'annotation.assigned_to_you',
      'annotation.looks_done',
      'annotation.mentioned',
    ])
    expect(PROPOSAL_ANCHORED_INBOX_TYPES).toEqual(['agent.proposal_waiting', 'office_shelf.norm_suggested'])
  })
})

describe('the Anmerkung types', () => {
  it('ask the Zuständige: actionable, one row per mark, pushed as a request', () => {
    const assigned = INBOX_TYPE_DEFINITIONS['annotation.assigned_to_you']
    expect(assigned).toMatchObject({
      actionable: true,
      grouping: 'per-anchor',
      gate: 'operational',
      push: { category: 'requests', urgency: 'normal' },
    })
  })

  it('tell the thread: informational, one counted row per mark, pushed only as activity', () => {
    const activity = INBOX_TYPE_DEFINITIONS['annotation.activity']
    expect(activity).toMatchObject({
      actionable: false,
      grouping: 'per-anchor',
      gate: 'operational',
      push: { category: 'activity' },
    })
    expect(inboxGroupKey('annotation.activity', 'document', 'doc_1', 'ann_1')).toBe(
      'annotation.activity:document:doc_1:ann_1',
    )
  })

  it('ask whom a colleague mentioned as the chat’s mention does: actionable, one row per mark, pushed as a request', () => {
    expect(INBOX_TYPE_DEFINITIONS['annotation.mentioned']).toMatchObject({
      actionable: true,
      grouping: 'per-anchor',
      gate: 'operational',
      push: INBOX_TYPE_DEFINITIONS['mention.requested'].push,
    })
    expect(inboxGroupKey('annotation.mentioned', 'document', 'doc_1', 'ann_1')).toBe(
      'annotation.mentioned:document:doc_1:ann_1',
    )
  })

  it('ask whom a page names as they ask whom a mark names', () => {
    expect(INBOX_TYPE_DEFINITIONS['document.mentioned']).toEqual(INBOX_TYPE_DEFINITIONS['annotation.mentioned'])
    expect(MARK_ANCHORED_INBOX_TYPES).not.toContain('document.mentioned')
  })
})
