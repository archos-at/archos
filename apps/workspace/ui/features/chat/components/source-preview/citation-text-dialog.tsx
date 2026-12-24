'use client'

import type { FC } from 'react'
import { Download } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { DocumentText } from '@/lib/documents/text-client'
import type { SourceTint } from '@/lib/source-kinds'
import { passageInWords } from '@/lib/documents/passage-in-words'
import { textTypeNamed } from '@/lib/documents/text-file-name'
import type { CitationLocus, CitationRef } from '../../lib/citations'
import { CitedPassageBox } from './cited-passage-box'
import { asDownloadTarget, type DocumentTarget } from './document-target'
import { DocumentTextDialog } from './document-text-dialog'
import { useBesideChatEntries, useCitationCopyEntries } from './use-citation-dialog-entries'
import { useCitationDownload } from './use-citation-download'

export const CitationTextDialog: FC<{
  open: boolean
  target: DocumentTarget
  citation?: CitationRef
  activeLocus?: CitationLocus
  text: DocumentText
  onClose: () => void
}> = ({ open, target, citation, activeLocus, text, onClose }) => {
  const t = useTranslations(chatCopy)
  const { document } = target
  const fileName = document.type === 'stored' ? document.filename : document.fileName
  const contentType = document.type === 'stored' ? document.contentType : textTypeNamed(fileName)
  const passage = activeLocus?.snippet ?? target.snippet
  const signal: SourceTint = citation?.document.tint ?? (document.type === 'base' ? 'law' : 'project')
  const downloadTarget = asDownloadTarget(target)
  const { isDownloading, download } = useCitationDownload(downloadTarget)
  const copyEntries = useCitationCopyEntries(citation && { document: citation.document, locus: activeLocus })
  const besideEntries = useBesideChatEntries(target, { page: null, passage }, onClose)
  const entries: ActionMenuEntry[] = [
    ...copyEntries,
    ...besideEntries,
    ...(downloadTarget
      ? [
          {
            type: 'item' as const,
            id: 'download-original',
            label: t('sourcePreview.downloadOriginal'),
            icon: Download,
            disabled: isDownloading,
            onSelect: () => void download(),
            testId: 'citation-download-original',
            attr: 'citation-download-original',
          },
        ]
      : []),
  ]

  return (
    <DocumentTextDialog
      open={open}
      title={target.title || fileName}
      text={text}
      contentType={contentType}
      entries={entries}
      above={passage && <CitedPassageBox snippet={passageInWords(fileName, passage)} signal={signal} reading={activeLocus?.snippet ? activeLocus.reading : undefined} />}
      onClose={onClose}
    />
  )
}
