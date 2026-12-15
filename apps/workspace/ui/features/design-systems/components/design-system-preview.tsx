'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { FileText, FileSpreadsheet, Presentation, FileType2 } from 'lucide-react'
import { previewDesignSystem } from '@/adapters/api/design-systems-client'
import { DESIGN_PREVIEW_FORMATS, type DesignPreviewFormat } from '@/shared/design-systems/preview'
import { ApiRequestError } from '@/adapters/api/api-error'
import { BusyButton } from '@/components/ui/busy-button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'

type Tile =
  | { state: 'busy' }
  | { state: 'ready'; name: string; url: string }
  | { state: 'failed'; unavailable: boolean }

const ICONS: Record<DesignPreviewFormat, typeof FileText> = {
  pdf: FileType2,
  docx: FileText,
  xlsx: FileSpreadsheet,
  pptx: Presentation,
}

export interface DesignSystemPreviewProps {
  readonly id: string
  readonly revision: string
  /** The form holds edits not yet saved; the samples show the saved state. */
  readonly dirty: boolean
}

export function DesignSystemPreview({
  id,
  revision,
  dirty,
}: DesignSystemPreviewProps): JSX.Element {
  const t = useTranslations(designSystemsCopy)
  const [tiles, setTiles] = useState<Partial<Record<DesignPreviewFormat, Tile>>>({})
  const urls = useRef<string[]>([])

  useEffect(() => {
    setTiles({})
    const made = urls.current
    return () => {
      for (const url of made.splice(0)) URL.revokeObjectURL(url)
    }
  }, [id, revision])

  const busy = Object.values(tiles).some((tile) => tile?.state === 'busy')

  async function make(format: DesignPreviewFormat): Promise<void> {
    setTiles((current) => ({ ...current, [format]: { state: 'busy' } }))
    try {
      const sample = await previewDesignSystem(id, format)
      const url = URL.createObjectURL(sample.file)
      urls.current.push(url)
      const tile: Tile = { state: 'ready', name: sample.name, url }
      setTiles((current) => ({ ...current, [format]: tile }))
    } catch (error) {
      const unavailable = error instanceof ApiRequestError && error.status === 503
      setTiles((current) => ({ ...current, [format]: { state: 'failed', unavailable } }))
    }
  }

  return (
    <Card data-testid="design-system-preview">
      <CardHeader className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle>{t('preview.title')}</CardTitle>
          <CardDescription>
            {dirty ? t('preview.savedOnly') : t('preview.description')}
          </CardDescription>
        </div>
        <BusyButton
          data-attr="appearance-samples-make"
          variant="secondary"
          busy={busy}
          busyLabel={t('preview.making')}
          onClick={() => void Promise.all(DESIGN_PREVIEW_FORMATS.map((format) => make(format)))}
        >
          {t('preview.make')}
        </BusyButton>
      </CardHeader>
      <CardContent>
        <ul className="grid grid-cols-2 gap-2">
          {DESIGN_PREVIEW_FORMATS.map((format) => {
            const Icon = ICONS[format]
            const tile = tiles[format]
            return (
              <li
                key={format}
                data-testid={`design-preview-${format}`}
                className="bg-muted flex flex-col gap-2 rounded-md p-3"
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon className="size-4" aria-hidden />
                  {t(`preview.formats.${format}`)}
                </span>
                {tile?.state === 'ready' ? (
                  <a
                    className="text-sm underline underline-offset-4"
                    href={tile.url}
                    download={tile.name}
                    target="_blank"
                    rel="noopener"
                  >
                    {t('preview.open', { name: tile.name })}
                  </a>
                ) : tile?.state === 'failed' ? (
                  <span className="text-destructive text-sm">
                    {tile.unavailable ? t('preview.unavailable') : t('preview.failed')}
                  </span>
                ) : tile?.state === 'busy' ? (
                  <span className="text-muted-foreground text-sm">{t('preview.making')}</span>
                ) : (
                  <span className="text-muted-foreground text-sm">{t('preview.none')}</span>
                )}
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}
