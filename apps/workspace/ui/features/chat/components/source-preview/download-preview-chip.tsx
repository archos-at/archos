'use client'

import type { FC, ReactNode } from 'react'
import { HoverPeekPanel } from '@/components/ui/hover-peek-panel'
import { useHoverPopover } from '@/hooks/use-hover-popover'
import type { CitationRef } from '../../lib/citations'
import type { SourceTint } from '@/lib/source-kinds'
import { CitationPeek } from '../CitationPeek'
import { ChipFaceButton, type CitationDetail, type CitationVariant } from './citation-face'
import type { DownloadTarget } from './document-target'
import { useCitationDownload } from './use-citation-download'

export const DownloadPreviewChip: FC<{
  target: DownloadTarget
  signal: SourceTint
  label: string
  authority?: string
  className?: string
  index?: string
  variant?: CitationVariant
  citation: CitationRef
  trailing?: ReactNode
  detail?: CitationDetail
}> = ({
  target,
  signal,
  label,
  authority,
  className,
  index,
  variant = 'chip',
  citation,
  trailing,
  detail,
}) => {
  const { isDownloading, download } = useCitationDownload(target)
  const peek = useHoverPopover()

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
      <HoverPeekPanel peek={peek} sheetOnPhone className="phone:px-5 w-80 p-3">
        <CitationPeek
          citation={citation}
          snippet={target.snippet}
          onDownload={() => void download()}
          downloadPending={isDownloading}
          supersededBy={target.supersededBy}
        />
      </HoverPeekPanel>
    </>
  )
}
