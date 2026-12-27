'use client'

import { useCallback, type FC } from 'react'
import { RotateCcw } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { ChatEffort } from '@/lib/reasoning-settings/catalog'
import { useIsCurrentSessionBusy } from '../hooks/use-current-session-busy'
import { useChatStore } from '../store'
import { effectiveEffort, useEffortStore } from '../stores/effort-store'

export function thoroughEffortFor(original: ChatEffort): ChatEffort | null {
  if (original === 'xhigh') return null
  return original === 'high' ? 'xhigh' : 'high'
}

export interface RetryThoroughButtonProps {
  messageId: string
  conversationId?: string | null
  downVoted: boolean
}

export const RetryThoroughButton: FC<RetryThoroughButtonProps> = ({ messageId, conversationId, downVoted }) => {
  const t = useTranslations(chatCopy)
  const send = useChatStore((s) => s.chatSendFn)
  const asked = useChatStore((s) => {
    const messages = s.currentConversation?.messages ?? []
    const at = messages.findIndex((m) => m.id === messageId)
    if (at < 0) return null
    return messages.slice(0, at).findLast((m) => m.messageType === 'user' || m.role === 'user') ?? null
  })
  const question = asked?.content?.trim() || null
  const answerExcerpt = asked?.answerExcerpt
  const ranAt = useChatStore(
    (s) => s.currentConversation?.messages.find((m) => m.id === messageId)?.reasoningEffort
  )
  const dial = useEffortStore((s) => effectiveEffort(s, conversationId))
  const original = ranAt ?? dial
  const busy = useIsCurrentSessionBusy()

  const target = thoroughEffortFor(original)
  const visible = downVoted && !!send && !!question && !!target

  const handleClick = useCallback(() => {
    if (busy || !send || !question || !target) return
    capturePosthog('answer_retry_thorough', { message_id: messageId, original_effort: original })
    send(question, answerExcerpt ? { reasoningEffort: target, answerExcerpt } : { reasoningEffort: target })
  }, [busy, send, question, answerExcerpt, target, messageId, original])

  return (
    <Arrival className="shrink-0">
      {visible && (
        <div className="-mr-1.5 flex justify-end pt-1.5 pointer-coarse:mr-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleClick}
            aria-disabled={busy || undefined}
            aria-label={t('retryThorough.aria')}
            className="text-muted-foreground hover:text-foreground h-6 gap-1 px-1.5 text-xs font-normal aria-disabled:pointer-events-none aria-disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:px-3"
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            {t('retryThorough.action')}
          </Button>
        </div>
      )}
    </Arrival>
  )
}
