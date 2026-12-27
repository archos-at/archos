import type { JSX } from 'react'
import { NotebookText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { PageImport, PageImportStep } from '../hooks/use-page-import'
import { pagesBelow } from '../lib/pages-below'
import { ImportProblem, ImportStep } from './import-step'
import { ScreenedNames } from './screened-names'

const TOP_PAGES_SHOWN = 5

type Offer = Extract<PageImportStep, { kind: 'offer' }>

function TopPages({ plan }: Pick<Offer, 'plan'>): JSX.Element {
  const t = useTranslations(pagesCopy)
  const below = pagesBelow(plan.pages)
  const hidden = below.length - TOP_PAGES_SHOWN
  return (
    <ul className="space-y-1.5 text-sm" data-testid="page-import-top-pages">
      {below.slice(0, TOP_PAGES_SHOWN).map(({ page, count }) => (
        <li key={page.key} className="flex items-center gap-2">
          <NotebookText className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{page.title}</span>
          {count > 0 && <span className="text-muted-foreground shrink-0">{t('import.offer.below', { count })}</span>}
        </li>
      ))}
      {hidden > 0 && <li className="text-muted-foreground pl-6">{t('import.offer.more', { count: hidden })}</li>}
    </ul>
  )
}

export function ImportOffer({ step, place, pageImport }: { step: Offer; place: string; pageImport: PageImport }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { plan, released, failed } = step
  const files = plan.files.length
  return (
    <ImportStep
      title={t('import.offer.title', { count: plan.pages.length })}
      body={files > 0 ? t('import.offer.bodyFiles', { count: files, place }) : t('import.offer.bodyPages', { place })}
      footer={
        <>
          <Button type="button" variant="ghost" className="sm:mr-auto" onClick={pageImport.close} data-attr="page-import-cancel" data-testid="page-import-cancel">
            {t('import.offer.cancel')}
          </Button>
          <Button type="button" variant="secondary" onClick={pageImport.uploadAsFiles} data-attr="page-import-as-files" data-testid="page-import-as-files">
            {t('import.offer.asFiles')}
          </Button>
          <Button type="button" onClick={() => void pageImport.start()} data-attr="page-import-start" data-testid="page-import-start">
            {t('import.offer.confirm')}
          </Button>
        </>
      }
    >
      <TopPages plan={plan} />
      {plan.screened.length > 0 && <ScreenedNames screened={plan.screened} released={released} onRelease={pageImport.release} />}
      {plan.refused.length > 0 && (
        <div className="text-muted-foreground space-y-1 text-sm" data-testid="page-import-refused">
          <p>{t('import.refused', { count: plan.refused.length })}</p>
          <ul className="space-y-0.5 text-xs">
            {plan.refused.map(({ key, path }) => (
              <li key={key} className="[overflow-wrap:anywhere]">
                {path}
              </li>
            ))}
          </ul>
        </div>
      )}
      {failed && <ImportProblem>{t('import.failed')}</ImportProblem>}
    </ImportStep>
  )
}
