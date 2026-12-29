'use client'

import { useState, type JSX } from 'react'
import { Server, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { FileServerView } from '@/lib/file-server/wire'
import { CLAUSE_JOIN, formatMomentNamingToday } from '@/lib/format'
import { cn } from '@/lib/utils'
import { readingPercent, readingStage } from '../lib/reading'
import { DisconnectDialog } from './disconnect-dialog'

export function ServerCard({ server, onGone }: { server: FileServerView; onGone: () => unknown }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const [leaving, setLeaving] = useState(false)
  const { name, connected, folders, reading } = server
  const going = connected && reading !== null && readingStage(reading) === 'going'
  return (
    <Card className="relative gap-0 py-4" data-testid="file-server" data-server-id={server.id}>
      <div className="flex items-start gap-4 px-6">
        <span className="bg-desk text-muted-foreground rounded-control flex size-10 shrink-0 items-center justify-center max-sm:hidden" aria-hidden>
          <Server className="size-5" strokeWidth={1.6} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="flex min-h-5 flex-wrap items-center gap-x-2.5 pr-20 text-sm" role="status" data-testid="file-server-state">
            <span className="font-medium [overflow-wrap:anywhere]">{name}</span>
            <span className={cn('inline-flex items-center gap-1.5', connected ? 'text-muted-foreground' : 'text-foreground')}>
              <span className={cn('size-2 rounded-full', connected ? 'bg-success' : 'bg-warning')} aria-hidden />
              {connected ? t('server.live') : t('server.away', { since: formatMomentNamingToday(server.lastSeenAt, locale) })}
            </span>
          </p>
          {connected ? (
            <>
              <Facts server={server} />
              <p className="text-meta text-muted-foreground text-pretty">{t('server.whatIsShared')}</p>
            </>
          ) : ( <p className="text-meta text-muted-foreground text-pretty">{t('server.awayHint')}</p>
          )}
          {folders.map(
            ({ name: folder, problem }) =>
              problem && (
                <p key={folder} className="text-meta flex items-center gap-1.5">
                  <TriangleAlert className="text-warning size-3.5 shrink-0" aria-hidden />
                  {t(problem === 'unreachable' ? 'server.folderUnreachable' : 'server.folderTrouble', { folder })}
                </p>
              )
          )}
          {going && (
            <>
              <Progress value={readingPercent(reading)} aria-label={t('server.readingLabel')} className="bg-desk [&>div]:bg-muted-foreground my-1.5 h-1 rounded-full" />
              <p className="text-meta text-muted-foreground text-pretty">{t('server.readingHere')}</p>
            </>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground absolute top-2.5 right-2.5 max-sm:top-1" onClick={() => setLeaving(true)} aria-label={t('server.disconnectNamed', { name })} data-attr="file-server-disconnect" data-testid="file-server-disconnect">
          {t('server.disconnect')}
        </Button>
      </div>
      <DisconnectDialog server={server} open={leaving} onOpenChange={setLeaving} onDone={onGone} />
    </Card>
  )
}

function Facts({ server: { folders, reading, version } }: { server: FileServerView }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { count } = useNumberFormats(useLocale().locale)
  const stage = readingStage(reading)
  const read =
    !reading || stage === 'none' ? t('server.readingNone') : t(stage === 'done' ? 'server.readingDone' : 'server.readingOf', { read: count(reading.read), files: count(reading.files) })
  const scans = reading && reading.withoutText > 0 ? t('server.readingScans', { count: reading.withoutText, formatted: count(reading.withoutText) }) : undefined
  return (
    <p className="text-meta text-muted-foreground text-pretty tabular-nums">
      {folders.length === 0 ? t('server.noFolders') : folders.map(({ name }) => name).join(', ')}
      {CLAUSE_JOIN}
      <span title={scans} data-testid="file-server-reading">
        {read}
      </span>
      {CLAUSE_JOIN}
      {t('server.version', { version })}
    </p>
  )
}
