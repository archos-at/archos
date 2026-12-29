'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Check, CircleDashed, FileDiff, History, MessageSquareText, Server, type LucideIcon } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { InspectorGroup, InspectorSection } from '@/components/ui/inspector-group'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { ServerStanding } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { askHref } from '@/shared/navigation/ask-href'
import { serverHref } from '@/shared/navigation/server-href'
import type { ServerOriginNow } from '../../hooks/use-server-origin'

export interface ServerOriginSectionProps extends ServerOriginNow {
  projectId: string
  documentName: string
  mayTake: boolean
  /** Whether a later state may lie under another name, as the next revision of a plan does. */
  mayHaveSuccessor: boolean
  className?: string
}

const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/'))
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

const inParts = (path: string): JSX.Element[] =>
  path.split('/').map((part, at, all) => (
    <span key={at} className="inline-block max-w-full">
      {at < all.length - 1 ? `${part}/` : part}
    </span>
  ))

const ICONS: Record<ServerStanding['state'], LucideIcon> = { same: Check, newer: History, behind: Check, differs: FileDiff, gone: CircleDashed }

/** Says in one line how a document stands to the file on the office's own server, and leads to where that lies. */
export function ServerOriginSection({ origin, standing, linked, taking, take, projectId, documentName, mayTake, mayHaveSuccessor, className }: ServerOriginSectionProps): JSX.Element | null {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const asks = linked && mayHaveSuccessor && standing?.state !== 'newer' && !standing?.likely
  if (!origin && !asks) return null
  const day = (moment: string): string => formatDate(moment, locale)
  const { likely = null } = standing ?? {}
  const state = standing && (standing.state === 'gone' || !likely) ? standing.state : 'known'
  const Icon = state === 'known' ? Server : ICONS[state]
  const offered = state === 'newer' ? origin?.at : likely?.newer ? likely.path : null
  const folder = state !== 'gone' && origin?.at ? folderOf(origin.at) : null
  return (
    <InspectorSection label={t('origin.title')} icon={Server} className={className} data-testid="server-origin">
      <InspectorGroup className="divide-hairline divide-y text-xs/5">
        {origin && (
          <div className="flex gap-2.5 p-3">
            <Icon className="text-muted-foreground mt-[3px] size-3.5 shrink-0" aria-hidden />
            <div className="flex min-w-0 flex-1 flex-col items-start">
              <p role="status" className="font-medium text-pretty tabular-nums" data-testid="server-origin-state" data-state={state}>
                {t(`origin.${state}`, { modified: day(((state === 'newer' || state === 'differs') && standing?.modified) || origin.modified) })}
              </p>
              {folder ? (
                <Link href={serverHref(projectId, folder)} title={t('origin.openFolder')} aria-label={origin.path} className={cn('text-muted-foreground hover:text-foreground rounded-inline [overflow-wrap:anywhere] *:underline-offset-2 hover:*:underline', FOCUS_RING)} data-attr="server-origin-folder" data-testid="server-origin-path">
                  {inParts(origin.path)}
                </Link>
              ) : (
                <p className="text-muted-foreground [overflow-wrap:anywhere]" data-testid="server-origin-path">
                  {inParts(origin.path)}
                </p>
              )}
              {likely && (
                <Link href={serverHref(projectId, likely.path)} title={t('place.openFile', { name: nameOf(likely.path) })} className={cn('hover:text-foreground rounded-inline mt-2 [overflow-wrap:anywhere] text-pretty tabular-nums underline-offset-2 hover:underline', FOCUS_RING)} data-attr="server-origin-likely" data-testid="server-origin-likely">
                  {origin && nameOf(likely.path).toLowerCase() !== nameOf(origin.path).toLowerCase()
                    ? t('origin.nextIndex', { name: nameOf(likely.path), modified: day(likely.modified) })
                    : t('origin.likely', { folder: nameOf(folderOf(likely.path)), modified: day(likely.modified) })}
                </Link>
              )}
              {offered && mayTake && (
                <>
                <BusyButton type="button" size="sm" variant={likely ? 'secondary' : 'default'} className="mt-2.5" busy={taking} busyLabel={t('origin.taking')} onClick={() => void take(offered)} data-attr="server-origin-take" data-testid="server-origin-take">
                  {t(likely ? 'origin.takeLikely' : 'origin.take')}
                </BusyButton>
                <p className="text-muted-foreground mt-1.5">{t('origin.keepsOld')}</p>
                </>
              )}
            </div>
          </div>
        )}
        {asks && (
          <Link
            href={askHref(projectId, t('origin.askNewerQuestion', { name: documentName }))}
            className={cn('hover:bg-hover duration-snap flex transition-colors ease-out motion-reduce:transition-none items-center gap-2.5 px-3 py-2.5', FOCUS_RING)}
            data-attr="server-origin-ask"
            data-testid="server-origin-ask"
          >
            <MessageSquareText className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{t('origin.askNewer')}</span>
            <ArrowUpRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          </Link>
        )}
      </InspectorGroup>
    </InspectorSection>
  )
}
