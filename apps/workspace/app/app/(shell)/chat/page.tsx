import { type ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { requireAuthorizedSession } from '@/lib/auth/require-auth'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { chatRouteFor, withCarriedParams, type ChatRouteSearch } from '@/lib/conversations/chat-route'

interface ChatRedirectPageProps {
  searchParams: Promise<ChatRouteSearch>
}

async function resolveChatTarget(conversationId: string): Promise<string | null> {
  try {
    return await runWithTenantSlot(async () => chatRouteFor(await requireAuthorizedSession(), conversationId))
  } catch {
    return null
  }
}

const ChatRedirectPage = async ({ searchParams }: ChatRedirectPageProps): Promise<ReactNode> => {
  const search = await searchParams
  const session = typeof search.session === 'string' ? search.session : null
  const target = session ? await resolveChatTarget(session) : null
  redirect(target ? withCarriedParams(target, search) : '/app')
}

export default ChatRedirectPage
