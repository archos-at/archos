'use client'

import { useState, type JSX } from 'react'
import { FileSpreadsheet, FileText, FileType2, Presentation } from 'lucide-react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/adapters/api/api-error'
import { previewDesignSystem } from '@/adapters/api/design-systems-client'
import { BusyButton } from '@/components/ui/busy-button'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import type { DesignPreviewFormat } from '@/shared/design-systems/preview'

const FORMATS: readonly (readonly [DesignPreviewFormat, typeof FileText])[] = [
  ['docx', FileText],
  ['pdf', FileType2],
  ['pptx', Presentation],
  ['xlsx', FileSpreadsheet],
]

function download(file: Blob, name: string): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Real files in the saved look, each made and downloaded on its own press. */
export function DesignSystemPreview({ id, dirty }: { id: string; dirty: boolean }): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const [making, setMaking] = useState<DesignPreviewFormat | null>(null)

  async function make(format: DesignPreviewFormat): Promise<void> {
    setMaking(format)
    try {
      const sample = await previewDesignSystem(id, format)
      download(sample.file, sample.name)
    } catch (error) {
      const unavailable = error instanceof ApiRequestError && error.status === 503
      toast.error(t(unavailable ? 'preview.unavailable' : 'preview.failed'))
    } finally {
      setMaking(null)
    }
  }

  return (
    <div className="flex flex-col gap-2" data-testid="design-system-preview">
      <p className="text-sm">{dirty ? t('preview.saveFirst') : t('preview.title')}</p>
      <div className="grid grid-cols-2 gap-2">
        {FORMATS.map(([format, Icon]) => (
          <BusyButton
            key={format}
            size="sm"
            variant="secondary"
            className="max-sm:h-11"
            data-attr="appearance-samples-make"
            data-testid={`design-preview-${format}`}
            icon={<Icon aria-hidden />}
            busy={making === format}
            busyLabel={t('preview.making')}
            disabled={dirty || (making !== null && making !== format)}
            onClick={() => void make(format)}
          >
            {t(`preview.formats.${format}`)}
          </BusyButton>
        ))}
      </div>
    </div>
  )
}
