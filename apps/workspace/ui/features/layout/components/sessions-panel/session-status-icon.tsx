import type { FC } from 'react'
import { FileCheck2, MessageSquare } from 'lucide-react'
import { ChatStateMark } from '@/components/ui/chat-state-mark'
import { cn } from '@/lib/utils'
import { isYourTurn } from '@/lib/turns/conversation-activity'
import type { Session } from '../../types'

/** The state in the row's disc, in the rail's own marks; what the chat is where it has none. */
export const SessionStatusIcon: FC<{ session: Session }> = ({ session }) => {
  const base = 'text-muted-foreground size-4 shrink-0'
  if (isYourTurn(session.activity)) return <ChatStateMark state={session.activity} className="size-2" />
  if (session.activity === 'working') return <ChatStateMark state="working" className="size-4" />
  if (session.hasCompletedReport) return <FileCheck2 className={cn(base, 'text-success')} aria-hidden="true" />
  return <MessageSquare className={base} aria-hidden="true" />
}
