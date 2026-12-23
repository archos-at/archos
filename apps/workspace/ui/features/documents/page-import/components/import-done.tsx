import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { PageView } from '@/lib/pages/page-wire'
import type { LeftOut, LeftOutReason, PageImportResult } from '../lib/run-page-import'
import { ImportStep } from './import-step'

const REASONS: readonly LeftOutReason[] = ['failed', 'text', 'stopped', 'screened', 'refused', 'missing']

function LeftOutList({ leftOut }: { leftOut: readonly LeftOut[] }): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <div className="space-y-3" data-testid="page-import-left-out">
      {REASONS.map((reason) => ({ reason, paths: leftOut.filter((one) => one.reason === reason).map(({ path }) => path) }))
        .filter(({ paths }) => paths.length > 0)
        .map(({ reason, paths }) => (
          <section key={reason} className="space-y-1">
            <SectionLabel>{t(`import.leftOut.${reason}`)}</SectionLabel>
            <ul className="space-y-0.5 text-sm">
              {paths.map((path, at) => (
                <li key={`${at}:${path}`} className="[overflow-wrap:anywhere]">
                  {path}
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  )
}

export function ImportDone({ result, place, onOpenPage, onClose }: { result: PageImportResult; place: string; onOpenPage: (page: PageView) => void; onClose: () => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { pages, top, stopped, leftOut } = result
  const complete = leftOut.length === 0
  return (
    <ImportStep
      tone={complete ? 'success' : 'warning'}
      title={t(stopped ? 'import.done.stopped' : 'import.done.title', { count: pages })}
      body={t(complete ? 'import.done.complete' : 'import.done.incomplete', { place })}
      footer={
        <>
          <Button type="button" variant={top ? 'secondary' : 'default'} onClick={onClose} data-testid="page-import-close">
            {t('import.done.close')}
          </Button>
          {top && (
            <Button
              type="button"
              className="min-w-0 max-w-full"
              onClick={() => {
                onClose()
                onOpenPage(top)
              }}
              data-attr="page-import-open"
              data-testid="page-import-open"
            >
              <span className="truncate">{t('import.done.open', { title: top.title })}</span>
            </Button>
          )}
        </>
      }
    >
      {complete ? undefined : <LeftOutList leftOut={leftOut} />}
    </ImportStep>
  )
}
