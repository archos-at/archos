'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { FolderTree, Server } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { InspectorGroup, InspectorRow, InspectorSection } from '@/components/ui/inspector-group'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { formatDate } from '@/lib/format'
import type { ServerOriginNow } from '../../hooks/use-server-origin'

export interface ServerOriginSectionProps extends ServerOriginNow {
  /** The page of the folder the file lies in, where the person can look there. */
  folderHref: string | null
  mayTake: boolean
  className?: string
}

/** Says where on the office's own server a document was taken from, and whether that file has changed since. */
export function ServerOriginSection({ origin, onServer, taking, take, folderHref, mayTake, className }: ServerOriginSectionProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const day = (moment: string): string => formatDate(moment, locale)
  return (
    <InspectorSection label={t('origin.title')} icon={Server} className={className} data-testid="server-origin">
      <InspectorGroup>
        {onServer?.newer && (
          <div className="flex flex-col items-start gap-2.5 p-3" data-testid="server-origin-newer">
            <p className="text-xs/5 font-medium text-pretty tabular-nums">{t('origin.newer', { modified: day(onServer.modified ?? origin.modified) })}</p>
            {mayTake && (
              <BusyButton type="button" size="sm" busy={taking} busyLabel={t('origin.taking')} onClick={() => void take()} data-attr="server-origin-take" data-testid="server-origin-take">
                {t('origin.take')}
              </BusyButton>
            )}
          </div>
        )}
        <InspectorRow label={origin.serverName} icon={FolderTree} stacked>
          {folderHref ? (
            <Link href={folderHref} title={t('origin.openFolder')} className="block font-normal underline-offset-2 [overflow-wrap:anywhere] hover:underline" data-attr="server-origin-folder" data-testid="server-origin-path">
              {origin.path}
            </Link>
          ) : (
            <span className="block font-normal [overflow-wrap:anywhere]" data-testid="server-origin-path">
              {origin.path}
            </span>
          )}
          <span className="text-muted-foreground mt-0.5 block font-normal tabular-nums">
            {onServer && !onServer.newer ? t('origin.current', { modified: day(origin.modified) }) : t('origin.dates', { modified: day(origin.modified), kept: day(origin.keptAt) })}
          </span>
        </InspectorRow>
      </InspectorGroup>
    </InspectorSection>
  )
}
