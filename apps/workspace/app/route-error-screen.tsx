'use client'

import { FIRST_PLACE } from '@/components/shell/landing'
import { useEffect } from 'react'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { StatusDrawing } from '@/components/brand/status-drawing'
import { StatusScreen } from '@/components/brand/status-screen'
import { useTranslations } from '@/i18n'
import { errorsCopy } from '@/i18n/namespaces/errors'
import { capturePosthogException } from '@/lib/analytics/posthog'
import { errorReportHref, useCurrentAddress } from './error-report'

export interface RouteErrorProps {
  error: Error & { digest?: string }
  retry: () => void
}

export function RouteErrorScreen({ error, retry, inShell = false }: RouteErrorProps & { inShell?: boolean }) {
  const t = useTranslations(errorsCopy)
  const address = useCurrentAddress()

  useEffect(() => {
    console.error('[route error]', error)
    if (error.digest) return
    capturePosthogException(error, { source: 'route-error-boundary' })
  }, [error])

  return (
    <StatusScreen
      inShell={inShell}
      art={<StatusDrawing kind="fault" className="w-72 sm:w-96" />}
      code={t('appError.code')}
      title={t('appError.title')}
      description={t('appError.description')}
      actions={
        <>
          <Button variant="secondary" onClick={retry} data-attr="page-error-retry">
            {t('appError.action')}
          </Button>
          <Button asChild data-attr="page-error-start-open">
            <Link href={FIRST_PLACE}>{t('appError.backAction')}</Link>
          </Button>
          <Button variant="ghost" asChild data-attr="page-error-report-open">
            <a href={errorReportHref(t, address, error.digest)}>{t('appError.report')}</a>
          </Button>
        </>
      }
      detail={error.digest ? t('appError.reference', { reference: error.digest }) : undefined}
    />
  )
}
