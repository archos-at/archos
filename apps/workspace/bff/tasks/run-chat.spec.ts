/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/conversations/repository', () => ({
  insertConversation: vi.fn(),
  insertMessages: vi.fn(),
  deleteConversationInOrg: vi.fn(),
  findMessageInConversation: vi.fn(),
}))

import { deleteConversationInOrg, findMessageInConversation } from '@/lib/conversations/repository'
import { buildConversationRunBlock, discardRunChat } from './run-chat'
import { RUN_REPORT_MAX_CHARS } from './task-wire'
import { runAssignmentMessageId, runChatId, runMessageId } from './task-thread'

const RUN = '0e1b2c3d-1111-4111-8111-111111111111'

function stored(contents: Record<string, string>) {
  vi.mocked(findMessageInConversation).mockImplementation(
    async (_conversation, id) => (id in contents ? { id, content: contents[id] } : null) as never,
  )
}

beforeEach(() => vi.clearAllMocks())

describe('buildConversationRunBlock', () => {
  it('states what the run was asked and what it answered', async () => {
    stored({ [runAssignmentMessageId(RUN)]: 'Was ist neu?', [runMessageId(RUN)]: 'Drei Pläne.' })
    expect(await buildConversationRunBlock(runChatId(RUN))).toBe(
      'CONVERSATION_RUN v1\nassignment:\nWas ist neu?\n\nresult:\nDrei Pläne.',
    )
  })

  it('says so while the run has no result, and bounds a long one', async () => {
    stored({ [runMessageId(RUN)]: '' })
    expect(await buildConversationRunBlock(runChatId(RUN))).toContain('result:\n(no result so far)')
    stored({ [runMessageId(RUN)]: 'x'.repeat(RUN_REPORT_MAX_CHARS * 2) })
    expect((await buildConversationRunBlock(runChatId(RUN)))?.match(/x+/)?.[0]).toHaveLength(RUN_REPORT_MAX_CHARS)
  })

  it('is nothing in a chat no run opened', async () => {
    stored({})
    expect(await buildConversationRunBlock('s_text-conversation')).toBeNull()
    expect(findMessageInConversation).not.toHaveBeenCalled()
    expect(await buildConversationRunBlock(runChatId(RUN))).toBeNull()
  })
})

it('a chat that cannot be removed does not fail the record of the run', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.mocked(deleteConversationInOrg).mockRejectedValue(new Error('db gone'))
  await expect(discardRunChat(RUN, 'org_1')).resolves.toBeUndefined()
})
