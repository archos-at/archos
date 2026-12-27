'use client'

import { useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Download, Layers } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { useProjectBimModels } from '../hooks/use-project-bim-models'
import { importBcfDocument, importedMarksHref } from '../lib/bcf-client'
import type { BimModelHeaderView } from '../lib/model-header'
import { importedText, importFailure } from './bcf-import-summary'

const nameOf = (model: BimModelHeaderView): string => model.displayName ?? model.filename

export function BcfFileActions({
  projectId,
  documentId,
  onDownload,
  downloading,
}: {
  projectId: string
  documentId: string
  onDownload: () => void
  downloading: boolean
}): JSX.Element {
  const t = useTranslations(bimCopy)
  const router = useRouter()
  const models = useProjectBimModels(projectId)
  const [busy, setBusy] = useState(false)
  const own = (models.data ?? []).filter((model) => model.projectId === projectId && model.status !== 'failed')

  const bringOnto = async (model: BimModelHeaderView): Promise<void> => {
    setBusy(true)
    const pending = toast.loading(t('marks.bcf.importing'))
    try {
      const result = await importBcfDocument(model.documentId, documentId)
      const { title, description } = importedText(t, result)
      const href = importedMarksHref(projectId, model.documentId, result)
      toast.success(title, {
        id: pending,
        description,
        duration: 12_000,
        action: { label: t('marks.bcf.file.openMarks'), onClick: () => router.push(href) },
      })
    } catch (error) {
      toast.error(importFailure(t, error), { id: pending })
    } finally {
      setBusy(false)
    }
  }

  const status =
    models.isLoading && !models.data
      ? t('marks.bcf.file.loading')
      : models.error
        ? t('marks.bcf.file.modelsFailed')
        : own.length === 0
          ? t('marks.bcf.file.noModel')
          : null

  return (
    <div className="flex w-full max-w-[22rem] min-w-0 flex-col items-center gap-3" data-testid="bcf-file-actions">
      <p className="text-muted-foreground text-balance text-xs leading-relaxed">{t('marks.bcf.file.caption')}</p>
      {status && (
        <p className="text-foreground text-balance text-xs leading-relaxed" data-testid="bcf-file-status">
          {status}
        </p>
      )}
      <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
        {own.length === 1 && (
          <Button
            type="button"
            size="sm"
            className="max-w-full gap-1.5"
            disabled={busy}
            onClick={() => void bringOnto(own[0])}
            title={nameOf(own[0])}
            data-testid="bcf-file-bring"
            data-attr="bcf-file-import"
          >
            <Layers className="size-3.5" aria-hidden />
            <span className="truncate">{t('marks.bcf.file.bring', { model: nameOf(own[0]) })}</span>
          </Button>
        )}
        {own.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="sm" className="gap-1.5" disabled={busy} data-testid="bcf-file-choose">
                <Layers className="size-3.5" aria-hidden />
                {t('marks.bcf.file.choose')}
                <ChevronDown className="size-3.5" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="min-w-56 max-w-80">
              <DropdownMenuLabel>{t('marks.bcf.file.chooseLabel')}</DropdownMenuLabel>
              {own.map((model) => (
                <DropdownMenuItem
                  key={model.id}
                  onSelect={() => void bringOnto(model)}
                  title={nameOf(model)}
                  data-testid="bcf-file-model"
                  data-attr="bcf-file-import"
                >
                  <span className="truncate">{nameOf(model)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="gap-1.5"
          onClick={onDownload}
          disabled={downloading}
          data-attr="bcf-file-download"
        >
          <Download className="size-3.5" aria-hidden />
          {t('marks.bcf.download')}
        </Button>
      </div>
    </div>
  )
}
