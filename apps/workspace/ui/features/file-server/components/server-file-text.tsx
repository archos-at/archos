'use client'

import type { JSX } from 'react'
import { readServerFileText } from '@/adapters/api/file-server-client'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { useLoaded } from '../hooks/use-loaded'

/** What a file for another program says, read where it lies: enough to know whether it is the one, without a copy or a download. */
export function ServerFileText({ projectId, path }: { projectId: string; path: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { data, problem } = useLoaded(`${projectId} ${path}`, async (signal) => ({ read: await readServerFileText(projectId, path, signal) }))
  if (!data && problem === null) {
    return (
      <div role="status" aria-label={t('place.textLoading')} className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
    )
  }
  if (problem !== null) return <p className="text-muted-foreground text-sm">{t('place.openFailed', { name: path.slice(path.lastIndexOf('/') + 1) })}</p>
  if (!data?.read) return <p className="text-muted-foreground text-sm">{t('place.textNone')}</p>
  return (
    <div className="flex min-h-0 flex-col gap-2" data-testid="server-file-text">
      <div tabIndex={0} role="region" aria-label={path.slice(path.lastIndexOf('/') + 1)} className="bg-desk rounded-control focus-visible:ring-ring/60 max-h-[50vh] overflow-y-auto p-3 text-sm whitespace-pre-wrap outline-none [overflow-wrap:anywhere] focus-visible:ring-2">
        {data.read.text}
      </div>
      <p className="text-muted-foreground text-xs text-pretty">{t(data.read.cut ? 'place.textCut' : 'place.textOnly')}</p>
    </div>
  )
}
