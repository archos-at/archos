'use client'

import type { JSX } from 'react'
import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { FileItem } from '../file-types'
import { useRevisionCompare } from './revision-compare'

const COMPARABLE = /^(application\/pdf|image\/)/

export function RevisionCompareRow({ file, className }: { file: FileItem; className?: string }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { openRevisionCompare, compareElement } = useRevisionCompare()
  const previous = file.revision?.supersedes[0] ?? null
  if (!previous || !COMPARABLE.test(file.contentType ?? '')) return null
  return (
    <div
      className={cn('flex items-center gap-3 border-b px-3.5 py-2 @md:px-5', className)}
      data-testid="revision-compare-row"
    >
      <p className="text-muted-foreground min-w-0 flex-1 truncate text-xs" title={previous.filename}>
        {t('preview.revision.replacesRow', { name: previous.filename })}
      </p>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="h-7 shrink-0 gap-1.5"
        onClick={() => openRevisionCompare(previous, { id: file.id, filename: file.filename })}
        data-testid="revision-compare-row-open"
        data-attr="revision-compare-open"
      >
        <Layers className="size-3.5" aria-hidden />
        {t('preview.revision.showChanges')}
      </Button>
      {compareElement}
    </div>
  )
}
