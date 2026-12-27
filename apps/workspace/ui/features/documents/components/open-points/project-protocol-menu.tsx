'use client'

import { useState, type JSX } from 'react'
import { FileDown, FolderInput, MoreHorizontal } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemText,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { capturePosthog } from '@/lib/analytics/posthog'
import { downloadFetched } from '@/lib/browser-download'
import { ANNOTATION_EXPORT_FORMATS, type AnnotationExportFormat } from '@/lib/annotations/export-request'
import { projectProtocolHref, type ProjectMarksFilters } from '@/lib/annotations/project-types'
import { useProtocolFiling } from '../../hooks/use-protocol-filing'
import { protocolFilingStem } from '../../lib/protocol-filing'

export function ProjectProtocolMenu({
  projectId,
  filters,
  filing = null,
  restricted = null,
  compact = false,
}: {
  projectId: string
  filters: ProjectMarksFilters
  filing?: { projectName: string } | null
  restricted?: boolean | null
  compact?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [downloading, setDownloading] = useState(false)
  const { filing: isFiling, file: fileInProject } = useProtocolFiling()
  const busy = downloading || isFiling

  const download = async (format: AnnotationExportFormat): Promise<void> => {
    setDownloading(true)
    const result = await downloadFetched(projectProtocolHref(projectId, filters, format), `protokoll.${format}`)
    setDownloading(false)
    if (result.saved) {
      capturePosthog('report_exported', { kind: 'open_points', format })
      return
    }
    toast.error(
      result.reason === 'too-many-marks'
        ? t('openPoints.export.tooMany')
        : result.status === 422 && format === 'pdf'
          ? t('review.export.tooLongForPdf')
          : t('openPoints.export.failed')
    )
  }

  const file = (projectName: string): Promise<void> =>
    fileInProject(
      (format) => projectProtocolHref(projectId, filters, format),
      { projectId, folderId: null },
      protocolFilingStem((values) => t('openPoints.export.filedName', values), projectName)
    )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <Button type="button" variant="ghost" size="icon" disabled={busy} aria-label={t('openPoints.export.button')} data-testid="open-points-export">
            <MoreHorizontal className="size-4" aria-hidden />
          </Button>
        ) : (
          <Button type="button" variant="secondary" size="sm" className="gap-1.5" disabled={busy}
            title={t('openPoints.export.hint')}
            data-testid="open-points-export"
          >
            <FileDown className="size-3.5" aria-hidden />
            {t('openPoints.export.button')}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" data-testid="open-points-export-menu">
        {compact && <DropdownMenuLabel>{t('openPoints.export.button')}</DropdownMenuLabel>}
        <DropdownMenuLabel>{t('openPoints.export.formatLabel')}</DropdownMenuLabel>
        {ANNOTATION_EXPORT_FORMATS.map((format) => (
          <DropdownMenuItem key={format} onSelect={() => void download(format)} data-testid={`open-points-export-${format}`}>
            {t(`review.export.formats.${format}`)}
          </DropdownMenuItem>
        ))}
        {filing && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => void file(filing.projectName)}
              disabled={busy || restricted !== false}
              data-testid="open-points-export-file"
            >
              <FolderInput aria-hidden />
              {restricted ? (
                <DropdownMenuItemText title={t('review.export.fileInto')} hint={t('openPoints.export.fileRestricted')} />
              ) : busy ? (
                t('review.export.filing')
              ) : (
                t('review.export.fileInto')
              )}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
