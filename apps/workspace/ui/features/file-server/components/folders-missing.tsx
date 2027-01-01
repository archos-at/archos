'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { cn } from '@/lib/utils'
import type { ListedFolders } from '../hooks/use-folders-to-link'

/** Names what a list of folders lacks, and says nothing where it lacks nothing. */
export function FoldersMissing({ listed: { missing, complete }, className }: { listed: ListedFolders; className?: string }): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const said = missing.length > 0 ? t(missing.length > 1 ? 'matching.missingMore' : 'matching.missing', { name: missing[0], count: missing.length - 1 }) : complete ? null : t('matching.incomplete')
  return said === null ? null : <p className={cn('text-meta text-muted-foreground [overflow-wrap:anywhere]', className)}>{said}</p>
}
