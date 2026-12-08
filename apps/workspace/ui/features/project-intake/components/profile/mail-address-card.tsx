'use client'

import type { JSX } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { inboundMailCopy } from '@/i18n/namespaces/inbound-mail'
import { AddressValue, useActiveInboundMailAddress } from '@/features/inbound-mail/components/address-value'
import type { InboundMailAddressClient } from '@/features/inbound-mail/lib/client'

export function MailAddressCard({ projectId, client }: { projectId: string; client?: InboundMailAddressClient }): JSX.Element | null {
  const t = useTranslations(inboundMailCopy)
  const address = useActiveInboundMailAddress(projectId, client)
  if (!address) return null
  return (
    <section
      aria-label={t('address.label')}
      className="bg-card border-border flex min-w-0 flex-col gap-1.5 rounded-[12px] border px-4 py-4 md:px-[22px]"
      data-testid="profile-mail-address"
    >
      <SectionLabel as="p">{t('address.label')}</SectionLabel>
      <AddressValue value={address} surface="setup" className="max-w-full" />
      <p className="text-muted-foreground text-[13px]">{t('address.setupLead')}</p>
    </section>
  )
}
