'use client'

import type { JSX } from 'react'
import { ArrowLeft } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { tasksCopy } from '@/i18n/namespaces/tasks'

export function RunLinkNotice({ resolving, onBack }: { resolving: boolean; onBack: () => void }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const tCommon = useTranslations(commonCopy)
  return (
    <div className="listing-container flex flex-col gap-6 px-4 pb-8 pt-4 md:px-8 [&>*]:max-w-4xl" data-testid="run-link-notice">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-muted-foreground -ml-2.5 self-start"
        onClick={onBack}
        data-testid="run-link-back"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('board.allRuns')}
      </Button>
      <div className="flex flex-col gap-2">
        <h2 className="text-page-title">
          {resolving ? t('detail.loadingTitle') : t('detail.goneTitle')}
        </h2>
        {resolving ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Spinner size="sm" aria-hidden />
            {tCommon('states.loading')}
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">{t('detail.goneUnresolved')}</p>
        )}
      </div>
    </div>
  )
}
