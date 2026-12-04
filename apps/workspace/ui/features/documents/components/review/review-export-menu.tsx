'use client'

import { useRef, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { FileDown, FolderInput } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { isAgentKind } from '@/lib/agent-kind'
import type { AnnotationView } from '@/lib/annotations/types'
import { filesCopy } from '@/i18n/namespaces/files'
import { capturePosthog } from '@/lib/analytics/posthog'
import { downloadFetched } from '@/lib/browser-download'
import {
  ANNOTATION_EXPORT_REVISIONS,
  ANNOTATION_EXPORT_FORMATS,
  ANNOTATION_EXPORT_SCOPES,
  annotationExportHref,
  type AnnotationExportRevision,
  type AnnotationExportFormat,
  type AnnotationExportScope,
} from '@/lib/annotations/export-request'
import { documentFilesHref } from '../../lib/document-question'
import {
  documentStem,
  fileProtocol,
  ProtocolFilingError,
  protocolFilingStem,
  type ProtocolFilingTarget,
} from '../../lib/protocol-filing'
import { reviewToast } from './review-toaster'

const keepOpen = (event: Event) => event.preventDefault()

/** The export menu for these marks; nothing when there is nothing to export. */
export function exportMenuFor(
  annotations: readonly AnnotationView[],
  documentId: string,
  filing: { target: ProtocolFilingTarget; documentName: string } | null,
  { inMenu = false }: { inMenu?: boolean } = {}
): JSX.Element | null {
  if (annotations.length === 0) return null
  return (
    <ReviewExportMenu
      inMenu={inMenu}
      documentId={documentId}
      hasRevisions={annotations.some((annotation) => !annotation.onCurrentRevision)}
      hasProposals={annotations.some((annotation) => isAgentKind(annotation.authorKind) && !annotation.acceptedBy)}
      filing={filing}
    />
  )
}

export function ReviewExportMenu({
  documentId,
  hasRevisions,
  hasProposals,
  filing = null,
  inMenu = false,
}: {
  documentId: string
  hasRevisions: boolean
  hasProposals: boolean
  filing?: { target: ProtocolFilingTarget; documentName: string } | null
  /** Inside another menu (the ⋯ of a drawing): a submenu instead of its own button. */
  inMenu?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [scope, setScope] = useState<AnnotationExportScope>('open')
  const [revision, setRevision] = useState<AnnotationExportRevision>('current')
  const [includeProposals, setIncludeProposals] = useState(false)
  const [busy, setBusy] = useState(false)
  const router = useRouter()
  const filedHere = useRef(new Map<string, string>())

  const optionsFor = (format: AnnotationExportFormat) =>
    ({
      format,
      scope,
      revision: hasRevisions && scope === 'all' ? revision : 'current',
      includeProposals: hasProposals && includeProposals,
    }) as const

  const download = async (format: AnnotationExportFormat): Promise<void> => {
    setBusy(true)
    const result = await downloadFetched(annotationExportHref(documentId, optionsFor(format)), `protokoll.${format}`)
    setBusy(false)
    if (result.saved) {
      capturePosthog('report_exported', { kind: 'annotations', format })
      return
    }
    toast.error(
      result.status === 422 && format === 'pdf' ? t('review.export.tooLongForPdf') : t('review.export.failed'),
      reviewToast(),
    )
  }

  const file = async (target: ProtocolFilingTarget, documentName: string): Promise<void> => {
    setBusy(true)
    const stem = protocolFilingStem((values) => t('review.export.fileName', values), documentStem(documentName))
    try {
      const filed = await fileProtocol((format) => annotationExportHref(documentId, optionsFor(format)), target, stem)
      const again = filedHere.current.get(filed.filename) === filed.documentId
      filedHere.current.set(filed.filename, filed.documentId)
      const message = filed.unchanged
        ? t('review.export.filedUnchanged', { name: filed.filename })
        : again
          ? t('review.export.filedAgain', { name: filed.filename })
          : t('review.export.filed', { name: filed.filename })
      toast.success(
        message,
        reviewToast({
          action: {
            label: t('review.export.openFiled'),
            onClick: () => router.push(documentFilesHref(target.projectId, filed.documentId)),
          },
        })
      )
    } catch (error) {
      const taken = error instanceof ProtocolFilingError && error.reason === 'name-taken'
      toast.error(taken ? t('review.export.fileNameTaken', { name: stem }) : t('review.export.fileFailed'), reviewToast())
    } finally {
      setBusy(false)
    }
  }

  const items = (
    <>
        <DropdownMenuLabel>{t('review.export.scopeLabel')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={scope} onValueChange={(value) => setScope(value as AnnotationExportScope)}>
          {ANNOTATION_EXPORT_SCOPES.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} onSelect={keepOpen} data-testid={`review-export-scope-${option}`}>
              {t(`review.export.scopes.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {/* Only for the record: open marks come from every Fassung whatever is
            chosen here (`selectMarks`), so with „Nur offene" the choice
            would change nothing and is not offered. */}
        {hasRevisions && scope === 'all' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('review.export.revisionLabel')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={revision} onValueChange={(value) => setRevision(value as AnnotationExportRevision)}>
              {ANNOTATION_EXPORT_REVISIONS.map((option) => (
                <DropdownMenuRadioItem
                  key={option}
                  value={option}
                  onSelect={keepOpen}
                  data-testid={`review-export-revision-${option}`}
                >
                  {t(`review.export.revisions.${option}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
        {hasProposals && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={includeProposals}
              onCheckedChange={(checked) => setIncludeProposals(checked === true)}
              onSelect={keepOpen}
              data-testid="review-export-proposals"
            >
              {t('review.export.includeProposals')}
            </DropdownMenuCheckboxItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('review.export.formatLabel')}</DropdownMenuLabel>
        {ANNOTATION_EXPORT_FORMATS.map((format) => (
          <DropdownMenuItem key={format} inset onSelect={() => void download(format)} data-testid={`review-export-${format}`}>
            {t(`review.export.formats.${format}`)}
          </DropdownMenuItem>
        ))}
        {filing && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => void file(filing.target, filing.documentName)}
              disabled={busy}
              data-testid="review-export-file"
            >
              <FolderInput aria-hidden />
              {busy ? t('review.export.filing') : t('review.export.fileInto')}
            </DropdownMenuItem>
          </>
        )}
    </>
  )
  if (inMenu) {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger disabled={busy} data-testid="review-export" data-attr="review-export">
          <FileDown aria-hidden />
          {t('review.export.button')}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-60" data-testid="review-export-menu">
          {items}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="secondary" size="sm" className="h-8 gap-1.5" disabled={busy} data-testid="review-export">
          <FileDown className="size-3.5" aria-hidden />
          {t('review.export.button')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" data-testid="review-export-menu">
        {items}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
