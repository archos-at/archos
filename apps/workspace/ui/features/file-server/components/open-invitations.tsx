'use client'

import { useId, useState, type JSX } from 'react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { withdrawInvitation } from '@/adapters/api/file-server-client'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { OpenInvitation } from '@/lib/file-server/wire'
import { formatAbsoluteTime } from '@/lib/format'

/** The links that still connect a server, whoever made them. */
export function OpenInvitations({ open, onChanged }: { open: readonly OpenInvitation[]; onChanged: () => unknown }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const title = useId()
  if (open.length === 0) return null
  return (
    <section aria-labelledby={title} className="flex flex-col gap-1 text-sm" data-testid="file-server-invitations">
      <h2 id={title} className="font-medium">
        {t('invitations.title')}
      </h2>
      <ul>
        {open.map((one) => (
          <Row key={one.id} invitation={one} onChanged={onChanged} />
        ))}
      </ul>
    </section>
  )
}

function Row({ invitation: { id, madeBy, expiresAt }, onChanged }: { invitation: OpenInvitation; onChanged: () => unknown }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [ending, setEnding] = useState(false)
  const until = formatAbsoluteTime(expiresAt, locale)
  const link = madeBy ? t('invitations.madeBy', { name: madeBy, until }) : t('invitations.valid', { until })
  const withdraw = async (): Promise<void> => {
    setEnding(true)
    try {
      await withdrawInvitation(id)
      toast.success(t('invitations.withdrawn'))
    } catch (error) {
      const gone = error instanceof ApiRequestError && error.status === 404
      toast.error(t(gone ? 'invitations.gone' : 'invitations.failed'))
    }
    await onChanged()
    setEnding(false)
  }
  return (
    <li className="flex items-center justify-between gap-4" data-testid="file-server-invitation">
      <span className="text-muted-foreground min-w-0 [overflow-wrap:anywhere]">{link}</span>
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground shrink-0" disabled={ending} onClick={() => void withdraw()} aria-label={t('invitations.withdrawNamed', { link })} data-attr="file-server-invitation-withdraw" data-testid="file-server-invitation-withdraw">
        {t('invitations.withdraw')}
      </Button>
    </li>
  )
}
