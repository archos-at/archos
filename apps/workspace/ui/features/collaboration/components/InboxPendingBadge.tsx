'use client'

import type { JSX } from 'react'
import { useInboxBadge } from '../hooks/use-inbox'
import { InboxBadge } from './InboxBadge'

export function InboxPendingBadge(): JSX.Element {
  const { pending } = useInboxBadge(true)
  return <InboxBadge pending={pending} />
}
