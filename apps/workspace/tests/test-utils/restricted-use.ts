import { vi } from 'vitest'
import type * as RestrictedUse from '@/lib/conversations/restricted-use'

type RestrictedUseModule = typeof RestrictedUse

/** `@/lib/conversations/restricted-use` for a spec about something else: every participant may read, nothing is locked. */
export function openRestrictedUse(actual: RestrictedUseModule): RestrictedUseModule {
  return {
    ...actual,
    peopleWhoMayRead: vi.fn(async (_organizationId: string, _conversationId: string, userIds: readonly string[]) => new Set(userIds)),
    lockedConversationIds: vi.fn(async () => new Set<string>()),
  }
}
