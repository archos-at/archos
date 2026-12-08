'use client'

import type { JSX } from 'react'
import { CopyableValue } from '@/components/ui/copyable-value'
import { EmailAddress } from '@/components/ui/email-address'
import { capturePosthog } from '@/lib/analytics/posthog'
import { cn } from '@/lib/utils'
import { type InboundMailAddressClient } from './lib/client'
import { useInboundMailAddress } from './hooks/use-inbound-mail-address'

export type { InboundMailAddressClient }

export type AddressSurface = 'dialog' | 'never_used' | 'overview' | 'settings' | 'setup' | 'start_hint'

export function useActiveInboundMailAddress(projectId: string, client?: InboundMailAddressClient): string | null {
  const { state } = useInboundMailAddress(projectId, true, client)
  if (state.kind !== 'ready' || state.address.state !== 'active') return null
  return state.address.address
}

export function AddressValue({ value, surface, className }: { value: string; surface: AddressSurface; className?: string }): JSX.Element {
  return (
    <CopyableValue
      value={value}
      className={cn('text-foreground mx-0 text-left font-mono text-[13px] leading-5 font-normal', className)}
      onCopied={() => capturePosthog('inbound_mail_address_copied', { surface })}
    >
      <EmailAddress address={value} />
    </CopyableValue>
  )
}
