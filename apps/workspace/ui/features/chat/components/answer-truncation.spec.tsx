import { fireEvent, render, screen } from '@/test-utils'
import { chatCopy } from '@/i18n/namespaces/chat'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { AgentResponse } from './AgentResponse'

vi.mock('../store', () => import('@/test-utils/signed-out-chat'))

vi.mock('@/adapters/auth', () => import('@/test-utils/signed-out-chat'))
const listInvocableSkills = vi.fn()
vi.mock('@/adapters/api/skills-client', () => ({
  listInvocableSkills: (...args: unknown[]) => listInvocableSkills(...args),
}))

vi.mock('@/shared/components/MarkdownRenderer', () => ({
  MarkdownRenderer: ({ content }: { content: string }) => <span>{content}</span>,
}))

beforeEach(() => {
  listInvocableSkills.mockReset()
  listInvocableSkills.mockResolvedValue([
    { name: 'oib-brandschutz', description: 'Prüft Brandschutz nach OIB-RL 2.', origin: 'org' },
  ])
})

const copy = {
  truncated: chatCopy.messages.en.answerSources.researchTruncated,
  truncatedEmpty: chatCopy.messages.en.answerSources.researchTruncatedWithoutSources,
}

describe('an answer cut short', () => {
  test('a turn that found nothing gets the sentence that is true of it', async () => {
    render(
      <AgentResponse content="Dazu habe ich nichts gefunden." researchTruncated />
    )
    expect(screen.getByTestId('answer-details-attention')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('answer-details-trigger'))

    expect(screen.getByText(copy.truncatedEmpty)).toBeInTheDocument()
    expect(screen.queryByText(copy.truncated)).not.toBeInTheDocument()
  })
})
