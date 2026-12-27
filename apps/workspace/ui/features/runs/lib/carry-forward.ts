import type { ChatMessage } from '@/features/chat/types'
import type { Findings } from '@/lib/conversations/message-findings'

export function previousRunFindings(
  messages: readonly ChatMessage[],
  messageId: string
): Findings | undefined {
  const index = messages.findIndex((message) => message.id === messageId)
  for (let i = (index === -1 ? messages.length : index) - 1; i >= 0; i--) {
    const candidate = messages[i]
    if (candidate?.runLedger && candidate.findings) return candidate.findings
  }
  return undefined
}
