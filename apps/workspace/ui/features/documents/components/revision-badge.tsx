'use client'

import type { JSX } from 'react'
import { Badge } from '@/components/ui/badge'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { FileItem } from '../file-types'
import { revisionCount } from '../lib/revision-chain'

export function isOlderRevisionEntry(file: FileItem): boolean {
  return file.revision?.supersededBy != null
}

export function RevisionCount({
  file,
  className,
}: {
  file: FileItem
  className?: string
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (isOlderRevisionEntry(file)) return null
  const count = revisionCount(file)
  if (count <= 1) return null
  return (
    <span
      className={cn(
        'text-muted-foreground shrink-0 whitespace-nowrap text-xs font-normal tabular-nums',
        className
      )}
      title={t('revisionBadge.countTitle', { count })}
      data-testid="revision-count"
    >
      {t('revisionBadge.count', { count })}
    </span>
  )
}

export function OlderRevisionBadge({
  file,
  className,
}: {
  file: FileItem
  className?: string
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const newer = file.revision?.supersededBy
  if (!newer) return null
  const replacedBy = t('revisionBadge.olderTitle', { name: newer.filename })
  return (
    <Badge
      variant="secondary"
      className={cn('text-muted-foreground shrink-0 font-normal', className)}
      title={replacedBy}
      aria-label={`${t('revisionBadge.older')}. ${replacedBy}`}
      data-testid="revision-badge"
      data-state="older"
    >
      {t('revisionBadge.older')}
    </Badge>
  )
}

/** Nobody confirmed that a newer one replaces it, so it is not called older, and it never passes for the current one. */
export function hasUnconfirmedNewer(file: Pick<FileItem, 'revision'>): boolean {
  return !file.revision?.supersededBy && Boolean(file.revision?.newest)
}

export function useNewestWords(): (file: Pick<FileItem, 'revision'>) => { label: string; title: string } | null {
  const t = useTranslations(filesCopy)
  return (file) => {
    const newest = hasUnconfirmedNewer(file) ? file.revision?.newest : null
    if (!newest) return null
    if (newest.standing === 'unclear') return { label: t('revisionBadge.unclear'), title: t('revisionBadge.unclearTitle', { name: newest.filename }) }
    return {
      label: newest.index ? t('revisionBadge.newerRead', { index: newest.index }) : t('revisionBadge.newerReadPlain'),
      title: t('revisionBadge.newerReadTitle', { name: newest.filename }),
    }
  }
}

export function UnconfirmedNewerBadge({ file, className }: { file: FileItem; className?: string }): JSX.Element | null {
  const words = useNewestWords()(file)
  if (!words) return null
  return (
    <Badge
      variant="outline"
      className={cn('text-foreground shrink-0 font-medium', className)}
      title={words.title}
      aria-label={`${words.label}. ${words.title}`}
      data-testid="revision-badge"
      data-state={file.revision?.newest?.standing}
    >
      {words.label}
    </Badge>
  )
}
