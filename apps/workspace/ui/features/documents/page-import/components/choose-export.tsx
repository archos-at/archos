import type { JSX } from 'react'
import { useRef } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { PRODUCT_NAME } from '@/lib/brand'
import { ImportProblem, ImportStep } from './import-step'

export function ChooseExport({ place, problem, onPick }: { place: string; problem: string | null; onPick: (file: File) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <ImportStep
      title={t('import.title')}
      body={t('import.intro', { place })}
      footer={
        <Button type="button" onClick={() => inputRef.current?.click()} data-attr="page-import-choose" data-testid="page-import-choose">
          <Upload className="size-4" aria-hidden />
          {t('import.choose')}
        </Button>
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept=".zip"
        className="hidden"
        data-testid="page-import-input"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onPick(file)
        }}
      />
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>{t('import.steps.export')}</li>
        <li>{t('import.steps.choose')}</li>
      </ol>
      <p className="text-muted-foreground mt-4 text-sm">{t('import.onePage', { productName: PRODUCT_NAME })}</p>
      {problem && <ImportProblem>{problem}</ImportProblem>}
    </ImportStep>
  )
}

export function ReadingExport(): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <ImportStep title={t('import.title')} body={t('import.reading')}>
      <div className="pb-6">
        <Spinner size="sm" />
      </div>
    </ImportStep>
  )
}
