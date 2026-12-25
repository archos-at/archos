'use client'

import { useCallback, useEffect, useState } from 'react'
import { inviteGuest, listGuestLinks, revokeGuestLink } from '@/lib/guest-review/client'
import type { GuestLinkView, InviteGuestRequest, InviteGuestResponse } from '@/lib/guest-review/wire'

/** The guest links of one sheet, for whoever may change its round: list, invite, withdraw. */
export function useGuestLinks(documentId: string, enabled: boolean) {
  const [links, setLinks] = useState<GuestLinkView[]>([])
  const [unread, setUnread] = useState(false)

  const reload = useCallback(async () => {
    try {
      setLinks(await listGuestLinks(documentId))
      setUnread(false)
    } catch (error) {
      setUnread(true)
      throw error
    }
  }, [documentId])

  useEffect(() => {
    if (!enabled) return
    void reload().catch(() => {})
  }, [enabled, reload])

  const invite = useCallback(
    async (input: InviteGuestRequest): Promise<InviteGuestResponse> => {
      const made = await inviteGuest(documentId, input)
      setLinks((current) => [made.link, ...current.filter((link) => link.id !== made.link.id)])
      return made
    },
    [documentId]
  )

  const revoke = useCallback(
    async (linkId: string) => {
      await revokeGuestLink(documentId, linkId)
      await reload()
    },
    [documentId, reload]
  )

  return { links, unread, invite, revoke, reload }
}

export type GuestLinks = ReturnType<typeof useGuestLinks>
