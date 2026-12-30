import type { JSX } from 'react'
import Link from 'next/link'

import { StatusDrawing } from '@/components/brand/status-drawing'
import { StatusScreen } from '@/components/brand/status-screen'
import { FIRST_PLACE } from '@/components/shell/landing'
import { Button } from '@/components/ui/button'
import { getTranslations } from '@/i18n/server'
import { errorsCopy } from '@/i18n/namespaces/errors'
import { SearchInstead } from './search-instead'

export default async function ShellNotFound(): Promise<JSX.Element> {
  const t = await getTranslations(errorsCopy)
  return (
    <StatusScreen
      inShell
      art={<StatusDrawing kind="missing" className="w-72 sm:w-96" />}
      title={t('notFound.title')}
      description={t('notFound.description')}
      actions={
        <>
          <SearchInstead label={t('notFound.search')} />
          <Button variant="secondary" asChild data-attr="not-found-start-open">
            <Link href={FIRST_PLACE}>{t('notFound.action')}</Link>
          </Button>
        </>
      }
    />
  )
}
