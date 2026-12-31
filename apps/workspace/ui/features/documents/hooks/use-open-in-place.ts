'use client'

import type { MouseEvent } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { fetchDocumentRow } from '@/lib/documents/level-client'
import { openServerFile } from '@/shared/navigation/server-file-link'
import { isPlainClick } from '@/shared/utils/plain-click'
import { addressOfRow } from '../lib/document-address'
import { openInPlace, storedDocumentIn } from '../open-linked'

function useFollowing(onGone: () => void): { inChat: boolean; follow: (href: string) => Promise<void> } {
  const router = useRouter()
  const inChat = Boolean(usePathname()?.includes('/chat'))
  const follow = async (href: string): Promise<void> => {
    const opened = inChat ? await openInPlace(href) : 'elsewhere'
    if (opened === 'elsewhere') router.push(href)
    if (opened === 'gone') onGone()
  }
  return { inChat, follow }
}

export function useOpenInPlace(onGone: () => void): (event: MouseEvent<HTMLAnchorElement>, href: string) => void {
  const { inChat, follow } = useFollowing(onGone)
  return useStableCallback((event, href) => {
    if (!inChat || !isPlainClick(event)) return
    if (openServerFile(href)) return event.preventDefault()
    if (!storedDocumentIn(href)) return
    event.preventDefault()
    void follow(href)
  })
}

export function useOpenDocument({ onGone, onUnread }: { onGone: () => void; onUnread: () => void }): (documentId: string) => void {
  const { follow } = useFollowing(onGone)
  return useStableCallback((documentId) => {
    void fetchDocumentRow(documentId).then((row) => (row ? follow(addressOfRow(row)) : onGone()), onUnread)
  })
}
