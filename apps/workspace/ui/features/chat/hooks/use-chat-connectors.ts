'use client'

import { useCallback, useState } from 'react'
import { readConnectors } from '@/adapters/api/connector-chat-client'
import type { ConnectorList } from '@/lib/connectors/wire'
import { isConversationOnServer } from '../conversation-on-server'
import { readSavedChoices } from '../lib/connector-choices'

export type ChatConnectorsRead = { status: 'loading' } | { status: 'failed' } | ({ status: 'loaded' } & ConnectorList)

export function useChatConnectors(conversationId: string | null | undefined): {
  read: ChatConnectorsRead
  load: () => void
} {
  const [read, setRead] = useState<ChatConnectorsRead>({ status: 'loading' })
  const load = useCallback(() => {
    const stored = conversationId && isConversationOnServer(conversationId) ? conversationId : null
    setRead((now) => (now.status === 'loaded' ? now : { status: 'loading' }))
    Promise.all([readConnectors(), stored ? readSavedChoices(stored) : null]).then(
      ([list]) => setRead({ status: 'loaded', ...list }),
      () => setRead({ status: 'failed' })
    )
  }, [conversationId])
  return { read, load }
}
