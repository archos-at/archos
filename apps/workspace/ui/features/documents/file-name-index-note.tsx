'use client'

import type { JSX } from 'react'
import { Info } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import type { RevisionVisualChanges } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'

/** A hint beside the index, never a correction of it: the title block stays what counts. */
export function FileNameIndexNote({
  inName,
  titleBlock,
  fileName,
  className,
}: {
  inName: string | null | undefined
  titleBlock: string | null | undefined
  /** Which file is meant, where two stand side by side. */
  fileName?: string
  className?: string
}): JSX.Element | null {
  const t = useTranslations(commonCopy)
  if (!inName || !titleBlock) return null
  const words = t('indexInName.says', { inName, titleBlock })
  return (
    <p role="note" className={cn('text-muted-foreground flex items-start gap-1 text-[11px] leading-[1.45] font-normal', className)} data-testid="file-name-index-note">
      <Info aria-hidden className="mt-0.5 size-3 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{fileName ? `${fileName}: ${words}` : words}</span>
    </p>
  )
}

export function FileNameIndexNotes({ found }: { found: RevisionVisualChanges['index_disagreements'] }): JSX.Element[] | undefined {
  return found?.map(({ name, name_says_index, title_block_says_index }, side) => (
    <FileNameIndexNote key={side} fileName={name} inName={name_says_index} titleBlock={title_block_says_index} />
  ))
}
