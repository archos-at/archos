'use client'

import type { JSX } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { FILE_LIST_DATE_WIDTH } from './file-list-layout'
import { FolderRowSkeleton } from './folder-navigation'

const ROW = 'flex h-14 items-center gap-2.5 px-2 @xl/filelist:h-10'

export function FileListSkeleton({ rows = 6, folders = 0 }: { rows?: number; folders?: number }) {
  return (
    <div className="@container/filelist px-2 pb-4 pt-1 md:-mx-2 md:px-0" data-testid="file-list-skeleton">
      {/* Real words, not grey bars: the headings are known before the listing. */}
      <FileListSkeletonHeader />
      {Array.from({ length: folders }).map((_, index) => (
        <FolderRowSkeleton key={`folder-${index}`} />
      ))}
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className={ROW}>
          <Skeleton className="h-3 w-8 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-2/3 @xl/filelist:hidden" />
          </div>
          <Skeleton className="h-4 w-16 shrink-0 rounded-full" />
          <Skeleton className="hidden h-4 w-20 shrink-0 rounded-full @3xl/filelist:block" />
          <Skeleton className="hidden h-3 w-12 shrink-0 @3xl/filelist:block" />
          <Skeleton className="hidden h-3 w-16 shrink-0 @4xl/filelist:block" />
        </div>
      ))}
    </div>
  )
}

function FileListSkeletonHeader(): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <div className="text-muted-foreground card-eyebrow hidden h-7 items-center gap-2.5 px-2 @xl/filelist:flex" data-testid="file-list-skeleton-head">
      <span className="min-w-0 flex-1">{t('list.columns.name')}</span>
      <span className="hidden w-[120px] shrink-0 @3xl/filelist:block">{t('list.columns.approval')}</span>
      <span className="hidden w-[76px] shrink-0 text-right @5xl/filelist:block">{t('list.columns.pages')}</span>
      <span className="hidden w-[104px] shrink-0 text-right @3xl/filelist:block">{t('list.columns.size')}</span>
      <span className={cn('hidden shrink-0 @4xl/filelist:block', FILE_LIST_DATE_WIDTH)}>{t('list.columns.edited')}</span>
    </div>
  )
}
