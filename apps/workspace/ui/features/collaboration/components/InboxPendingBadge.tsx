'use client'

import type { JSX } from 'react'
import { useInboxBadge } from '../hooks/use-inbox'
import { InboxBadge } from './InboxBadge'
import { InboxNewsDot } from './InboxNewsDot'

/** `corner`: on a folded rail's tile there is room for one mark, and who waits outranks what is new. */
export function InboxPendingBadge({ corner = false }: { corner?: boolean }): JSX.Element {
  const { pending, unread } = useInboxBadge(true)
  return (
    <span className="inline-flex items-center gap-1.5">
      <InboxNewsDot unread={corner && pending > 0 ? 0 : unread} className="size-2 ring-0" />
      <InboxBadge pending={pending} />
    </span>
  )
}
