/**
 * @vitest-environment node
 *
 * The agent's labelled gestures from a chat that read its owner's shelf
 * (ADR-0193, rule 4): the BFF refuses them itself, not only the agent. Its marks,
 * changes and replies go through the document's operations, behind write-gate.ts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

vi.mock('@/lib/conversations/restricted-egress', () => ({
  AGENT_REFUSAL_LOCALE: 'de',
  requireNoPersonalShelfEgress: vi.fn(async () => undefined),
}))

import { ConversationConfinedError } from '@/lib/api/errors'
import { requireNoPersonalShelfEgress } from '@/lib/conversations/restricted-egress'
import { runAgentAnnotationRequest, type AgentDocument } from './agent'

const session = { organizationId: 'org_1', userId: 'user_owner', email: 'o@example.test' } as AuthorizedSession
const agent = { organizationId: 'org_1', conversationId: 's_conv_1', onBehalfOf: 'user_owner' }
const office: AgentDocument = { id: 'd-office', name: 'Plan.pdf', projectId: null, personal: false }
const own: AgentDocument = { id: 'd-own', name: 'Notiz.pdf', projectId: null, personal: true }
const labelled = { op: 'point', page: 1, x: 0.1, y: 0.1, label: 'aus meiner Notiz' } as never

beforeEach(() => vi.clearAllMocks())

describe('a gesture from a chat that read Meine Ablage', () => {
  it('is refused on a document others read, before anything is shown', async () => {
    const refused = new ConversationConfinedError('personalShelf', 'nein')
    vi.mocked(requireNoPersonalShelfEgress).mockRejectedValueOnce(refused)

    await expect(runAgentAnnotationRequest(session, office, labelled, agent)).rejects.toBe(refused)
    expect(requireNoPersonalShelfEgress).toHaveBeenCalledWith({ conversationId: 's_conv_1', locale: 'de' }, 'org_1')
  })

  it('refuses a labelled point or highlight, whose label every reader of the document sees', async () => {
    const refused = new ConversationConfinedError('personalShelf', 'nein')
    vi.mocked(requireNoPersonalShelfEgress).mockRejectedValue(refused)

    for (const op of ['point', 'highlight'] as const) {
      const request = { op, page: 1, x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: 'aus meiner Notiz' } as never
      await expect(runAgentAnnotationRequest(session, office, request, agent)).rejects.toBe(refused)
    }
    vi.mocked(requireNoPersonalShelfEgress).mockReset()
  })

  it('is not asked on the owner’s own document, nor for an unlabelled pointer', async () => {
    vi.mocked(requireNoPersonalShelfEgress).mockRejectedValue(new ConversationConfinedError('personalShelf', 'nein'))

    await runAgentAnnotationRequest(session, office, { op: 'point', page: 1, x: 0, y: 0 } as never, agent).catch(() => undefined)
    expect(requireNoPersonalShelfEgress).not.toHaveBeenCalled()
    await runAgentAnnotationRequest(session, own, labelled, agent).catch((error: unknown) => {
      expect(error).not.toBeInstanceOf(ConversationConfinedError)
    })
    expect(requireNoPersonalShelfEgress).not.toHaveBeenCalled()
  })
})
