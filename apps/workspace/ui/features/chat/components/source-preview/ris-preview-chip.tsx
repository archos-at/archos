'use client'

import { useState, type FC, type ReactNode } from 'react'
import { HoverPeekPanel } from '@/components/ui/hover-peek-panel'
import type { SourceTint } from '@/lib/source-kinds'
import { useHoverPopover } from '@/hooks/use-hover-popover'
import type { CitationRef } from '../../lib/citations'
import { CitationPeek } from '../CitationPeek'
import { ChipFaceButton, type CitationDetail, type CitationVariant } from './citation-face'
import type { RisTarget } from './document-target'
import { CitationLawTextDialog } from './citation-law-text-dialog'

export const RisPreviewChip: FC<{
  target: RisTarget
  signal: SourceTint
  label: string
  authority?: string
  className?: string
  index?: string
  variant?: CitationVariant
  citation?: CitationRef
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
  const [isOpen, setIsOpen] = useState(false)
  const peek = useHoverPopover()

  const open = (): void => {
    peek.dismiss()
    setIsOpen(true)
  }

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
        onOpen={open}
      />
      {citation && (
        <HoverPeekPanel peek={peek} className="w-80 p-3">
          <CitationPeek
            citation={citation}
            snippet={target.snippet}
            onOpen={open}
            url={target.url}
          />
        </HoverPeekPanel>
      )}
      <CitationLawTextDialog
        target={target}
        citation={citation}
        signal={signal}
        open={isOpen}
        onOpenChange={setIsOpen}
      />
    </>
  )
}
