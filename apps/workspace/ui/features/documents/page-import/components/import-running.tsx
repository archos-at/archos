import type { JSX } from 'react'
import { BusyButton } from '@/components/ui/busy-button'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { Progress } from '@/components/ui/progress'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { PageImportStep } from '../hooks/use-page-import'
import { ImportStep } from './import-step'

export function ImportRunning({ step, onStop }: { step: Extract<PageImportStep, { kind: 'running' }>; onStop: () => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { done, total, name } = step.progress
  return (
    <ImportStep
      title={t('import.running.title')}
      body={t('import.running.body')}
      footer={
        <BusyButton type="button" variant="secondary" busy={step.stopping} busyLabel={t('import.running.stopping')} onClick={onStop} data-attr="page-import-stop" data-testid="page-import-stop">
          {t('import.running.stop')}
        </BusyButton>
      }
    >
      <Progress value={(done / Math.max(1, total)) * 100} aria-label={t('import.running.title')} data-testid="page-import-progress" />
      <div className="text-muted-foreground flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 flex-1">
          <MiddleTruncate text={name} />
        </span>
        <span className="shrink-0 tabular-nums">{t('import.running.progress', { done, total })}</span>
      </div>
    </ImportStep>
  )
}
