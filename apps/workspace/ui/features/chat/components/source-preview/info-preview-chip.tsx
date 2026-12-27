'use client'

import type { FC, ReactNode } from 'react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { HoverPeekPanel } from '@/components/ui/hover-peek-panel'
import { useHoverPopover } from '@/hooks/use-hover-popover'
import { passageInWords } from '@/lib/documents/passage-in-words'
import type { CitationRef } from '../../lib/citations'
import { SectionLabel } from '@/components/ui/section-label'
import { SourceSignalLabel } from '@/features/layout/components/SourceSignalChip'
import type { SourceKind, SourceTint } from '@/lib/source-kinds'
import { ExternalSourceLink, sameWords } from '../citation-card'
import { CopySourceCitationButton } from '../CopyCitation'
import { ChipFaceButton, type CitationDetail, type CitationVariant } from './citation-face'
import type { InfoTarget } from './document-target'
import { CitedPassageBox } from './cited-passage-box'


export const InfoPreviewChip: FC<{
  target: InfoTarget
  signal: SourceTint
  label: string
  authority?: string
  tier?: string
  bindingNote?: string
  kind: SourceKind
  precedent?: boolean
  url?: string
  className?: string
  index?: string
  meta?: string
  variant?: CitationVariant
  citation?: CitationRef
  trailing?: ReactNode
  detail?: CitationDetail
}> = ({
  target,
  signal,
  label,
  authority,
  tier,
  bindingNote,
  url,
  className,
  index,
  meta,
  variant = 'chip',
  citation,
  trailing,
  kind,
  precedent,
  detail,
}) => {
  const t = useTranslations(chatCopy)
  const peek = useHoverPopover()
  const kindLabel = t(precedent ? 'sourcePreview.kinds.praezedenz' : `sourcePreview.kinds.${kind}`)
  return (
    <>
      <ChipFaceButton
        variant={variant}
        signal={signal}
        label={label}
        authority={authority}
        index={index}
        citation={citation}
        trailing={trailing}
        detail={detail}
        className={className}
        peek={peek}
      />
      <HoverPeekPanel peek={peek} sheetOnPhone className="phone:px-5 w-80 space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <SourceSignalLabel signal={signal}>{kindLabel}</SourceSignalLabel>
          {tier && !sameWords(tier, kindLabel) && (
            <span className="text-muted-foreground text-xs font-medium">{tier}</span>
          )}
        </div>
        {/* The written source list's payload, one click away: the citation
            number, the untruncated title and the locator. */}
        <p className="text-foreground break-words text-sm font-medium">
          {index && <span className="text-muted-foreground mr-1">[{index}]</span>}
          {target.title}
        </p>
        {meta && <p className="text-muted-foreground text-xs">{meta}</p>}
        {bindingNote && (
          <div
            className="rounded-control px-2.5 py-1.5"
            style={{
                backgroundColor: `var(--source-${signal}-tint, var(--muted))`,
            }}
          >
            <SectionLabel
              as="p"
              style={{ color: `var(--source-${signal}-text, var(--muted-foreground))` }}
            >
              {t('sourcePreview.bindingLabel')}
            </SectionLabel>
            <p className="text-foreground mt-0.5 text-xs leading-relaxed">{bindingNote}</p>
          </div>
        )}
        {target.snippet && (
          <CitedPassageBox snippet={passageInWords(citation?.document.fileName, target.snippet)} signal={signal} reading={citation?.locus?.reading} />
        )}
        <div className="flex items-center justify-between gap-2">
          {url ? (
            <ExternalSourceLink url={url} tint={signal} label={citation?.document.line?.site_name} />
          ) : (
            <span />
          )}
          {citation && <CopySourceCitationButton citation={citation} />}
        </div>
      </HoverPeekPanel>
    </>
  )
}
