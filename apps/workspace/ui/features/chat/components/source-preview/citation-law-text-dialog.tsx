'use client'

import type { FC } from 'react'
import { Link2 } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { LawTextDialog } from '@/features/knowledge/components/ris-document-dialog'
import { SourceSignalChip } from '@/features/layout/components/SourceSignalChip'
import type { SourceTint } from '@/lib/source-kinds'
import type { CitationRef } from '../../lib/citations'
import { CopySourceCitationButton } from '../CopyCitation'
import { CopyCitationLinkButton } from '../CopyCitationLink'
import type { RisTarget } from './document-target'

export const CitationLawTextDialog: FC<{
  target: RisTarget
  citation?: CitationRef
  signal: SourceTint
  open: boolean
  onOpenChange: (open: boolean) => void
}> = ({ target, citation, signal, open, onOpenChange }) => {
  const t = useTranslations(chatCopy)
  return (
    <LawTextDialog
      open={open}
      onOpenChange={onOpenChange}
      url={target.url}
      title={target.title}
      highlight={target.snippet}
      highlightColor={`var(--source-${signal})`}
      headerChip={<SourceSignalChip signal={signal}>{t('sourcePreview.risDocument')}</SourceSignalChip>}
      headerActions={
        citation && (
          <span className="flex shrink-0 items-center gap-2">
            <CopyCitationLinkButton citation={citation} icon={<Link2 className="size-3" />} />
            <CopySourceCitationButton citation={citation} />
          </span>
        )
      }
    />
  )
}
