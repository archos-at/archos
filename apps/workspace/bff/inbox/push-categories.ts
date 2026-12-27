import { z } from 'zod'

export const PUSH_CATEGORIES = ['requests', 'results', 'access', 'activity', 'office'] as const
export type PushCategory = (typeof PUSH_CATEGORIES)[number]

export const PUSH_CATEGORY_DEFAULTS: Readonly<Record<PushCategory, boolean>> = {
  requests: true,
  results: true,
  access: true,
  activity: false,
  office: true,
}

export type PushUrgency = 'high' | 'normal' | 'low'

/** Kinds a person may keep out of the inbox. What asks them for something always arrives, so `requests` is not one. */
export const MUTABLE_CATEGORIES = ['results', 'access', 'activity', 'office'] as const satisfies readonly PushCategory[]
export type MutableCategory = (typeof MUTABLE_CATEGORIES)[number]

export const isMutable = (category: PushCategory): category is MutableCategory => (MUTABLE_CATEGORIES as readonly string[]).includes(category)

export interface PushPreferences {
  /** False: what arrives of this kind goes straight to what is done, read and without a push. */
  inbox: Record<MutableCategory, boolean>
  showContent: boolean
  categories: Record<PushCategory, boolean>
}

const EVERYTHING_ARRIVES: Readonly<Record<MutableCategory, boolean>> = { results: true, access: true, activity: true, office: true }

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  inbox: { ...EVERYTHING_ARRIVES },
  showContent: true,
  categories: { ...PUSH_CATEGORY_DEFAULTS },
}

export const pushPreferencesPatchSchema = z
  .object({
    showContent: z.boolean().optional(),
    categories: z
      .object({
        requests: z.boolean().optional(),
        results: z.boolean().optional(),
        access: z.boolean().optional(),
        activity: z.boolean().optional(),
        office: z.boolean().optional(),
      })
      .strict()
      .optional(),
    inbox: z
      .object({
        results: z.boolean().optional(),
        access: z.boolean().optional(),
        activity: z.boolean().optional(),
        office: z.boolean().optional(),
      })
      .strict()
      .optional()
      .describe('Which kinds arrive in the inbox. False sends a kind straight to done; what asks the person for something always arrives.'),
  })
  .strict()

/** What happens to one kind: kept out, shown in the inbox, or shown there and pushed to the person's devices. */
export const INBOX_RULES = ['off', 'inbox', 'push'] as const
export type InboxRule = (typeof INBOX_RULES)[number]

export function inboxRuleOf(preferences: PushPreferences, category: PushCategory): InboxRule {
  if (isMutable(category) && !preferences.inbox[category]) return 'off'
  return preferences.categories[category] ? 'push' : 'inbox'
}

export function inboxRulePatch(category: PushCategory, rule: InboxRule): PushPreferencesPatch {
  const arrives = isMutable(category) ? { inbox: { [category]: rule !== 'off' } } : {}
  return rule === 'off' ? arrives : { ...arrives, categories: { [category]: rule === 'push' } }
}

export const INBOX_RULES_KEY = 'pushNotifications'

export const NOTHING_ARRIVES: PushPreferences = {
  ...DEFAULT_PUSH_PREFERENCES,
  inbox: { results: false, access: false, activity: false, office: false },
}

export type PushPreferencesPatch = z.infer<typeof pushPreferencesPatchSchema>

function switchedOver<K extends string>(keys: readonly K[], current: Readonly<Record<K, boolean>>, changes: unknown): Record<K, boolean> {
  const given = typeof changes === 'object' && changes !== null ? (changes as Record<string, unknown>) : {}
  const next: Record<K, boolean> = { ...current }
  for (const key of keys) {
    const value = given[key]
    if (typeof value === 'boolean') next[key] = value
  }
  return next
}

export function resolvePushPreferences(raw: unknown): PushPreferences {
  const bag = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  return {
    inbox: switchedOver(MUTABLE_CATEGORIES, EVERYTHING_ARRIVES, bag.inbox),
    showContent: typeof bag.showContent === 'boolean' ? bag.showContent : true,
    categories: switchedOver(PUSH_CATEGORIES, PUSH_CATEGORY_DEFAULTS, bag.categories),
  }
}

export function applyPushPreferencesPatch(current: PushPreferences, patch: PushPreferencesPatch): PushPreferences {
  return {
    inbox: switchedOver(MUTABLE_CATEGORIES, current.inbox, patch.inbox),
    showContent: patch.showContent ?? current.showContent,
    categories: switchedOver(PUSH_CATEGORIES, current.categories, patch.categories),
  }
}
