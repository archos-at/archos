'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerStep } from '@/lib/file-server/start-offer'
import { useOffer } from '../hooks/use-offer'
import { FILE_SERVER_SETTINGS } from '../lib/address'
import { OfferPanel } from './offer-panel'

export interface StartOfferProps {
  next: FileServerStep
  /** What stands here once somebody said no. */
  children?: ReactNode
}

/** On the start page, because nobody looks for the server among the settings of the office. */
export function StartOffer({ next, children = null }: StartOfferProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { shown, dismiss } = useOffer(['file-server.start.dismissed', next.step, ...(next.step === 'link' ? [next.serverId] : [])].join(':'))
  if (!shown) return <>{children}</>
  return (
    <div className="mx-auto w-full max-w-xl" data-testid="file-server-start-offer">
      <OfferPanel text={next.step === 'link' ? t('start.link', { name: next.serverName }) : t('start.connect')} onDismiss={dismiss}>
        <Button asChild size="sm" variant="secondary" data-attr={`file-server-start-${next.step}`}>
          <Link href={FILE_SERVER_SETTINGS}>{t(`start.${next.step}Action`)}</Link>
        </Button>
      </OfferPanel>
    </div>
  )
}
