/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import {
  applyPushPreferencesPatch,
  DEFAULT_PUSH_PREFERENCES,
  INBOX_RULES,
  inboxRuleOf,
  inboxRulePatch,
  isMutable,
  NOTHING_ARRIVES,
  PUSH_CATEGORIES,
  PUSH_CATEGORY_DEFAULTS,
  resolvePushPreferences,
} from './push-categories'
import { INBOX_TYPE_DEFINITIONS } from './registry'
import { arrivesInInbox, isPushStillDue, isPushWanted, pushCategoryOf, pushPolicyFor, PUSH_TTL_SECONDS } from './push-policy'

const unread = { readAt: null, archivedAt: null, resolvedAt: null, inertAt: null }

describe('the registry names a push policy for every type', () => {
  it('is on by default for what is addressed to the person and off for ambient activity', () => {
    for (const type of ['mention.requested', 'agent.asks_you', 'task_run.waiting', 'document.review_requested'] as const) {
      expect(isPushWanted(type, DEFAULT_PUSH_PREFERENCES)).toBe(true)
    }
    for (const type of ['conversation.activity', 'upload.completed', 'document.new_revision'] as const) {
      expect(isPushWanted(type, DEFAULT_PUSH_PREFERENCES)).toBe(false)
    }
  })

  it('wakes a device sooner for a request than for an FYI', () => {
    expect(pushPolicyFor('mention.requested')?.urgency).toBe('high')
    expect(pushPolicyFor('conversation.activity')?.urgency).toBe('low')
    expect(PUSH_TTL_SECONDS.high).toBeGreaterThan(PUSH_TTL_SECONDS.low)
  })
})

describe('a person’s choices override the default per category', () => {
  it('turning a category on or off decides every type in it', () => {
    const on = applyPushPreferencesPatch(DEFAULT_PUSH_PREFERENCES, { categories: { activity: true } })
    expect(isPushWanted('conversation.activity', on)).toBe(true)
    const off = applyPushPreferencesPatch(DEFAULT_PUSH_PREFERENCES, { categories: { requests: false } })
    expect(isPushWanted('mention.requested', off)).toBe(false)
    expect(isPushWanted('agent.intake_ready', off)).toBe(false)
    expect(isPushWanted('mention.answered', off)).toBe(true)
  })

  it('news on a mark the person wrote is an answer to them, pushed with results; on anyone else’s it is activity', () => {
    expect(pushCategoryOf('annotation.activity', { yours: true })).toBe('results')
    expect(pushCategoryOf('annotation.activity', {})).toBe('activity')
    expect(pushCategoryOf('annotation.activity', { yours: 'true' })).toBe('activity')
    expect(isPushWanted('annotation.activity', DEFAULT_PUSH_PREFERENCES, { yours: true })).toBe(true)
    expect(isPushWanted('annotation.activity', DEFAULT_PUSH_PREFERENCES, { variant: 'reply' })).toBe(false)
    expect(pushCategoryOf('conversation.activity', { yours: true })).toBe('activity')
  })

  it('a mention on a mark reaches the device as the chat’s mention does, by default, and goes with requests', () => {
    expect(pushCategoryOf('annotation.mentioned', {})).toBe('requests')
    expect(isPushWanted('annotation.mentioned', DEFAULT_PUSH_PREFERENCES)).toBe(true)
    const off = applyPushPreferencesPatch(DEFAULT_PUSH_PREFERENCES, { categories: { requests: false } })
    expect(isPushWanted('annotation.mentioned', off)).toBe(false)
  })

  it('reads a damaged stored bag as the defaults, never as an opt-in', () => {
    expect(resolvePushPreferences(undefined)).toEqual(DEFAULT_PUSH_PREFERENCES)
    expect(resolvePushPreferences('yes')).toEqual(DEFAULT_PUSH_PREFERENCES)
    const damaged = resolvePushPreferences({ showContent: 'no', categories: { activity: 'true', requests: false, nope: true } })
    expect(damaged.showContent).toBe(true)
    expect(damaged.categories).toEqual({ ...PUSH_CATEGORY_DEFAULTS, requests: false })
  })
})

describe('an item stops being news when the person dealt with it', () => {
  it('is due while unread', () => {
    expect(isPushStillDue({ ...unread, type: 'mention.requested' })).toBe(true)
  })

  it.each(['readAt', 'archivedAt', 'resolvedAt', 'inertAt'] as const)('is not due once %s is set', (field) => {
    expect(isPushStillDue({ ...unread, type: 'mention.requested', [field]: new Date() })).toBe(false)
  })
})

describe('the rule for one kind', () => {
  it('reads back as it was set, and touches no other kind', () => {
    for (const category of PUSH_CATEGORIES) {
      for (const rule of INBOX_RULES.filter((one) => one !== 'off' || isMutable(category))) {
        const next = applyPushPreferencesPatch(DEFAULT_PUSH_PREFERENCES, inboxRulePatch(category, rule))
        expect(inboxRuleOf(next, category), `${category} ${rule}`).toBe(rule)
        for (const other of PUSH_CATEGORIES.filter((one) => one !== category)) expect(inboxRuleOf(next, other)).toBe(inboxRuleOf(DEFAULT_PUSH_PREFERENCES, other))
      }
    }
  })

  it('never keeps out what asks for something', () => {
    for (const [type, definition] of Object.entries(INBOX_TYPE_DEFINITIONS)) {
      if (definition.actionable) expect(arrivesInInbox(type, NOTHING_ARRIVES), type).toBe(true)
    }
    expect(arrivesInInbox('conversation.activity', NOTHING_ARRIVES)).toBe(false)
    expect(arrivesInInbox('conversation.activity', DEFAULT_PUSH_PREFERENCES)).toBe(true)
  })
})
