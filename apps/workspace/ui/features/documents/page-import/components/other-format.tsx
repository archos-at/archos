import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { OtherExportFormat } from '../lib/archive-kind'
import { ImportStep } from './import-step'

export function OtherFormat({ format, onUploadAsFiles, onClose }: { format: OtherExportFormat; onUploadAsFiles: () => void; onClose: () => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <ImportStep
      tone="warning"
      title={t('import.otherFormat.title')}
      body={t('import.otherFormat.body', { format })}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onUploadAsFiles} data-attr="page-import-as-files" data-testid="page-import-as-files">
            {t('import.offer.asFiles')}
          </Button>
          <Button type="button" onClick={onClose} data-testid="page-import-close">
            {t('import.done.close')}
          </Button>
        </>
      }
    />
  )
}
