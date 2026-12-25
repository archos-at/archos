'use client'

import type { JSX } from 'react'
import { useInboxBadge } from '../hooks/use-inbox'
import { InboxBadge } from './InboxBadge'
import { InboxNewsDot } from './InboxNewsDot'

export function InboxPendingBadge(): JSX.Element {
  const { pending, unread } = useInboxBadge(true)
  return (
    <span className="inline-flex items-center gap-1.5">
      <InboxNewsDot unread={unread} className="size-2 ring-0" />
      <InboxBadge pending={pending} />
    </span>
  )
}
